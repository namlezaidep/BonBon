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
import {NotificationService} from '../notifications/notification.service';
import {RolesService} from '../roles/roles.module';
import {MockRefundGateway} from './mock-refund.gateway';
import type {
  CreateRefundDto,
  CreateRefundPolicyDraftDto,
  ExecuteRefundDto,
  ReconcileRefundDto,
  RefundListQueryDto,
  ReviewRefundDto,
} from './refund.dto';
import {
  activeRefundStatuses,
  assertRefundWithinCeiling,
  canTransitionRefund,
  computeRefundableRemaining,
} from './refund-state';

function generateRefundCode() {
  return 'RFD-' + randomBytes(5).toString('hex').toUpperCase();
}

@Injectable()
export class RefundsService {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly gateway: MockRefundGateway,
    private readonly notifications: NotificationService,
  ) {}

  private async requireInternalRead(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('STAFF') && !roles.includes('FINANCE') && !roles.includes('ADMIN')) {
      throw new ForbiddenException();
    }
    return {roles, isIc};
  }

  private async requireFinanceOrAdmin(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('FINANCE') && !roles.includes('ADMIN')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  private async requireStaffOrFinance(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('STAFF') && !roles.includes('FINANCE') && !roles.includes('ADMIN')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  /**
   * Authoritative collected amount from a payment (handles Prompt 09 legacy late payments where paidAmount was 0).
   */
  private async computeCollectedAmount(tx: Prisma.TransactionClient, paymentId: string): Promise<bigint> {
    const payment = await tx.payment.findUniqueOrThrow({
      where: {id: paymentId},
      include: {exceptions: true},
    });
    const paid = BigInt(payment.paidAmount.toString());
    if (paid > 0n) return paid;
    const lateOrOver = payment.exceptions
      .filter((e) =>
        ['LATE_PAYMENT_AFTER_EXPIRY', 'OVERPAYMENT', 'DUPLICATE_TRANSACTION'].includes(e.exceptionType) &&
        e.receivedAmount !== null,
      )
      .reduce((max, e) => {
        const val = BigInt(e.receivedAmount!.toString());
        return val > max ? val : max;
      }, 0n);
    return lateOrOver;
  }

  async createRefundRequest(actor: Actor, body: CreateRefundDto, correlationId: string) {
    await this.requireStaffOrFinance(actor);
    const idempotencyKey = (body.idempotencyKey || randomUUID()).toLowerCase();

    const seed = await this.db.payment.findUnique({
      where: {id: body.paymentId},
      select: {id: true, bookingId: true, booking: {select: {vehicleId: true}}},
    });
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${body.paymentId}::uuid FOR UPDATE`;

      const existing = await tx.refund.findUnique({
        where: {paymentId_idempotencyKey: {paymentId: body.paymentId, idempotencyKey}},
      });
      if (existing) {
        if (existing.amount.toString() !== body.amount || existing.refundType !== body.refundType) {
          throw new ConflictException();
        }
        return this.formatRefund(existing);
      }

      const payment = await tx.payment.findUniqueOrThrow({
        where: {id: body.paymentId},
        include: {booking: true},
      });
      // Executing a refund resolves the linked exception, so both links must belong to this payment.
      if (
        (body.paymentAllocationId && !await tx.paymentAllocation.findFirst({where: {id: body.paymentAllocationId, paymentId: payment.id}, select: {id: true}})) ||
        (body.paymentExceptionId && !await tx.paymentException.findFirst({where: {id: body.paymentExceptionId, paymentId: payment.id}, select: {id: true}}))
      ) throw new NotFoundException();
      const collected = await this.computeCollectedAmount(tx, payment.id);
      const existingRefunds = await tx.refund.findMany({
        where: {paymentId: payment.id, status: {in: [...activeRefundStatuses]}},
        select: {amount: true},
      });
      const remaining = computeRefundableRemaining(
        collected,
        existingRefunds.map((r) => r.amount.toString()),
      );
      try {
        assertRefundWithinCeiling(body.amount, remaining);
      } catch {
        throw new ConflictException();
      }

      const refundId = randomUUID();
      const created = await tx.refund.create({
        data: {
          id: refundId,
          refundCode: generateRefundCode(),
          idempotencyKey,
          bookingId: payment.bookingId,
          paymentId: payment.id,
          paymentAllocationId: body.paymentAllocationId ?? null,
          paymentExceptionId: body.paymentExceptionId ?? null,
          policyVersionId: body.policyVersionId ?? null,
          refundType: body.refundType,
          amount: body.amount,
          currency: payment.currency,
          reason: body.reason,
          status: 'PENDING_REVIEW',
          requestedBy: actor.accountId,
          gateway: payment.gateway,
        },
      });
      await tx.refundEvent.create({
        data: {
          id: randomUUID(),
          refundId,
          actorId: actor.accountId,
          action: 'CREATED',
          toStatus: 'PENDING_REVIEW',
          reason: body.reason,
          correlationId,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'refund',
        resourceId: refundId,
        action: 'REFUND_REQUESTED',
        detail: {
          paymentId: payment.id,
          refundType: body.refundType,
          amount: body.amount,
          refundableRemainingAfter: (remaining - BigInt(body.amount)).toString(),
        },
      });
      return this.formatRefund(created);
    });
  }

  async reviewRefund(actor: Actor, refundId: string, body: ReviewRefundDto, correlationId: string) {
    await this.requireFinanceOrAdmin(actor);
    const seed = await this.db.refund.findUnique({
      where: {id: refundId},
      select: {id: true, bookingId: true, paymentId: true, booking: {select: {vehicleId: true}}},
    });
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${seed.paymentId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM refund WHERE id=${refundId}::uuid FOR UPDATE`;

      const {now} = await bookingTime(tx);
      const refund = await tx.refund.findUniqueOrThrow({where: {id: refundId}});
      const target =
        body.action === 'APPROVE' ? 'APPROVED' : body.action === 'REJECT' ? 'REJECTED' : 'CANCELLED';
      if (!canTransitionRefund(refund.status, target)) throw new ConflictException();

      const updated = await tx.refund.update({
        where: {id: refundId},
        data: {
          status: target,
          approvedBy: body.action === 'APPROVE' ? actor.accountId : refund.approvedBy,
          approvedAt: body.action === 'APPROVE' ? now : refund.approvedAt,
          decisionNote: body.note,
        },
      });
      await tx.refundEvent.create({
        data: {
          id: randomUUID(),
          refundId,
          actorId: actor.accountId,
          action: body.action,
          fromStatus: refund.status,
          toStatus: target,
          reason: body.note,
          correlationId,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'refund',
        resourceId: refundId,
        action: 'REFUND_' + body.action,
        detail: {fromStatus: refund.status, toStatus: target, note: body.note},
      });
      return this.formatRefund(updated);
    });
  }

  async executeRefund(actor: Actor, refundId: string, body: ExecuteRefundDto, correlationId: string) {
    await this.requireFinanceOrAdmin(actor);
    const seed = await this.db.refund.findUnique({
      where: {id: refundId},
      select: {id: true, bookingId: true, paymentId: true, booking: {select: {vehicleId: true}}},
    });
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${seed.paymentId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM refund WHERE id=${refundId}::uuid FOR UPDATE`;

      const {now} = await bookingTime(tx);
      const refund = await tx.refund.findUniqueOrThrow({
        where: {id: refundId},
        include: {booking: true, attempts: {orderBy: {attemptNumber: 'desc'}, take: 1}},
      });
      if (!canTransitionRefund(refund.status, 'PROCESSING')) throw new ConflictException();
      if (!this.gateway.isEnabled()) throw new ForbiddenException();

      const attemptNumber = (refund.attempts[0]?.attemptNumber ?? 0) + 1;
      const gatewayOrderId = `${refund.refundCode.replace(/-/g, '')}A${attemptNumber}`;

      await tx.refund.update({where: {id: refundId}, data: {status: 'PROCESSING'}});
      const gwResult = await this.gateway.execute({
        refundCode: refund.refundCode,
        gatewayOrderId,
        amountVnd: BigInt(refund.amount.toString()),
        scenario: body.scenario,
      });

      await tx.refundAttempt.create({
        data: {
          id: randomUUID(),
          refundId,
          attemptNumber,
          gateway: refund.gateway,
          gatewayOrderId,
          gatewayTransactionId: gwResult.gatewayTransactionId ?? null,
          amount: refund.amount.toString(),
          currency: refund.currency,
          status: gwResult.status === 'SUCCEEDED' ? 'SUCCEEDED' : gwResult.status === 'FAILED' ? 'FAILED' : 'UNKNOWN',
          responseCode: gwResult.responseCode,
          requestPayload: gwResult.sanitizedRequestPayload as Prisma.InputJsonValue,
          responsePayload: gwResult.sanitizedResponsePayload as Prisma.InputJsonValue,
          completedAt: gwResult.status === 'UNKNOWN' ? null : now,
        },
      });

      const finalStatus =
        gwResult.status === 'SUCCEEDED'
          ? 'SUCCEEDED'
          : gwResult.status === 'FAILED'
            ? 'FAILED'
            : 'REQUIRES_RECONCILIATION';

      const updated = await tx.refund.update({
        where: {id: refundId},
        data: {
          status: finalStatus,
          gatewayReference: gwResult.gatewayTransactionId ?? refund.gatewayReference,
          completedAt: gwResult.status === 'SUCCEEDED' ? now : null,
        },
      });
      await tx.refundEvent.create({
        data: {
          id: randomUUID(),
          refundId,
          actorId: actor.accountId,
          action: 'EXECUTE_' + gwResult.status,
          fromStatus: refund.status,
          toStatus: finalStatus,
          reason: `Gateway response ${gwResult.responseCode}`,
          correlationId,
        },
      });
      if (finalStatus === 'SUCCEEDED' && refund.paymentExceptionId) {
        await tx.paymentException.update({
          where: {id: refund.paymentExceptionId},
          data: {
            status: 'RESOLVED',
            resolvedBy: actor.accountId,
            resolvedAt: now,
            resolutionNote: `Refunded via ${refund.refundCode} (${gwResult.gatewayTransactionId})`,
          },
        });
      }
      await this.notifications.notifyUser(tx, {
        accountId: refund.booking.customerId,
        eventType: 'REFUND_' + finalStatus,
        resourceType: 'refund',
        resourceId: refundId,
        subject: `Cập nhật hoàn tiền ${refund.refundCode}`,
        body: `Khoản hoàn tiền ${refund.amount.toString()} VND hiện ở trạng thái ${finalStatus}.`,
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'refund',
        resourceId: refundId,
        action: 'REFUND_' + finalStatus,
        detail: {amount: refund.amount.toString(), gatewayReference: gwResult.gatewayTransactionId ?? null},
      });
      return this.formatRefund(updated);
    });
  }

  async reconcileRefund(actor: Actor, refundId: string, body: ReconcileRefundDto, correlationId: string) {
    await this.requireFinanceOrAdmin(actor);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM refund WHERE id=${refundId}::uuid FOR UPDATE`;
      const {now} = await bookingTime(tx);
      const refund = await tx.refund.findUnique({where: {id: refundId}});
      if (!refund) throw new NotFoundException();
      if (refund.status !== 'REQUIRES_RECONCILIATION') throw new ConflictException();
      if (body.resolution === 'MARK_SUCCEEDED' && !body.gatewayReference) throw new BadRequestException();

      const target = body.resolution === 'MARK_SUCCEEDED' ? 'SUCCEEDED' : 'FAILED';
      const updated = await tx.refund.update({
        where: {id: refundId},
        data: {
          status: target,
          gatewayReference: body.gatewayReference ?? refund.gatewayReference,
          completedAt: target === 'SUCCEEDED' ? now : null,
          decisionNote: body.reason,
        },
      });
      await tx.refundEvent.create({
        data: {
          id: randomUUID(),
          refundId,
          actorId: actor.accountId,
          action: 'RECONCILE_' + target,
          fromStatus: refund.status,
          toStatus: target,
          reason: body.reason,
          correlationId,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'refund',
        resourceId: refundId,
        action: 'REFUND_RECONCILED_' + target,
        detail: {reason: body.reason, gatewayReference: body.gatewayReference ?? null},
      });
      return this.formatRefund(updated);
    });
  }

  async listForCustomer(actor: Actor) {
    const rows = await this.db.refund.findMany({
      where: {booking: {customerId: actor.accountId}},
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      include: {booking: {select: {code: true, vehicleLabel: true}}},
    });
    return {items: rows.map((r) => ({...this.formatRefund(r), bookingCode: r.booking.code, vehicleLabel: r.booking.vehicleLabel}))};
  }

  async detailForCustomer(actor: Actor, refundId: string) {
    const row = await this.db.refund.findUnique({
      where: {id: refundId},
      include: {
        booking: {select: {customerId: true, code: true, vehicleLabel: true}},
        events: {orderBy: {createdAt: 'desc'}},
      },
    });
    if (!row || row.booking.customerId !== actor.accountId) throw new NotFoundException();
    return {
      ...this.formatRefund(row),
      bookingCode: row.booking.code,
      vehicleLabel: row.booking.vehicleLabel,
      events: row.events,
    };
  }

  async listForStaff(actor: Actor, query: RefundListQueryDto) {
    await this.requireInternalRead(actor);
    const rows = await this.db.refund.findMany({
      where: {
        ...(query.status ? {status: query.status} : {}),
        ...(query.refundType ? {refundType: query.refundType} : {}),
      },
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: query.limit ?? 20,
      include: {
        booking: {select: {code: true, status: true}},
        payment: {select: {paymentCode: true, status: true, paidAmount: true}},
      },
    });
    return {
      items: rows.map((r) => ({
        ...this.formatRefund(r),
        bookingCode: r.booking.code,
        bookingStatus: r.booking.status,
        paymentCode: r.payment.paymentCode,
        paymentStatus: r.payment.status,
        paymentPaidAmount: r.payment.paidAmount.toString(),
      })),
    };
  }

  async detailForStaff(actor: Actor, refundId: string) {
    await this.requireInternalRead(actor);
    const row = await this.db.refund.findUnique({
      where: {id: refundId},
      include: {
        booking: {select: {code: true, status: true, vehicleLabel: true}},
        payment: {select: {paymentCode: true, status: true, paidAmount: true, totalAmount: true}},
        attempts: {orderBy: {attemptNumber: 'desc'}},
        events: {orderBy: {createdAt: 'desc'}},
      },
    });
    if (!row) throw new NotFoundException();
    return {
      ...this.formatRefund(row),
      bookingCode: row.booking.code,
      bookingStatus: row.booking.status,
      vehicleLabel: row.booking.vehicleLabel,
      paymentCode: row.payment.paymentCode,
      paymentStatus: row.payment.status,
      paymentPaidAmount: row.payment.paidAmount.toString(),
      paymentTotalAmount: row.payment.totalAmount.toString(),
      attempts: row.attempts.map((a) => ({...a, amount: a.amount.toString()})),
      events: row.events,
    };
  }

  async reconciliationOverview(actor: Actor) {
    await this.requireInternalRead(actor);
    const [pendingReview, approved, requiresRecon, succeeded, failed, paymentRefundRequired] =
      await Promise.all([
        this.db.refund.count({where: {status: 'PENDING_REVIEW'}}),
        this.db.refund.count({where: {status: 'APPROVED'}}),
        this.db.refund.count({where: {status: 'REQUIRES_RECONCILIATION'}}),
        this.db.refund.count({where: {status: 'SUCCEEDED'}}),
        this.db.refund.count({where: {status: 'FAILED'}}),
        this.db.payment.findMany({
          where: {status: {in: ['REFUND_REQUIRED', 'PARTIALLY_PAID']}},
          include: {
            booking: {select: {code: true, status: true}},
            refunds: {select: {id: true, amount: true, status: true}},
            exceptions: {where: {status: {in: ['OPEN', 'REFUND_REQUIRED']}}, select: {id: true, exceptionType: true, receivedAmount: true}},
          },
          orderBy: {createdAt: 'desc'},
          take: 25,
        }),
      ]);
    return {
      summary: {pendingReview, approved, requiresReconciliation: requiresRecon, succeeded, failed},
      pendingPayments: paymentRefundRequired.map((p) => ({
        paymentId: p.id,
        paymentCode: p.paymentCode,
        bookingId: p.bookingId,
        bookingCode: p.booking.code,
        bookingStatus: p.booking.status,
        paymentStatus: p.status,
        totalAmount: p.totalAmount.toString(),
        paidAmount: p.paidAmount.toString(),
        refundedAmount: p.refunds
          .filter((r) => activeRefundStatuses.includes(r.status as typeof activeRefundStatuses[number]))
          .reduce((s, r) => s + BigInt(r.amount.toString()), 0n)
          .toString(),
        exceptions: p.exceptions.map((e) => ({
          id: e.id,
          exceptionType: e.exceptionType,
          receivedAmount: e.receivedAmount?.toString() ?? null,
        })),
      })),
    };
  }

  async createPolicyDraft(actor: Actor, body: CreateRefundPolicyDraftDto) {
    await this.requireFinanceOrAdmin(actor);
    const latest = await this.db.refundPolicyVersion.findFirst({
      where: {code: body.code},
      orderBy: {version: 'desc'},
    });
    return this.db.refundPolicyVersion.create({
      data: {
        id: randomUUID(),
        code: body.code,
        version: (latest?.version ?? 0) + 1,
        refundType: body.refundType,
        status: 'DRAFT',
        approvalStatus: 'OWNER_APPROVAL_REQUIRED',
        description: body.description,
        createdBy: actor.accountId,
      },
    });
  }

  async listPolicies(actor: Actor) {
    await this.requireInternalRead(actor);
    return {
      items: await this.db.refundPolicyVersion.findMany({orderBy: [{code: 'asc'}, {version: 'desc'}]}),
    };
  }

  private formatRefund(r: {
    id: string;
    refundCode: string;
    bookingId: string;
    paymentId: string;
    paymentAllocationId: string | null;
    paymentExceptionId: string | null;
    refundType: string;
    amount: Prisma.Decimal;
    currency: string;
    reason: string;
    status: string;
    gateway: string;
    gatewayReference: string | null;
    decisionNote: string | null;
    requestedBy: string | null;
    approvedBy: string | null;
    approvedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: r.id,
      refundCode: r.refundCode,
      bookingId: r.bookingId,
      paymentId: r.paymentId,
      paymentAllocationId: r.paymentAllocationId,
      paymentExceptionId: r.paymentExceptionId,
      refundType: r.refundType,
      amount: r.amount.toString(),
      currency: r.currency,
      reason: r.reason,
      status: r.status,
      gateway: r.gateway,
      gatewayReference: r.gatewayReference,
      decisionNote: r.decisionNote,
      requestedBy: r.requestedBy,
      approvedBy: r.approvedBy,
      approvedAt: r.approvedAt,
      completedAt: r.completedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }
}
