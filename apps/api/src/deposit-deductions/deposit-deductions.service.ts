import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {inspectEvidenceFile} from '../incidents/evidence-storage';
import {assertWithinDocumentedLoss} from '../incidents/incident-recovery';
import {NotificationService} from '../notifications/notification.service';
import {activeRefundStatuses} from '../refunds/refund-state';
import {RefundsService} from '../refunds/refunds.service';
import {RolesService} from '../roles/roles.module';
import {VehicleAccess} from '../vehicles/vehicle-access';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import type {
  CreateDeductionDto,
  InternalControlNoteDto,
  OpenDisputeDto,
  RecordPhoneAttemptDto,
  ResolveDisputeDto,
  ReviewDeductionDto,
  UploadEvidenceDto,
} from './deduction.dto';
import {
  canTransitionDeduction,
  committedDeposit,
  computeDisputeDeadline,
  computeSlaDueAt,
  DISPUTE_SLA_HOURS,
  DISPUTE_TIER_ROLES,
  hideAccount,
  maskSensitiveId,
  providerCanAddEvidence,
  validateDeductionAmount,
} from './deduction-dispute-state';

/** Lets the incident module join the proposal transaction without a second deduction workflow. */
export type IncidentDeductionLink = {
  incidentId: string;
  prepare(tx: Prisma.TransactionClient): Promise<void>;
  attach(tx: Prisma.TransactionClient, deductionId: string): Promise<void>;
};

/** All deductions on one payment share one held deposit. Returns what the other deductions already claim. */
async function assertWithinDeposit(tx: Prisma.TransactionClient, paymentId: string, held: bigint, amount: bigint, excludeId?: string) {
  await tx.$queryRaw`SELECT id FROM payment WHERE id=${paymentId}::uuid FOR UPDATE`;
  const others = committedDeposit(await tx.depositDeduction.findMany({
    where: {paymentId, ...(excludeId ? {id: {not: excludeId}} : {})},
    select: {status: true, proposedAmount: true, approvedAmount: true},
  }));
  if (amount > 0n && others + amount > held) throw new ConflictException();
  return others;
}

