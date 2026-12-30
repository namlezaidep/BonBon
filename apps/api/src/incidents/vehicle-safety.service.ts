import {BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma, VehicleIncident} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {NotificationService} from '../notifications/notification.service';
import {IncidentAccess} from './incident-access';
import type {ReleaseFlagDto, SafetyFlagDto} from './incident.dto';
import type {IncidentRole} from './incident-state';

@Injectable()
export class VehicleSafetyService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: IncidentAccess,
    private readonly notifications: NotificationService,
  ) {}

  /** Caller holds the vehicle and incident locks. An existing active flag for this incident is kept as is. */
  async flag(tx: Prisma.TransactionClient, incident: VehicleIncident, input: {
    actorId: string; role: IncidentRole; state: string; reason: string; automatic: boolean; correlationId: string;
  }) {
    const active = await tx.vehicleSafetyFlag.findFirst({where: {incidentId: incident.id, releasedAt: null}});
    if (active) return active;
    const created = await tx.vehicleSafetyFlag.create({data: {
      id: randomUUID(), vehicleId: incident.vehicleId, incidentId: incident.id, operationalState: input.state,
      reason: input.reason, automatic: input.automatic, createdBy: input.actorId,
    }});
    const affected = await this.affectedBookings(tx, incident);
    await this.access.record(tx, {
      incidentId: incident.id, action: 'VEHICLE_LOCKED', actorId: input.actorId, role: input.role, audience: 'PROVIDER',
      reason: input.reason, correlationId: input.correlationId,
      detail: {flagId: created.id, operationalState: input.state, automatic: input.automatic, affectedBookings: affected.length},
    });
    await this.notify(tx, incident, 'VEHICLE_SAFETY_LOCKED', `Xe tạm ngừng khai thác — ${incident.incidentCode}`,
      `Xe bị khóa nhận đơn mới do sự cố ${incident.incidentCode}. ${affected.length
        ? `Có ${affected.length} đơn thuê khác cần người phụ trách xem xét; hệ thống không tự hủy đơn.`
        : 'Hiện không có đơn thuê khác bị ảnh hưởng.'}`);
    return created;
  }

  private async notify(tx: Prisma.TransactionClient, incident: VehicleIncident, eventType: string, subject: string, body: string) {
    const [provider, staff] = await Promise.all([
      this.access.providerAccounts(tx, incident), this.access.staffAccounts(tx, ['STAFF']),
    ]);
    await this.notifications.notifyGroup(tx, [...provider, ...staff], {
      eventType, resourceType: 'vehicle_incident', resourceId: incident.id, subject, body,
    });
  }

  /** Other open bookings of the car. Listed for a human decision; nothing is cancelled or refunded here. */
  affectedBookings(tx: Prisma.TransactionClient, incident: {vehicleId: string; bookingId: string | null}) {
    return tx.booking.findMany({
      where: {vehicleId: incident.vehicleId, status: {in: ['REQUESTED', 'APPROVED_AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS']},
        ...(incident.bookingId ? {id: {not: incident.bookingId}} : {})},
      select: {id: true, code: true, status: true, startAt: true, endAt: true}, orderBy: {startAt: 'asc'}, take: 100,
    });
  }

  private async requireOperator(tx: Prisma.TransactionClient, actor: Actor, incident: VehicleIncident, role: IncidentRole) {
    if (role === 'STAFF') return this.access.independent(tx, actor, incident.vehicleId);
    if (role !== 'PROVIDER' || !await this.access.providerCan(tx, actor, incident, 'vehicle:track_status')) throw new ForbiddenException();
  }

  create(actor: Actor, incidentId: string, body: SafetyFlagDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const {incident, role} = await this.access.lock(tx, actor, incidentId);
      await this.requireOperator(tx, actor, incident, role);
      if (['CLOSED', 'CANCELLED'].includes(incident.status)) throw new ConflictException();
      if (await tx.vehicleSafetyFlag.findFirst({where: {incidentId, releasedAt: null}, select: {id: true}})) throw new ConflictException();
      return this.flag(tx, incident, {
        actorId: actor.accountId, role, state: body.operationalState, reason: body.reason, automatic: false, correlationId,
      });
    });
  }

  private async lockFlag(tx: Prisma.TransactionClient, actor: Actor, flagId: string) {
    const seed = await tx.vehicleSafetyFlag.findUnique({where: {id: flagId}, select: {incidentId: true}});
    if (!seed) throw new NotFoundException();
    const context = await this.access.lock(tx, actor, seed.incidentId);
    const flag = await tx.vehicleSafetyFlag.findUniqueOrThrow({where: {id: flagId}});
    if (flag.releasedAt) throw new ConflictException();
    return {...context, flag};
  }

  updateState(actor: Actor, flagId: string, body: SafetyFlagDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const {incident, role, flag} = await this.lockFlag(tx, actor, flagId);
      await this.requireOperator(tx, actor, incident, role);
      if (flag.operationalState === body.operationalState) throw new ConflictException();
      const updated = await tx.vehicleSafetyFlag.update({where: {id: flagId}, data: {operationalState: body.operationalState}});
      await this.access.record(tx, {
        incidentId: incident.id, action: 'VEHICLE_STATE_CHANGED', actorId: actor.accountId, role, audience: 'PROVIDER',
        reason: body.reason, correlationId, detail: {flagId, from: flag.operationalState, to: body.operationalState},
      });
      return updated;
    });
  }

  /** Release needs independent BonBon staff, a reason and evidence from the same incident. The provider cannot unlock its own car. */
  release(actor: Actor, flagId: string, body: ReleaseFlagDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const {incident, role} = await this.lockFlag(tx, actor, flagId);
      if (role !== 'STAFF') throw new ForbiddenException();
      await this.access.independent(tx, actor, incident.vehicleId);
      if (!await tx.caseEvidence.findFirst({where: {id: body.evidenceId, incidentId: incident.id}, select: {id: true}})) {
        throw new BadRequestException();
      }
      const {now} = await bookingTime(tx);
      const released = await tx.vehicleSafetyFlag.update({where: {id: flagId}, data: {
        releasedBy: actor.accountId, releaseReason: body.reason, releaseEvidenceId: body.evidenceId, releasedAt: now,
      }});
      const stillLocked = await tx.vehicleSafetyFlag.count({where: {vehicleId: incident.vehicleId, releasedAt: null}});
      await this.access.record(tx, {
        incidentId: incident.id, action: 'VEHICLE_RELEASED', actorId: actor.accountId, role, audience: 'PROVIDER',
        reason: body.reason, correlationId, detail: {flagId, evidenceId: body.evidenceId, remainingFlags: stillLocked},
      });
      await this.notify(tx, incident, stillLocked ? 'VEHICLE_SAFETY_FLAG_RELEASED' : 'VEHICLE_SAFETY_RELEASED',
        `Cập nhật khóa an toàn — ${incident.incidentCode}`,
        stillLocked ? 'Đã gỡ một khóa an toàn nhưng xe vẫn bị khóa bởi sự cố khác.' : 'Xe được phép nhận đơn thuê mới trở lại.');
      return {...released, vehicleAvailable: stillLocked === 0};
    });
  }

  async vehicleHistory(actor: Actor, vehicleId: string) {
    const vehicle = await this.db.vehicle.findUnique({where: {id: vehicleId}, select: {providerId: true, branchId: true}});
    if (!vehicle) throw new NotFoundException();
    const role = await this.access.role(this.db, actor, {...vehicle, vehicleId});
    if (!role || role === 'FINANCE') throw new NotFoundException();
    const incidents = await this.db.vehicleIncident.findMany({
      // A provider who took over the car does not see cases filed under the previous operator.
      where: {vehicleId, ...(role === 'PROVIDER' ? {providerId: vehicle.providerId, branchId: vehicle.branchId} : {})},
      orderBy: {createdAt: 'desc'}, take: 100,
      select: {id: true, incidentCode: true, category: true, severity: true, status: true, createdAt: true,
        safetyFlags: {select: {id: true, operationalState: true, reason: true, createdAt: true, releasedAt: true}}},
    });
    return {vehicleId, locked: await this.db.vehicleSafetyFlag.count({where: {vehicleId, releasedAt: null}}) > 0, incidents};
  }
}
