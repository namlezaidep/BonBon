import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {Prisma, type Booking} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {BookingLedger} from '../bookings/booking-ledger';
import {bookingTransition} from '../bookings/booking-state';
import {PrismaService} from '../database/prisma.module';
import {hideAccount, maskSensitiveId} from '../deposit-deductions/deduction-dispute-state';
import {inspectEvidenceFile} from '../incidents/evidence-storage';
import {PlatformFeesService} from '../platform-fees/platform-fees.service';
import {ProviderPayoutsService} from '../provider-payouts/provider-payouts.service';
import {RolesService} from '../roles/roles.module';
import {VehicleAccess} from '../vehicles/vehicle-access';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {assertVehicleSafe} from '../vehicles/vehicle-safety';
import type {
  ChecklistDto,
  CustomerReturnConfirmDto,
  HandoverEvidenceDto,
  ReturnEvidenceDto,
  ReviseContractDto,
} from './rental.dto';
import {
  compareHandoverAndReturn,
  hashContractSnapshot,
  type ConditionSnapshot,
} from './rental-state';

const code = (p: string) => `${p}-${randomBytes(5).toString('hex').toUpperCase()}`;

@Injectable()
export class RentalsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: VehicleAccess,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly ledger: BookingLedger,
    private readonly platformFees: PlatformFeesService,
    private readonly payouts: ProviderPayoutsService,
  ) {}

  private async authorizeBookingView(actor: Actor, bookingId: string) {
    const booking = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!booking) throw new NotFoundException();
    if (booking.customerId === actor.accountId) return {booking, role: 'CUSTOMER' as const};
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc || roles.includes('STAFF') || roles.includes('ADMIN') || roles.includes('FINANCE')) {
      return {booking, role: isIc ? ('INTERNAL_CONTROL' as const) : ('INTERNAL' as const)};
    }
    try {
      await this.access.providerScope(this.db, actor, booking.providerId, booking.branchId, 'booking:read', false);
      return {booking, role: 'PROVIDER' as const};
    } catch {
      throw new NotFoundException();
    }
  }

  /** Outsiders get 404; people who may read the booking but not record its handover get 403. */
  private async authorizeEvidence(actor: Actor, booking: Booking) {
    try {
      await this.db.$transaction((tx) => this.access.providerScope(tx, actor, booking.providerId, booking.branchId, 'handover:record', true));
    } catch (error) {
      await this.authorizeBookingView(actor, booking.id);
      throw error;
    }
  }

  /** Contracts are written by the provider or BonBon staff; Internal Control only reads, whatever other role it holds. */
  private async authorizeContractWrite(tx: Prisma.TransactionClient, actor: Actor, booking: {providerId: string; branchId: string | null}) {
    if (await this.roles.isInternalControl(actor.accountId, tx)) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId, tx);
    if (!roles.includes('STAFF') && !roles.includes('ADMIN')) {
      await this.access.providerScope(tx, actor, booking.providerId, booking.branchId, 'booking:process', true);
    }
  }

  private async buildContractSnapshot(tx: Prisma.TransactionClient, bookingId: string) {
    const booking = await tx.booking.findUniqueOrThrow({
      where: {id: bookingId},
      include: {
        vehicle: true,
        provider: {include: {c2cHost: true, business: true}},
        price: true,
        policies: {orderBy: {category: 'asc'}},
        payments: {where: {status: 'SUCCEEDED'}, take: 1},
      },
    });
    const details = (booking.vehicle.details ?? {}) as Record<string, unknown>;
    return {
      bookingCode: booking.code,
      bookingId: booking.id,
      customerRefMasked: maskSensitiveId(booking.customerId),
      providerId: booking.providerId,
      providerType: booking.provider.type,
      providerName: booking.provider.c2cHost?.legalFullName ?? booking.provider.business?.legalName ?? 'Provider',
      vehicleId: booking.vehicleId,
      vehicleLabel: booking.vehicleLabel,
      plate: booking.vehicle.plate,
      vinMasked: maskSensitiveId(booking.vehicle.vin),
      vehicleCategory: String(details.category ?? ''),
      startAt: booking.startAt.toISOString(),
      endAt: booking.endAt.toISOString(),
      pickupLocation: booking.pickupLocation,
      returnLocation: booking.pickupLocation,
      dailyPriceVnd: booking.price?.dailyPrice.toString() ?? '0',
      rentalDays: booking.price?.rentalDays ?? 0,
      rentAmountVnd: booking.price?.rentAmount.toString() ?? '0',
      depositAmountVnd: booking.price?.depositAmount?.toString() ?? null,
      currency: booking.price?.currency ?? 'VND',
      paymentGateway: booking.payments[0]?.gateway ?? 'UNKNOWN',
      policies: booking.policies.map((p) => ({
        policyVersionId: p.policyVersionId,
        category: p.category,
        version: p.version,
        content: p.content,
      })),
      legalNotice: 'LEGAL_REVIEW_REQUIRED: In-app acceptance is recorded as operational evidence, not certified e-signature.',
    };
  }

  // ==================== CONTRACT ====================

  async createContract(actor: Actor, bookingId: string, correlationId: string) {
    const seed = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${bookingId}::uuid FOR UPDATE`;

      await this.authorizeContractWrite(tx, actor, seed);

      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {
          payments: {where: {status: 'SUCCEEDED'}, include: {allocations: true}, take: 1},
          contracts: {orderBy: {version: 'desc'}, take: 1},
        },
      });
      if (booking.status !== 'CONFIRMED') throw new ConflictException();
      const payment = booking.payments[0];
      if (
        !payment ||
        !payment.allocations.some((a) => a.componentType === 'RENTAL_FEE' && a.status === 'SUCCEEDED') ||
        !payment.allocations.some((a) => a.componentType === 'DEPOSIT' && a.status === 'SUCCEEDED')
      ) {
        throw new ConflictException();
      }
      if (booking.contracts[0] && ['PENDING_CUSTOMER_ACCEPTANCE', 'ACTIVE'].includes(booking.contracts[0].status)) {
        return booking.contracts[0];
      }

      const {now} = await bookingTime(tx);
      const snapshot = await this.buildContractSnapshot(tx, bookingId);
      const snapshotHash = hashContractSnapshot(snapshot);
      const version = (booking.contracts[0]?.version ?? 0) + 1;

      const contract = await tx.rentalContract.create({
        data: {
          id: randomUUID(),
          contractCode: code('CTR'),
          bookingId,
          version,
          status: 'PENDING_CUSTOMER_ACCEPTANCE',
          snapshotJson: snapshot as Prisma.InputJsonValue,
          snapshotHash,
          legalReviewStatus: 'LEGAL_REVIEW_REQUIRED',
          createdBy: actor.accountId,
          issuedAt: now,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'rental_contract',
        resourceId: contract.id,
        action: 'CONTRACT_ISSUED',
        detail: {bookingId, version, snapshotHash},
      });
      return contract;
    });
  }

  async reviseContract(actor: Actor, contractId: string, body: ReviseContractDto, correlationId: string) {
    const seed = await this.db.rentalContract.findUnique({where: {id: contractId}, include: {booking: true}});
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM rental_contract WHERE id=${contractId}::uuid FOR UPDATE`;

      const old = await tx.rentalContract.findUnique({where: {id: contractId}, include: {booking: true}});
      if (!old) throw new NotFoundException();
      if (['COMPLETED', 'CANCELLED', 'SUPERSEDED'].includes(old.status)) throw new ConflictException();

      await this.authorizeContractWrite(tx, actor, old.booking);

      const {now} = await bookingTime(tx);
      await tx.rentalContract.update({where: {id: old.id}, data: {status: 'SUPERSEDED'}});
      const snapshot = await this.buildContractSnapshot(tx, old.bookingId);
      const snapshotHash = hashContractSnapshot(snapshot);
      const revised = await tx.rentalContract.create({
        data: {
          id: randomUUID(),
          contractCode: code('CTR'),
          bookingId: old.bookingId,
          version: old.version + 1,
          previousVersionId: old.id,
          status: 'PENDING_CUSTOMER_ACCEPTANCE',
          snapshotJson: snapshot as Prisma.InputJsonValue,
          snapshotHash,
          changeReason: body.changeReason,
          legalReviewStatus: 'LEGAL_REVIEW_REQUIRED',
          createdBy: actor.accountId,
          issuedAt: now,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'rental_contract',
        resourceId: revised.id,
        action: 'CONTRACT_REVISED',
        detail: {previousVersionId: old.id, version: revised.version, changeReason: body.changeReason},
      });
      return revised;
    });
  }

  async acceptContract(
    actor: Actor,
    contractId: string,
    meta: {ipAddress?: string; userAgent?: string},
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rental_contract WHERE id=${contractId}::uuid FOR UPDATE`;
      const contract = await tx.rentalContract.findUnique({
        where: {id: contractId},
        include: {booking: true, acceptance: true},
      });
      if (!contract || contract.booking.customerId !== actor.accountId) throw new NotFoundException();
      if (contract.acceptance) return contract;
      if (contract.status !== 'PENDING_CUSTOMER_ACCEPTANCE') throw new ConflictException();

      const {now} = await bookingTime(tx);
      await tx.rentalContractAcceptance.create({
        data: {
          id: randomUUID(),
          contractId,
          acceptedBy: actor.accountId,
          snapshotHash: contract.snapshotHash,
          method: 'IN_APP_CONFIRMATION',
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent?.slice(0, 250) ?? null,
          legalStatus: 'LEGAL_REVIEW_REQUIRED',
          acceptedAt: now,
        },
      });
      const active = await tx.rentalContract.update({
        where: {id: contractId},
        data: {status: 'ACTIVE'},
        include: {acceptance: true},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'rental_contract',
        resourceId: contractId,
        action: 'CONTRACT_ACCEPTED_BY_CUSTOMER',
        detail: {bookingId: contract.bookingId, snapshotHash: contract.snapshotHash},
      });
      return active;
    });
  }

  // ==================== HANDOVER ====================

  async upsertHandover(actor: Actor, bookingId: string, body: ChecklistDto, correlationId: string) {
    const seed = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.vehicleId);
      await tx.$queryRaw`SELECT id FROM vehicle_handover WHERE booking_id=${bookingId}::uuid FOR UPDATE`;
      await this.access.providerScope(tx, actor, seed.providerId, seed.branchId, 'handover:record', true);

      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {
          contracts: {where: {status: 'ACTIVE'}, take: 1},
          handover: true,
        },
      });
      if (booking.status !== 'CONFIRMED') throw new ConflictException();
      const activeContract = booking.contracts[0];
      if (!activeContract) throw new ConflictException();
      if (booking.handover?.status === 'HANDOVER_COMPLETED') throw new ConflictException();

      const checklistPayload = {
        ...(body.checklist ?? {}),
        damages: body.damages ?? [],
        accessories: body.accessories ?? [],
      };
      const {now} = await bookingTime(tx);

      if (booking.handover) {
        const updated = await tx.vehicleHandover.update({
          where: {id: booking.handover.id},
          data: {
            actualAt: now,
            location: body.location,
            odometerKm: body.odometerKm,
            fuelOrBatteryPct: body.fuelOrBatteryPct,
            checklistJson: checklistPayload as Prisma.InputJsonValue,
            providerNotes: body.notes ?? null,
            // The customer must only ever confirm what the provider confirmed: a later edit needs a new confirmation.
            ...(booking.handover.status === 'PROVIDER_CONFIRMED' ? {status: 'DRAFT', providerConfirmedAt: null} : {}),
          },
        });
        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'vehicle_handover',
          resourceId: updated.id,
          action: 'HANDOVER_DRAFT_UPDATED',
          detail: {
            bookingId, fromStatus: booking.handover.status,
            odometerKm: [booking.handover.odometerKm, updated.odometerKm], fuelOrBatteryPct: [booking.handover.fuelOrBatteryPct, updated.fuelOrBatteryPct],
          },
        });
        return updated;
      }

      const created = await tx.vehicleHandover.create({
        data: {
          id: randomUUID(),
          handoverCode: code('HND'),
          bookingId,
          contractId: activeContract.id,
          status: 'DRAFT',
          actualAt: now,
          location: body.location,
          handedOverBy: actor.accountId,
          odometerKm: body.odometerKm,
          fuelOrBatteryPct: body.fuelOrBatteryPct,
          checklistJson: checklistPayload as Prisma.InputJsonValue,
          providerNotes: body.notes ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_handover',
        resourceId: created.id,
        action: 'HANDOVER_DRAFT_CREATED',
        detail: {bookingId, odometerKm: body.odometerKm},
      });
      return created;
    });
  }

  async uploadHandoverEvidence(
    actor: Actor, handoverId: string, body: HandoverEvidenceDto, file: UploadedVehicleFile | undefined, correlationId: string,
  ) {
    const seed = await this.db.vehicleHandover.findUnique({where: {id: handoverId}, select: {booking: true}});
    if (!seed) throw new NotFoundException();
    await this.authorizeEvidence(actor, seed.booking);
    const inspected = await inspectEvidenceFile(file);
    return this.db.$transaction(async (tx) => {
      // The status is read again under the row lock, so nothing is added to a record that was completed meanwhile.
      await tx.$queryRaw`SELECT id FROM vehicle_handover WHERE id=${handoverId}::uuid FOR UPDATE`;
      const record = await tx.vehicleHandover.findUniqueOrThrow({where: {id: handoverId}, select: {status: true, bookingId: true}});
      await this.access.providerScope(tx, actor, seed.booking.providerId, seed.booking.branchId, 'handover:record', true);
      if (record.status === 'HANDOVER_COMPLETED') throw new ConflictException();
      const ev = await tx.vehicleHandoverEvidence.create({
        data: {
          id: randomUUID(),
          handoverId,
          bookingId: record.bookingId,
          uploadedBy: actor.accountId,
          kind: body.kind,
          label: body.label,
          mimeType: inspected.mimeType,
          sizeBytes: inspected.sizeBytes,
          sha256: inspected.sha256,
          content: new Uint8Array(inspected.content),
        },
        select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_handover_evidence',
        resourceId: ev.id,
        action: 'HANDOVER_EVIDENCE_UPLOADED',
        detail: {handoverId, kind: ev.kind, mimeType: ev.mimeType, sizeBytes: ev.sizeBytes, sha256: ev.sha256},
      });
      return ev;
    });
  }

  async providerConfirmHandover(actor: Actor, handoverId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vehicle_handover WHERE id=${handoverId}::uuid FOR UPDATE`;
      const h = await tx.vehicleHandover.findUnique({where: {id: handoverId}, include: {booking: true}});
      if (!h) throw new NotFoundException();
      await this.access.providerScope(tx, actor, h.booking.providerId, h.booking.branchId, 'handover:record', true);
      if (h.status !== 'DRAFT') throw new ConflictException();
      const {now} = await bookingTime(tx);
      const updated = await tx.vehicleHandover.update({
        where: {id: handoverId},
        data: {status: 'PROVIDER_CONFIRMED', providerConfirmedAt: now},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_handover',
        resourceId: handoverId,
        action: 'HANDOVER_PROVIDER_CONFIRMED',
        detail: {bookingId: h.bookingId},
      });
      return updated;
    });
  }

  async customerConfirmHandover(actor: Actor, handoverId: string, correlationId: string) {
    const seed = await this.db.vehicleHandover.findUnique({where: {id: handoverId}, select: {booking: {select: {vehicleId: true}}}});
    if (!seed) throw new NotFoundException();
    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM vehicle_handover WHERE id=${handoverId}::uuid FOR UPDATE`;
      const h = await tx.vehicleHandover.findUnique({where: {id: handoverId}, include: {booking: true}});
      if (!h || h.booking.customerId !== actor.accountId) throw new NotFoundException();
      if (h.status !== 'PROVIDER_CONFIRMED') throw new ConflictException();

      await assertVehicleSafe(tx, h.booking.vehicleId);
      const nextStatus = bookingTransition(h.booking.status, 'START_TRIP');
      if (!nextStatus) throw new ConflictException();
      // A contract revised after the handover was prepared must be accepted first; PostgreSQL enforces the same.
      if (!await tx.rentalContract.findFirst({where: {bookingId: h.bookingId, status: 'ACTIVE'}, select: {id: true}})) throw new ConflictException();

      const {now} = await bookingTime(tx);
      const updatedHandover = await tx.vehicleHandover.update({
        where: {id: handoverId},
        data: {
          status: 'HANDOVER_COMPLETED',
          receivedBy: actor.accountId,
          customerConfirmedAt: now,
          completedAt: now,
        },
      });
      const updatedBooking = await tx.booking.update({
        where: {id: h.bookingId},
        data: {status: nextStatus},
      });
      await this.ledger.record(tx, updatedBooking, 'HANDOVER_COMPLETED', correlationId, {
        actorId: actor.accountId,
        fromStatus: h.booking.status,
        reason: `Handover ${h.handoverCode} completed`,
      });
      return {handover: updatedHandover, bookingStatus: updatedBooking.status};
    });
  }

  // ==================== RETURN ====================

  async upsertReturn(actor: Actor, bookingId: string, body: ChecklistDto, correlationId: string) {
    const seed = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.vehicleId);
      await tx.$queryRaw`SELECT id FROM vehicle_return WHERE booking_id=${bookingId}::uuid FOR UPDATE`;
      await this.access.providerScope(tx, actor, seed.providerId, seed.branchId, 'handover:record', true);

      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {handover: true, returnRecord: true},
      });
      if (booking.status !== 'IN_PROGRESS' || booking.handover?.status !== 'HANDOVER_COMPLETED') {
        throw new ConflictException();
      }
      if (booking.returnRecord?.status === 'RETURN_COMPLETED') throw new ConflictException();

      const hCheck = (booking.handover.checklistJson ?? {}) as ConditionSnapshot;
      const comparison = compareHandoverAndReturn(
        {
          odometerKm: booking.handover.odometerKm,
          fuelOrBatteryPct: booking.handover.fuelOrBatteryPct,
          damages: Array.isArray(hCheck.damages) ? hCheck.damages : [],
          accessories: Array.isArray(hCheck.accessories) ? hCheck.accessories : [],
        },
        {
          odometerKm: body.odometerKm,
          fuelOrBatteryPct: body.fuelOrBatteryPct,
          damages: body.damages ?? [],
          accessories: body.accessories ?? [],
        },
      );
      const checklistPayload = {
        ...(body.checklist ?? {}),
        damages: body.damages ?? [],
        accessories: body.accessories ?? [],
      };
      const {now} = await bookingTime(tx);

      if (booking.returnRecord) {
        const updated = await tx.vehicleReturn.update({
          where: {id: booking.returnRecord.id},
          data: {
            actualAt: now,
            location: body.location,
            odometerKm: body.odometerKm,
            fuelOrBatteryPct: body.fuelOrBatteryPct,
            checklistJson: checklistPayload as Prisma.InputJsonValue,
            comparisonJson: comparison as unknown as Prisma.InputJsonValue,
            providerNotes: body.notes ?? null,
            // The customer must only ever confirm what the provider confirmed: a later edit needs a new confirmation.
            ...(booking.returnRecord.status === 'PROVIDER_CONFIRMED' ? {status: 'DRAFT', providerConfirmedAt: null} : {}),
          },
        });
        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'vehicle_return',
          resourceId: updated.id,
          action: 'RETURN_DRAFT_UPDATED',
          detail: {
            bookingId, fromStatus: booking.returnRecord.status,
            odometerKm: [booking.returnRecord.odometerKm, updated.odometerKm], fuelOrBatteryPct: [booking.returnRecord.fuelOrBatteryPct, updated.fuelOrBatteryPct],
          },
        });
        return updated;
      }

      const created = await tx.vehicleReturn.create({
        data: {
          id: randomUUID(),
          returnCode: code('RET'),
          bookingId,
          handoverId: booking.handover.id,
          status: 'DRAFT',
          actualAt: now,
          location: body.location,
          receivedBy: actor.accountId,
          odometerKm: body.odometerKm,
          fuelOrBatteryPct: body.fuelOrBatteryPct,
          checklistJson: checklistPayload as Prisma.InputJsonValue,
          comparisonJson: comparison as unknown as Prisma.InputJsonValue,
          providerNotes: body.notes ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_return',
        resourceId: created.id,
        action: 'RETURN_DRAFT_CREATED',
        detail: {bookingId, odometerDeltaKm: comparison.odometerDeltaKm, hasIssues: comparison.hasIssues},
      });
      return created;
    });
  }

  async uploadReturnEvidence(
    actor: Actor, returnId: string, body: ReturnEvidenceDto, file: UploadedVehicleFile | undefined, correlationId: string,
  ) {
    const seed = await this.db.vehicleReturn.findUnique({where: {id: returnId}, select: {booking: true}});
    if (!seed) throw new NotFoundException();
    await this.authorizeEvidence(actor, seed.booking);
    const inspected = await inspectEvidenceFile(file);
    return this.db.$transaction(async (tx) => {
      // The status is read again under the row lock, so nothing is added to a record that was completed meanwhile.
      await tx.$queryRaw`SELECT id FROM vehicle_return WHERE id=${returnId}::uuid FOR UPDATE`;
      const record = await tx.vehicleReturn.findUniqueOrThrow({where: {id: returnId}, select: {status: true, bookingId: true}});
      await this.access.providerScope(tx, actor, seed.booking.providerId, seed.booking.branchId, 'handover:record', true);
      if (record.status === 'RETURN_COMPLETED') throw new ConflictException();
      const ev = await tx.vehicleReturnEvidence.create({
        data: {
          id: randomUUID(),
          returnId,
          bookingId: record.bookingId,
          uploadedBy: actor.accountId,
          kind: body.kind,
          label: body.label,
          mimeType: inspected.mimeType,
          sizeBytes: inspected.sizeBytes,
          sha256: inspected.sha256,
          content: new Uint8Array(inspected.content),
        },
        select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_return_evidence',
        resourceId: ev.id,
        action: 'RETURN_EVIDENCE_UPLOADED',
        detail: {returnId, kind: ev.kind, mimeType: ev.mimeType, sizeBytes: ev.sizeBytes, sha256: ev.sha256},
      });
      return ev;
    });
  }

  async providerConfirmReturn(actor: Actor, returnId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vehicle_return WHERE id=${returnId}::uuid FOR UPDATE`;
      const r = await tx.vehicleReturn.findUnique({where: {id: returnId}, include: {booking: true}});
      if (!r) throw new NotFoundException();
      await this.access.providerScope(tx, actor, r.booking.providerId, r.booking.branchId, 'handover:record', true);
      if (!['DRAFT', 'NEEDS_EVIDENCE'].includes(r.status)) throw new ConflictException();
      const {now} = await bookingTime(tx);
      const updated = await tx.vehicleReturn.update({
        where: {id: returnId},
        data: {status: 'PROVIDER_CONFIRMED', providerConfirmedAt: now},
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'vehicle_return',
        resourceId: returnId,
        action: 'RETURN_PROVIDER_CONFIRMED',
        detail: {bookingId: r.bookingId},
      });
      return updated;
    });
  }

  async customerConfirmReturn(
    actor: Actor,
    returnId: string,
    body: CustomerReturnConfirmDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vehicle_return WHERE id=${returnId}::uuid FOR UPDATE`;
      const r = await tx.vehicleReturn.findUnique({where: {id: returnId}, include: {booking: true}});
      if (!r || r.booking.customerId !== actor.accountId) throw new NotFoundException();
      if (r.status !== 'PROVIDER_CONFIRMED') throw new ConflictException();

      const nextStatus = bookingTransition(r.booking.status, 'MARK_RETURNED');
      if (!nextStatus) throw new ConflictException();

      const {now} = await bookingTime(tx);
      const updatedReturn = await tx.vehicleReturn.update({
        where: {id: returnId},
        data: {
          status: 'RETURN_COMPLETED',
          returnedBy: actor.accountId,
          customerConfirmedAt: now,
          customerDisagreementNote: body.disagreementNote ?? null,
          completedAt: now,
        },
      });
      const updatedBooking = await tx.booking.update({
        where: {id: r.bookingId},
        data: {status: nextStatus},
      });
      await this.ledger.record(tx, updatedBooking, 'RETURN_COMPLETED', correlationId, {
        actorId: actor.accountId,
        fromStatus: r.booking.status,
        reason: `Return ${r.returnCode} completed`,
      });
      return {returnRecord: updatedReturn, bookingStatus: updatedBooking.status};
    });
  }

  // ==================== COMPLETION + PROMPT 11 FINANCE OUTBOX ====================

  async checkCompletionEligibilityForActor(actor: Actor, bookingId: string) {
    await this.authorizeBookingView(actor, bookingId);
    return this.checkCompletionEligibility(bookingId);
  }

  async checkCompletionEligibility(bookingId: string) {
    const booking = await this.db.booking.findUnique({
      where: {id: bookingId},
      include: {
        handover: true,
        returnRecord: true,
        depositDeductions: {where: {status: {notIn: ['FINALIZED', 'REJECTED']}}, select: {id: true, status: true}},
        disputes: {where: {status: {notIn: ['RESOLVED', 'CLOSED']}}, select: {id: true, status: true}},
        completionEvent: true,
      },
    });
    if (!booking) throw new NotFoundException();
    const blockers: string[] = [];
    if (booking.status !== 'RETURN_PENDING_INSPECTION') blockers.push('BOOKING_NOT_PENDING_INSPECTION');
    if (booking.handover?.status !== 'HANDOVER_COMPLETED') blockers.push('HANDOVER_NOT_COMPLETED');
    if (booking.returnRecord?.status !== 'RETURN_COMPLETED') blockers.push('RETURN_NOT_COMPLETED');
    if (booking.depositDeductions.length > 0) blockers.push('OPEN_DEPOSIT_DEDUCTION');
    if (booking.disputes.length > 0) blockers.push('OPEN_CUSTOMER_DISPUTE');
    return {
      bookingId,
      bookingStatus: booking.status,
      eligible: blockers.length === 0,
      blockers,
      completionEvent: booking.completionEvent,
    };
  }

  async completeRental(actor: Actor, bookingId: string, correlationId: string) {
    const seed = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!seed) throw new NotFoundException();

    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    if (!roles.includes('STAFF') && !roles.includes('ADMIN')) {
      await this.access.providerScope(this.db, actor, seed.providerId, seed.branchId, 'handover:record', true);
    }

    const completion = await this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${bookingId}::uuid FOR UPDATE`;

      const existing = await tx.rentalCompletionEvent.findUnique({where: {bookingId}});
      if (existing) return existing;

      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {
          handover: true,
          returnRecord: true,
          contracts: {where: {status: 'ACTIVE'}, take: 1},
          depositDeductions: {where: {status: {notIn: ['FINALIZED', 'REJECTED']}}, select: {id: true, status: true}},
          disputes: {where: {status: {notIn: ['RESOLVED', 'CLOSED']}}, select: {id: true, status: true}},
        },
      });
      if (
        booking.status !== 'RETURN_PENDING_INSPECTION' ||
        booking.handover?.status !== 'HANDOVER_COMPLETED' ||
        booking.returnRecord?.status !== 'RETURN_COMPLETED' ||
        booking.depositDeductions.length > 0 ||
        booking.disputes.length > 0
      ) {
        throw new ConflictException();
      }
      const nextStatus = bookingTransition(booking.status, 'COMPLETE_TRIP');
      if (!nextStatus) throw new ConflictException();

      const {now} = await bookingTime(tx);
      const evt = await tx.rentalCompletionEvent.create({
        data: {
          id: randomUUID(),
          completionCode: code('CMP'),
          bookingId,
          handoverId: booking.handover.id,
          returnId: booking.returnRecord.id,
          confirmedBy: actor.accountId,
          completedAt: now,
          feeSyncStatus: 'PENDING',
          payoutSyncStatus: 'PENDING',
        },
      });
      const updated = await tx.booking.update({
        where: {id: bookingId},
        data: {status: nextStatus},
      });
      if (booking.contracts[0]) {
        await tx.rentalContract.update({
          where: {id: booking.contracts[0].id},
          data: {status: 'COMPLETED'},
        });
      }
      await this.ledger.record(tx, updated, 'COMPLETED', correlationId, {
        actorId: actor.accountId,
        fromStatus: booking.status,
        reason: `Trip completed (${evt.completionCode})`,
      });
      return evt;
    });

    // Safe outbox sync: Finance failure NEVER rolls back trip completion history!
    return this.syncCompletionOutbox(actor, bookingId, correlationId).catch(() => completion);
  }

  async syncCompletionOutbox(actor: Actor, bookingId: string, correlationId: string) {
    const seed = await this.db.booking.findUnique({where: {id: bookingId}});
    if (!seed) throw new NotFoundException();

    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    if (!roles.includes('STAFF') && !roles.includes('ADMIN') && !roles.includes('FINANCE')) {
      await this.access.providerScope(this.db, actor, seed.providerId, seed.branchId, 'handover:record', true);
    }

    const evt = await this.db.rentalCompletionEvent.findUnique({where: {bookingId}});
    if (!evt) throw new NotFoundException();

    let feeSyncStatus = evt.feeSyncStatus;
    let payoutSyncStatus = evt.payoutSyncStatus;
    let lastError: string | null = null;

    if (feeSyncStatus !== 'SYNCED') {
      try {
        await this.platformFees.recognizeForCompletion(
          actor,
          {bookingId, completionEventRef: evt.completionCode},
          correlationId,
        );
        feeSyncStatus = 'SYNCED';
      } catch (err) {
        feeSyncStatus = err instanceof ConflictException ? 'BLOCKED_POLICY' : 'FAILED';
        lastError = err instanceof Error ? err.message : 'FEE_SYNC_FAILED';
      }
    }

    if (payoutSyncStatus !== 'SYNCED') {
      if (roles.includes('FINANCE')) {
        try {
          // Already prepared by Finance on the payout screen: nothing left to hand over.
          const done = await this.db.providerPayout.findFirst({
            where: {bookingId, status: {notIn: ['WAITING_FOR_COMPLETION', 'PENDING_RECONCILIATION', 'ON_HOLD', 'CANCELLED']}}, select: {id: true},
          });
          const payout = done ? null : await this.payouts.preparePayout(actor, {bookingId}, correlationId);
          payoutSyncStatus = !payout || payout.status === 'READY' ? 'SYNCED' : 'BLOCKED_ELIGIBILITY';
        } catch (err) {
          payoutSyncStatus = err instanceof ConflictException ? 'BLOCKED_ELIGIBILITY' : 'FAILED';
          lastError = lastError ?? (err instanceof Error ? err.message : 'PAYOUT_SYNC_FAILED');
        }
      } else {
        payoutSyncStatus = 'PENDING';
      }
    }

    return this.db.rentalCompletionEvent.update({
      where: {id: evt.id},
      data: {
        feeSyncStatus,
        payoutSyncStatus,
        syncAttempts: evt.syncAttempts + 1,
        lastSyncError: lastError,
        syncedAt: feeSyncStatus === 'SYNCED' && payoutSyncStatus === 'SYNCED' ? new Date() : evt.syncedAt,
      },
    });
  }

  // ==================== READ QUERIES ====================

  async getBookingLifecycle(actor: Actor, bookingId: string) {
    const {role} = await this.authorizeBookingView(actor, bookingId);
    const booking = await this.db.booking.findUniqueOrThrow({
      where: {id: bookingId},
      include: {
        contracts: {orderBy: {version: 'desc'}, include: {acceptance: {omit: {ipAddress: role !== 'INTERNAL', userAgent: role !== 'INTERNAL'}}}},
        handover: {include: {evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true}}}},
        returnRecord: {include: {evidence: {select: {id: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true}}}},
        completionEvent: true,
        depositDeductions: {select: {id: true, deductionCode: true, status: true, proposedAmount: true, approvedAmount: true}},
      },
    });
    const ic = role === 'INTERNAL_CONTROL';
    const view = {
      bookingId: booking.id,
      bookingCode: booking.code,
      status: booking.status,
      vehicleLabel: booking.vehicleLabel,
      pickupLocation: booking.pickupLocation,
      startAt: booking.startAt,
      endAt: booking.endAt,
      contracts: ic ? booking.contracts.map((c) => ({...c, snapshotJson: {...c.snapshotJson as object, providerName: 'Đã ẩn'}})) : booking.contracts,
      handover: booking.handover,
      returnRecord: booking.returnRecord,
      completionEvent: booking.completionEvent,
      depositDeductions: booking.depositDeductions.map((d) => ({
        ...d,
        proposedAmount: d.proposedAmount.toString(),
        approvedAmount: d.approvedAmount?.toString() ?? null,
      })),
    };
    return ic ? hideAccount(view, booking.customerId) : view;
  }

  async listOperationalQueue(actor: Actor, scope: 'provider' | 'staff') {
    let isIc = false;
    if (scope === 'staff') {
      const roles = await this.roles.globalRoles(actor.accountId);
      isIc = await this.roles.isInternalControl(actor.accountId);
      if (!isIc && !roles.includes('STAFF') && !roles.includes('ADMIN')) throw new ForbiddenException();
    }
    const where: Prisma.BookingWhereInput = {
      status: {in: ['CONFIRMED', 'IN_PROGRESS', 'RETURN_PENDING_INSPECTION', 'COMPLETED']},
      ...(scope === 'provider'
        ? {
            OR: [
              {businessId: null, provider: {type: 'C2C', c2cHost: {accountId: actor.accountId}}},
              {business: {employees: {some: {accountId: actor.accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}}}},
              {branch: {assignments: {some: {employee: {accountId: actor.accountId, status: 'ACTIVE', revokedAt: null}, position: {in: ['OWNER', 'MANAGER', 'HANDOVER_STAFF', 'BOOKING_STAFF']}, status: 'ACTIVE', revokedAt: null}}}},
            ],
          }
        : {}),
    };
    const rows = await this.db.booking.findMany({
      where,
      orderBy: [{updatedAt: 'desc'}],
      take: 50,
      include: {
        contracts: {orderBy: {version: 'desc'}, take: 1, select: {id: true, contractCode: true, status: true}},
        handover: {select: {id: true, handoverCode: true, status: true}},
        returnRecord: {select: {id: true, returnCode: true, status: true}},
        completionEvent: {select: {completionCode: true, feeSyncStatus: true, payoutSyncStatus: true}},
      },
    });
    return {items: isIc ? rows.map((row) => hideAccount(row, row.customerId)) : rows};
  }
}