const code = (prefix: string) => `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;

@Injectable()
export class DepositDeductionsService {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly access: VehicleAccess,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly refunds: RefundsService,
  ) {}

  private async requireStaffOrAdmin(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException(); // Internal Control cannot decide deductions/disputes!
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('STAFF') && !roles.includes('ADMIN')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  private async requireInternalRead(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('STAFF') && !roles.includes('ADMIN') && !roles.includes('FINANCE')) {
      throw new ForbiddenException();
    }
    return {roles, isIc};
  }

  // --- Provider proposes deduction (NEVER self-approves!) ---

  async createProposal(actor: Actor, body: CreateDeductionDto, correlationId: string, link?: IncidentDeductionLink) {
    const booking = await this.db.booking.findUnique({
      where: {id: body.bookingId},
      include: {
        payments: {
          where: {status: 'SUCCEEDED'},
          include: {allocations: true},
          orderBy: {createdAt: 'desc'},
          take: 1,
        },
      },
    });
    if (!booking) throw new NotFoundException();
    const payment = booking.payments[0];
    if (!payment) throw new ConflictException();
    const depAlloc = payment.allocations.find((a) => a.componentType === 'DEPOSIT');
    if (!depAlloc || depAlloc.status !== 'SUCCEEDED') throw new ConflictException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, booking.vehicleId);
      await this.access.providerScope(tx, actor, booking.providerId, booking.branchId, 'booking:process', true);
      if (link) {
        await link.prepare(tx);
        await assertWithinDocumentedLoss(tx, link.incidentId, BigInt(body.proposedAmount));
      }

      const depositHeld = BigInt(depAlloc.paidAmount.toString());
      try {
        validateDeductionAmount(body.proposedAmount, depositHeld);
      } catch {
        throw new ConflictException();
      }
      await assertWithinDeposit(tx, payment.id, depositHeld, BigInt(body.proposedAmount));

      const id = randomUUID();
      const created = await tx.depositDeduction.create({
        data: {
          id,
          deductionCode: code('DED'),
          bookingId: booking.id,
          paymentId: payment.id,
          providerId: booking.providerId,
          proposedBy: actor.accountId,
          proposedAmount: body.proposedAmount,
          depositHeldAmount: depositHeld.toString(),
          currency: payment.currency,
          reason: body.reason,
          status: 'DRAFT',
          incidentId: link?.incidentId,
        },
      });
      await link?.attach(tx, id);
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'deposit_deduction',
        resourceId: id,
        action: 'DEDUCTION_DRAFT_CREATED',
        detail: {bookingId: booking.id, proposedAmount: body.proposedAmount, depositHeld: depositHeld.toString(), incidentId: link?.incidentId ?? null},
      });
      return this.formatDeduction(created);
    });
  }

  /** Outsiders get 404. Provider staff need booking:process at the booking's branch; the customer adds files only to their own open dispute. */
  private async authorizeEvidence(tx: Prisma.TransactionClient, actor: Actor, deductionId: string, disputeId?: string) {
    const ded = await tx.depositDeduction.findUnique({
      where: {id: deductionId},
      include: {booking: {select: {customerId: true, branchId: true}}, dispute: {select: {id: true}}},
    });
    if (!ded) throw new NotFoundException();
    if (ded.booking.customerId === actor.accountId) {
      if (ded.status === 'DRAFT') throw new NotFoundException();
      if (!disputeId) throw new ForbiddenException();
      if (disputeId !== ded.dispute?.id) throw new NotFoundException();
      if (ded.status !== 'DISPUTED') throw new ConflictException();
      return;
    }
    try {
      await this.access.providerScope(tx, actor, ded.providerId, ded.booking.branchId, 'booking:process', true);
    } catch (error) {
      // BonBon staff read and decide but add nothing for a party: 403. Anyone else learns nothing: 404.
      await this.requireInternalRead(actor).catch(() => {throw new NotFoundException();});
      throw error;
    }
    if (disputeId && disputeId !== ded.dispute?.id) throw new NotFoundException();
    if (!providerCanAddEvidence(ded.status)) throw new ConflictException();
  }

  async uploadEvidence(
    actor: Actor, deductionId: string, body: UploadEvidenceDto, file: UploadedVehicleFile | undefined, correlationId: string,
  ) {
    await this.db.$transaction((tx) => this.authorizeEvidence(tx, actor, deductionId, body.disputeId));
    const inspected = await inspectEvidenceFile(file);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${deductionId}::uuid FOR UPDATE`;
      await this.authorizeEvidence(tx, actor, deductionId, body.disputeId); // again under the lock: a decision may have landed meanwhile
      const ev = await tx.depositDeductionEvidence.create({
        data: {
          id: randomUUID(),
          deductionId,
          disputeId: body.disputeId ?? null,
          uploadedBy: actor.accountId,
          kind: body.kind,
          label: body.label,
          mimeType: inspected.mimeType,
          sizeBytes: inspected.sizeBytes,
          sha256: inspected.sha256,
          content: new Uint8Array(inspected.content),
        },
        select: {id: true, deductionId: true, disputeId: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'deposit_deduction_evidence',
        resourceId: ev.id,
        action: 'DEDUCTION_EVIDENCE_UPLOADED',
        detail: {deductionId, disputeId: ev.disputeId, kind: ev.kind, mimeType: ev.mimeType, sizeBytes: ev.sizeBytes, sha256: ev.sha256},
      });
      return ev;
    });
  }

  async submitProposal(actor: Actor, deductionId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${deductionId}::uuid FOR UPDATE`;
      const ded = await tx.depositDeduction.findUnique({
        where: {id: deductionId},
        include: {booking: true, evidence: {select: {id: true}}},
      });
      if (!ded) throw new NotFoundException();
      await this.access.providerScope(tx, actor, ded.providerId, ded.booking.branchId, 'booking:process', true);
      if (!canTransitionDeduction(ded.status, 'SUBMITTED')) throw new ConflictException();
      if (!ded.evidence.length) throw new ConflictException();

      const updated = await tx.depositDeduction.update({
        where: {id: deductionId},
        data: {status: 'SUBMITTED'},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'deposit_deduction',
        resourceId: deductionId,
        action: 'DEDUCTION_SUBMITTED',
        detail: {proposedAmount: ded.proposedAmount.toString()},
      });
      return this.formatDeduction(updated);
    });
  }

  // --- BonBon independent review & decision ---

  async reviewDeduction(actor: Actor, deductionId: string, body: ReviewDeductionDto, correlationId: string) {
    await this.requireStaffOrAdmin(actor);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${deductionId}::uuid FOR UPDATE`;
      const ded = await tx.depositDeduction.findUnique({
        where: {id: deductionId},
        include: {booking: true},
      });
      if (!ded) throw new NotFoundException();
      const {now} = await bookingTime(tx);

      const proposed = BigInt(ded.proposedAmount.toString());
      const held = BigInt(ded.depositHeldAmount.toString());
      let targetStatus: 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED';
      let approvedAmount = 0n;

      if (body.decision === 'APPROVE') {
        targetStatus = 'APPROVED';
        approvedAmount = proposed;
      } else if (body.decision === 'PARTIALLY_APPROVE') {
        targetStatus = 'PARTIALLY_APPROVED';
        if (!body.approvedAmount) throw new BadRequestException();
        approvedAmount = BigInt(body.approvedAmount);
        if (approvedAmount <= 0n || approvedAmount >= proposed || approvedAmount > held) {
          throw new ConflictException();
        }
      } else {
        targetStatus = 'REJECTED';
        approvedAmount = 0n;
      }

      if (!canTransitionDeduction(ded.status, targetStatus)) throw new ConflictException();
      await assertWithinDeposit(tx, ded.paymentId, held, approvedAmount, ded.id);
      if (ded.incidentId && approvedAmount > 0n) await assertWithinDocumentedLoss(tx, ded.incidentId, approvedAmount, ded.id);

      // Deliver confirmed notification to customer -> starts exact 24h dispute clock (B1.39)!
      let notifiedAt: Date | null = null;
      let notificationDeliveryId: string | null = null;
      let disputeDeadlineAt: Date | null = null;

      const notif = await this.notifications.notifyUser(tx, {
        accountId: ded.booking.customerId,
        eventType: 'DEDUCTION_' + targetStatus,
        resourceType: 'deposit_deduction',
        resourceId: ded.id,
        subject: `Kết quả xem xét khấu trừ tiền đặt cọc ${ded.deductionCode}`,
        body:
          targetStatus === 'REJECTED'
            ? `BonBon đã từ chối đề xuất khấu trừ ${ded.deductionCode}. Tiền đặt cọc được bảo toàn.`
            : `BonBon đã duyệt mức khấu trừ ${approvedAmount.toString()} VND (tối đa đề xuất ${proposed.toString()} VND). Bạn có 24 giờ để đồng ý hoặc khiếu nại.`,
      });
      if (targetStatus !== 'REJECTED') {
        notifiedAt = notif.deliveredAt;
        notificationDeliveryId = notif.deliveredProofId;
        disputeDeadlineAt = computeDisputeDeadline(notifiedAt);
      }

      const updated = await tx.depositDeduction.update({
        where: {id: deductionId},
        data: {
          status: targetStatus,
          approvedAmount: approvedAmount.toString(),
          reviewedBy: actor.accountId,
          reviewNote: body.reviewNote,
          reviewedAt: now,
          notifiedAt,
          notificationDeliveryId,
          disputeDeadlineAt,
          ...(targetStatus === 'REJECTED' ? {finalizedAt: now, finalizedReason: 'REJECTED'} : {}),
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'deposit_deduction',
        resourceId: deductionId,
        action: 'DEDUCTION_' + targetStatus,
        detail: {
          approvedAmount: approvedAmount.toString(),
          proposedAmount: proposed.toString(),
          disputeDeadlineAt,
          notificationDeliveryId,
        },
      });
      return this.formatDeduction(updated);
    });
  }

  // --- Customer accepts or disputes within 24h ---

  async acceptDeduction(actor: Actor, deductionId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${deductionId}::uuid FOR UPDATE`;
      const ded = await tx.depositDeduction.findUnique({
        where: {id: deductionId},
        include: {booking: true},
      });
      if (!ded || ded.booking.customerId !== actor.accountId) throw new NotFoundException();
      if (!['APPROVED', 'PARTIALLY_APPROVED'].includes(ded.status)) throw new ConflictException();
      const {now} = await bookingTime(tx);
      const updated = await tx.depositDeduction.update({
        where: {id: deductionId},
        data: {
          status: 'FINALIZED',
          customerAcceptedAt: now,
          finalizedAt: now,
          finalizedReason: 'CUSTOMER_ACCEPTED',
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'deposit_deduction',
        resourceId: deductionId,
        action: 'DEDUCTION_CUSTOMER_ACCEPTED',
        detail: {approvedAmount: ded.approvedAmount?.toString() ?? '0'},
      });
      return this.formatDeduction(updated);
    });
  }

  async openDispute(actor: Actor, deductionId: string, body: OpenDisputeDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${deductionId}::uuid FOR UPDATE`;
      const ded = await tx.depositDeduction.findUnique({
        where: {id: deductionId},
        include: {booking: true, dispute: true},
      });
      if (!ded || ded.booking.customerId !== actor.accountId) throw new NotFoundException();
      if (ded.dispute) throw new ConflictException();
      if (!['APPROVED', 'PARTIALLY_APPROVED'].includes(ded.status)) throw new ConflictException();

      const {now} = await bookingTime(tx);
      if (ded.disputeDeadlineAt && now.getTime() > ded.disputeDeadlineAt.getTime()) {
        throw new ConflictException();
      }

      const slaDueAt = computeSlaDueAt(now, 1);
      const disputeId = randomUUID();
      await tx.depositDeduction.update({
        where: {id: deductionId},
        data: {status: 'DISPUTED'},
      });
      const dispute = await tx.customerDispute.create({
        data: {
          id: disputeId,
          disputeCode: code('DSP'),
          deductionId,
          bookingId: ded.bookingId,
          customerId: actor.accountId,
          reason: body.reason,
          status: 'OPEN',
          escalationLevel: 1,
          slaStartedAt: now,
          currentSlaDueAt: slaDueAt,
        },
      });
      await tx.disputeEscalation.create({
        data: {
          id: randomUUID(),
          disputeId,
          level: 1,
          roleTier: DISPUTE_TIER_ROLES[1],
          slaHours: DISPUTE_SLA_HOURS[1],
          startedAt: now,
          dueAt: slaDueAt,
          outcome: 'ACTIVE',
        },
      });
      await tx.disputeEvent.create({
        data: {
          id: randomUUID(),
          disputeId,
          actorId: actor.accountId,
          action: 'DISPUTE_OPENED',
          toStatus: 'OPEN',
          reason: body.reason,
          correlationId,
        },
      });
      await this.notifications.notifyUser(tx, {
        accountId: actor.accountId,
        eventType: 'DISPUTE_OPENED',
        resourceType: 'customer_dispute',
        resourceId: disputeId,
        subject: `Đã tiếp nhận khiếu nại ${dispute.disputeCode}`,
        body: `BonBon đã tiếp nhận khiếu nại của bạn. Phần tiền đặt cọc đang tranh chấp tiếp tục được giữ an toàn trong thời gian xử lý (SLA cấp 1: 48 giờ liên tục).`,
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'customer_dispute',
        resourceId: disputeId,
        action: 'DISPUTE_OPENED',
        detail: {deductionId, slaDueAt},
      });
      return this.formatDispute(dispute);
    });
  }

  // --- Staff/Admin resolves dispute ---

  async resolveDispute(actor: Actor, disputeId: string, body: ResolveDisputeDto, correlationId: string) {
    await this.requireStaffOrAdmin(actor);
    const seed = await this.db.customerDispute.findUnique({
      where: {id: disputeId},
      include: {deduction: true},
    });
    if (!seed) throw new NotFoundException();

    const resolved = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${seed.deductionId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM customer_dispute WHERE id=${disputeId}::uuid FOR UPDATE`;

      const dispute = await tx.customerDispute.findUniqueOrThrow({
        where: {id: disputeId},
        include: {deduction: true},
      });
      if (['RESOLVED', 'CLOSED'].includes(dispute.status)) throw new ConflictException();

      const resolutionAmount = BigInt(body.resolutionAmount);
      const held = BigInt(dispute.deduction.depositHeldAmount.toString());
      const proposed = BigInt(dispute.deduction.proposedAmount.toString());
      if (resolutionAmount < 0n || resolutionAmount > held || resolutionAmount > proposed) throw new ConflictException();
      const others = await assertWithinDeposit(tx, dispute.deduction.paymentId, held, resolutionAmount, dispute.deductionId);
      if (dispute.deduction.incidentId && resolutionAmount > 0n) {
        await assertWithinDocumentedLoss(tx, dispute.deduction.incidentId, resolutionAmount, dispute.deductionId);
      }

      const {now} = await bookingTime(tx);
      await tx.disputeEscalation.updateMany({
        where: {disputeId, outcome: 'ACTIVE'},
        data: {outcome: 'RESOLVED', completedAt: now},
      });
      const updated = await tx.customerDispute.update({
        where: {id: disputeId},
        data: {
          status: 'RESOLVED',
          resolutionAmount: resolutionAmount.toString(),
          resolutionNote: body.resolutionNote,
          resolvedBy: actor.accountId,
          resolvedAt: now,
        },
      });
      await tx.depositDeduction.update({
        where: {id: dispute.deductionId},
        data: {
          status: 'FINALIZED',
          approvedAmount: resolutionAmount.toString(),
          finalizedAt: now,
          finalizedReason: 'DISPUTE_RESOLVED',
        },
      });
      await tx.disputeEvent.create({
        data: {
          id: randomUUID(),
          disputeId,
          actorId: actor.accountId,
          action: 'DISPUTE_RESOLVED',
          fromStatus: dispute.status,
          toStatus: 'RESOLVED',
          reason: body.resolutionNote,
          note: `Chốt khấu trừ: ${resolutionAmount.toString()} VND`,
          correlationId,
        },
      });
      await this.notifications.notifyUser(tx, {
        accountId: dispute.customerId,
        eventType: 'DISPUTE_RESOLVED',
        resourceType: 'customer_dispute',
        resourceId: disputeId,
        subject: `Kết quả giải quyết khiếu nại ${dispute.disputeCode}`,
        body: `BonBon đã giải quyết khiếu nại. Mức khấu trừ cuối cùng là ${resolutionAmount.toString()} VND. Phần cọc còn lại (nếu có) sẽ được chuyển sang quy trình hoàn tiền.`,
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'customer_dispute',
        resourceId: disputeId,
        action: 'DISPUTE_RESOLVED',
        detail: {resolutionAmount: resolutionAmount.toString(), remainingDeposit: (held - resolutionAmount).toString()},
      });
      // Only the part no other deduction claims and no deposit refund already covers; never the same deposit twice.
      const refunds = await tx.refund.findMany({
        where: {paymentId: dispute.deduction.paymentId, refundType: 'DEPOSIT_REFUND', status: {in: [...activeRefundStatuses]}}, select: {amount: true},
      });
      const refunding = refunds.reduce((sum, r) => sum + BigInt(r.amount.toString()), 0n);
      return {dispute: updated, refundAmount: held - resolutionAmount - others - refunding, paymentId: dispute.deduction.paymentId};
    });

    // If remaining deposit > 0, queue a DEPOSIT_REFUND request (PENDING_REVIEW, never auto-transferred!)
    let refundCreated = null;
    if (resolved.refundAmount > 0n) {
      refundCreated = await this.refunds
        .createRefundRequest(
          actor,
          {
            paymentId: resolved.paymentId,
            refundType: 'DEPOSIT_REFUND',
            amount: resolved.refundAmount.toString(),
            reason: `Hoàn tiền đặt cọc còn lại sau khi giải quyết khiếu nại ${resolved.dispute.disputeCode}`,
          },
          correlationId,
        )
        .catch(() => null);
    }

    return {...this.formatDispute(resolved.dispute), refundRequest: refundCreated};
  }

  // --- Internal Control (B1.51-B1.53): read SLA/disputes + add notes, NEVER mutate decisions/money ---

  async addInternalControlNote(actor: Actor, disputeId: string, body: InternalControlNoteDto, correlationId: string) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!isIc && !roles.includes('ADMIN')) throw new ForbiddenException();

    const dispute = await this.db.customerDispute.findUnique({where: {id: disputeId}, select: {id: true}});
    if (!dispute) throw new NotFoundException();

    const note = await this.db.internalControlNote.create({
      data: {
        id: randomUUID(),
        disputeId,
        authorId: actor.accountId,
        noteType: body.noteType,
        content: body.content,
      },
    });
    await this.audit.record(this.db, {
      actorId: actor.accountId,
      correlationId,
      resourceType: 'internal_control_note',
      resourceId: note.id,
      action: 'IC_NOTE_ADDED',
      detail: {disputeId, noteType: body.noteType},
    });
    return note;
  }

  async recordDisputePhoneCall(actor: Actor, disputeId: string, body: RecordPhoneAttemptDto, correlationId: string) {
    const dispute = await this.db.customerDispute.findUnique({
      where: {id: disputeId},
      select: {id: true, customerId: true, deductionId: true},
    });
    if (!dispute) throw new NotFoundException();
    return this.notifications.recordPhoneAttempt(
      actor,
      {
        accountId: dispute.customerId,
        disputeId: dispute.id,
        deductionId: dispute.deductionId,
        outcome: body.outcome,
        note: body.note,
      },
      correlationId,
    );
  }

  // --- Read Queries with strict contextual scoping ---

  async listCustomerDeductions(actor: Actor) {
    const rows = await this.db.depositDeduction.findMany({
      where: {booking: {customerId: actor.accountId}, status: {notIn: ['DRAFT']}},
      orderBy: [{createdAt: 'desc'}],
      include: {
        booking: {select: {code: true, vehicleLabel: true}},
        dispute: {select: {id: true, disputeCode: true, status: true, escalationLevel: true, currentSlaDueAt: true}},
        evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, createdAt: true}},
      },
    });
    return {
      items: rows.map((r) => ({
        ...this.formatDeduction(r),
        bookingCode: r.booking.code,
        vehicleLabel: r.booking.vehicleLabel,
        dispute: r.dispute,
        evidence: r.evidence,
      })),
    };
  }

  async listProviderDeductions(actor: Actor) {
    const rows = await this.db.depositDeduction.findMany({
      where: {
        OR: [
          {booking: {businessId: null, provider: {type: 'C2C', c2cHost: {accountId: actor.accountId}}}},
          {booking: {business: {employees: {some: {accountId: actor.accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}}}}},
          {booking: {branch: {assignments: {some: {employee: {accountId: actor.accountId, status: 'ACTIVE', revokedAt: null}, position: {in: ['OWNER', 'MANAGER', 'BOOKING_STAFF']}, status: 'ACTIVE', revokedAt: null}}}}},
        ],
      },
      orderBy: [{createdAt: 'desc'}],
      include: {
        booking: {select: {code: true, vehicleLabel: true}},
        evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, createdAt: true}},
        dispute: {select: {id: true, disputeCode: true, status: true}},
      },
    });
    return {
      items: rows.map((r) => ({
        ...this.formatDeduction(r),
        bookingCode: r.booking.code,
        vehicleLabel: r.booking.vehicleLabel,
        evidence: r.evidence,
        dispute: r.dispute,
      })),
    };
  }

  async listStaffDeductions(actor: Actor) {
    await this.requireInternalRead(actor);
    const rows = await this.db.depositDeduction.findMany({
      orderBy: [{createdAt: 'desc'}],
      take: 50,
      include: {
        booking: {select: {code: true, vehicleLabel: true}},
        evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, createdAt: true}},
        dispute: {select: {id: true, disputeCode: true, status: true, escalationLevel: true, currentSlaDueAt: true}},
      },
    });
    return {
      items: rows.map((r) => ({
        ...this.formatDeduction(r),
        bookingCode: r.booking.code,
        vehicleLabel: r.booking.vehicleLabel,
        evidence: r.evidence,
        dispute: r.dispute,
      })),
    };
  }

  async listDisputes(actor: Actor) {
    const {isIc} = await this.requireInternalRead(actor);
    const rows = await this.db.customerDispute.findMany({
      orderBy: [{currentSlaDueAt: 'asc'}],
      take: 50,
      include: {
        booking: {select: {code: true, vehicleLabel: true}},
        deduction: {select: {deductionCode: true, proposedAmount: true, approvedAmount: true, depositHeldAmount: true}},
        escalations: {orderBy: {level: 'asc'}},
        icNotes: {orderBy: {createdAt: 'desc'}},
      },
    });
    return {
      viewerRole: isIc ? 'INTERNAL_CONTROL' : 'STAFF',
      items: rows.map((r) => ({
        ...this.formatDispute(r),
        ...(isIc ? {customerId: maskSensitiveId(r.customerId)} : {}),
        bookingCode: r.booking.code,
        vehicleLabel: r.booking.vehicleLabel,
        customerIdMasked: maskSensitiveId(r.customerId),
        deduction: {
          deductionCode: r.deduction.deductionCode,
          proposedAmount: r.deduction.proposedAmount.toString(),
          approvedAmount: r.deduction.approvedAmount?.toString() ?? null,
          depositHeldAmount: r.deduction.depositHeldAmount.toString(),
        },
        escalations: r.escalations,
        icNotes: r.icNotes,
      })),
    };
  }

  async getDisputeDetail(actor: Actor, disputeId: string) {
    const dispute = await this.db.customerDispute.findUnique({
      where: {id: disputeId},
      include: {
        booking: {select: {code: true, vehicleLabel: true, customerId: true}},
        deduction: {
          include: {
            evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, createdAt: true}},
          },
        },
        escalations: {orderBy: {level: 'asc'}},
        events: {orderBy: {createdAt: 'desc'}},
        icNotes: {orderBy: {createdAt: 'desc'}},
        phoneAttempts: {orderBy: {attemptedAt: 'desc'}},
      },
    });
    if (!dispute) throw new NotFoundException();
    const isOwner = dispute.customerId === actor.accountId;
    const isIc = !isOwner && (await this.requireInternalRead(actor)).isIc;

    const view = {
      ...this.formatDispute(dispute),
      bookingCode: dispute.booking.code,
      vehicleLabel: dispute.booking.vehicleLabel,
      customerIdMasked: maskSensitiveId(dispute.customerId),
      deduction: {
        ...this.formatDeduction(dispute.deduction),
        evidence: dispute.deduction.evidence,
      },
      escalations: dispute.escalations,
      events: dispute.events,
      icNotes: isOwner ? [] : dispute.icNotes,
      phoneAttempts: isOwner
        ? []
        : dispute.phoneAttempts.map((p) => ({
            id: p.id,
            outcome: p.outcome,
            note: p.note,
            attemptedAt: p.attemptedAt,
            phoneMasked: p.phoneNumber.slice(0, 3) + '****' + p.phoneNumber.slice(-3),
          })),
    };
    return isIc ? hideAccount(view, dispute.customerId) : view;
  }

  async slaSummary(actor: Actor) {
    await this.requireInternalRead(actor);
    const [level1, level2, level3, seriouslyOverdue, resolved, pendingDeliveries] = await Promise.all([
      this.db.customerDispute.count({where: {escalationLevel: 1, status: {notIn: ['RESOLVED', 'CLOSED']}}}),
      this.db.customerDispute.count({where: {escalationLevel: 2, status: {notIn: ['RESOLVED', 'CLOSED']}}}),
      this.db.customerDispute.count({where: {escalationLevel: 3, status: {notIn: ['RESOLVED', 'CLOSED']}}}),
      this.db.customerDispute.count({where: {status: 'SERIOUSLY_OVERDUE'}}),
      this.db.customerDispute.count({where: {status: {in: ['RESOLVED', 'CLOSED']}}}),
      this.db.notificationDelivery.count({where: {channel: 'EMAIL', status: {in: ['RETRYING', 'FAILED']}}}),
    ]);
    return {level1, level2, level3, seriouslyOverdue, resolved, failedOrRetryingEmails: pendingDeliveries};
  }

  private formatDeduction(d: {
    id: string;
    deductionCode: string;
    bookingId: string;
    paymentId: string;
    providerId: string;
    proposedAmount: Prisma.Decimal;
    approvedAmount: Prisma.Decimal | null;
    depositHeldAmount: Prisma.Decimal;
    currency: string;
    reason: string;
    status: string;
    reviewNote: string | null;
    reviewedAt: Date | null;
    notifiedAt: Date | null;
    notificationDeliveryId: string | null;
    disputeDeadlineAt: Date | null;
    customerAcceptedAt: Date | null;
    finalizedAt: Date | null;
    finalizedReason: string | null;
    createdAt: Date;
  }) {
    return {
      id: d.id,
      deductionCode: d.deductionCode,
      bookingId: d.bookingId,
      paymentId: d.paymentId,
      providerId: d.providerId,
      proposedAmount: d.proposedAmount.toString(),
      approvedAmount: d.approvedAmount?.toString() ?? null,
      depositHeldAmount: d.depositHeldAmount.toString(),
      currency: d.currency,
      reason: d.reason,
      status: d.status,
      reviewNote: d.reviewNote,
      reviewedAt: d.reviewedAt,
      notifiedAt: d.notifiedAt,
      notificationDeliveryId: d.notificationDeliveryId,
      disputeDeadlineAt: d.disputeDeadlineAt,
      customerAcceptedAt: d.customerAcceptedAt,
      finalizedAt: d.finalizedAt,
      finalizedReason: d.finalizedReason,
      createdAt: d.createdAt,
    };
  }

  private formatDispute(d: {
    id: string;
    disputeCode: string;
    deductionId: string;
    bookingId: string;
    customerId: string;
    reason: string;
    status: string;
    escalationLevel: number;
    slaStartedAt: Date;
    currentSlaDueAt: Date;
    resolutionAmount: Prisma.Decimal | null;
    resolutionNote: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: d.id,
      disputeCode: d.disputeCode,
      deductionId: d.deductionId,
      bookingId: d.bookingId,
      reason: d.reason,
      status: d.status,
      escalationLevel: d.escalationLevel,
      slaStartedAt: d.slaStartedAt,
      currentSlaDueAt: d.currentSlaDueAt,
      resolutionAmount: d.resolutionAmount?.toString() ?? null,
      resolutionNote: d.resolutionNote,
      resolvedAt: d.resolvedAt,
      createdAt: d.createdAt,
    };
  }
}
