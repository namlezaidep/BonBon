import {BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma, VehicleIncident} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {maskSensitiveId} from '../deposit-deductions/deduction-dispute-state';
import {NotificationService} from '../notifications/notification.service';
import {isUniqueViolation} from '../providers/provider-common';
import {evidenceMetadata} from './evidence.service';
import {IncidentAccess} from './incident-access';
import type {
  AssignDto, CreateIncidentDto, EvidenceRequestDto, IncidentQueryDto, IncidentStatusDto, ResolutionDto, SeverityDto,
  SupplementIncidentDto, TriageDto,
} from './incident.dto';
import {
  canDownloadEvidence, canTransitionIncident, customerReportableBookings, type IncidentRole, type IncidentStatus, maskFreeText,
  nextIncidentStatuses, shouldAutoLock,
} from './incident-state';
import {VehicleSafetyService} from './vehicle-safety.service';

export const caseCode = (prefix: string) => `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;
type View = 'my' | 'provider' | 'staff' | 'finance';
const hidden = 'Đã ẩn';
const money = (value: Prisma.Decimal | null) => value?.toString() ?? null;

@Injectable()
export class IncidentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: IncidentAccess,
    private readonly safety: VehicleSafetyService,
    private readonly notifications: NotificationService,
  ) {}

  // ---- Reporting ----

  private occurrence(body: {occurredAt?: string; occurredPrecision?: string}, now: Date) {
    if (!body.occurredAt) {
      if (body.occurredPrecision && body.occurredPrecision !== 'UNKNOWN') throw new BadRequestException();
      return {occurredAt: null, occurredPrecision: 'UNKNOWN'};
    }
    const occurredAt = new Date(body.occurredAt);
    if (occurredAt.getTime() > now.getTime() + 5 * 60_000 || body.occurredPrecision === 'UNKNOWN') throw new BadRequestException();
    return {occurredAt, occurredPrecision: body.occurredPrecision ?? 'ESTIMATED'};
  }

  async report(actor: Actor, body: CreateIncidentDto, correlationId: string) {
    if (!body.bookingId === !body.vehicleId) throw new BadRequestException(); // exactly one source of scope
    const source = body.bookingId
      ? await this.db.booking.findUnique({where: {id: body.bookingId}, select: {vehicleId: true}})
      : {vehicleId: body.vehicleId!};
    if (!source) throw new NotFoundException();
    try {
      const id = await this.db.$transaction(async (tx) => {
        await lockBookingVehicle(tx, source.vehicleId);
        const existing = await tx.vehicleIncident.findUnique({
          where: {reporterId_requestKey: {reporterId: actor.accountId, requestKey: body.requestKey}},
        });
        if (existing) {
          if (existing.vehicleId !== source.vehicleId || existing.bookingId !== (body.bookingId ?? null) ||
            existing.reportedSeverity !== body.severity || existing.description !== (body.description ?? null)) throw new ConflictException();
          return existing.id;
        }
        const booking = body.bookingId ? await tx.booking.findUniqueOrThrow({
          where: {id: body.bookingId},
          include: {handover: {select: {id: true}}, returnRecord: {select: {id: true}},
            contracts: {where: {status: {in: ['ACTIVE', 'COMPLETED']}}, orderBy: {version: 'desc'}, take: 1, select: {id: true}}},
        }) : null;
        const vehicle = await tx.vehicle.findUniqueOrThrow({where: {id: source.vehicleId}});
        // Scope always comes from the server's booking or vehicle row, never from the request.
        const scope = booking ?? vehicle;
        const role = await this.reporterRole(tx, actor, {
          vehicleId: vehicle.id, providerId: scope.providerId, branchId: scope.branchId, customerId: booking?.customerId ?? null,
        });
        if (role === 'CUSTOMER' && !customerReportableBookings.includes(booking!.status)) throw new ConflictException();
        const {now} = await bookingTime(tx);
        const incident = await tx.vehicleIncident.create({data: {
          id: randomUUID(), incidentCode: caseCode('INC'), requestKey: body.requestKey, reporterId: actor.accountId, reporterRole: role,
          vehicleId: vehicle.id, providerId: scope.providerId, businessId: scope.businessId, branchId: scope.branchId,
          bookingId: booking?.id, customerId: booking?.customerId, contractId: booking?.contracts[0]?.id,
          handoverId: booking?.handover?.id, returnId: booking?.returnRecord?.id,
          category: body.category, reportedSeverity: body.severity, severity: body.severity,
          ...this.occurrence(body, now), location: body.location, description: body.description,
          vehicleDrivable: body.vehicleDrivable, injuryStatus: body.injuryStatus,
          authorityContacted: body.authorityContacted, insurerContacted: body.insurerContacted,
        }});
        await this.access.record(tx, {
          incidentId: incident.id, action: 'REPORTED', actorId: actor.accountId, role, to: 'REPORTED', from: undefined, audience: 'ALL',
          correlationId, detail: {category: incident.category, severity: incident.severity, bookingId: incident.bookingId},
        });
        await this.announce(tx, incident);
        await this.autoLock(tx, incident, actor, role, booking?.status ?? null, correlationId);
        return incident.id;
      });
      return this.detail(actor, id);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  private async reporterRole(tx: Prisma.TransactionClient, actor: Actor, scope: Parameters<IncidentAccess['role']>[2]) {
    if (scope.customerId === actor.accountId) return 'CUSTOMER' as const;
    if (await this.access.providerCan(tx, actor, scope, 'incident:report')) return 'PROVIDER' as const;
    if (await this.access.internalRole(tx, actor) === 'STAFF') return 'STAFF' as const;
    throw new NotFoundException();
  }

  private async announce(tx: Prisma.TransactionClient, incident: VehicleIncident) {
    const urgent = ['HIGH', 'CRITICAL'].includes(incident.severity);
    const [provider, staff] = await Promise.all([
      this.access.providerAccounts(tx, incident), this.access.staffAccounts(tx, ['STAFF']),
    ]);
    // Message bodies carry no description, location or injury detail.
    await this.notifications.notifyGroup(tx, [...provider, ...staff, ...(incident.customerId ? [incident.customerId] : [])], {
      eventType: urgent ? 'INCIDENT_REPORTED_' + incident.severity : 'INCIDENT_REPORTED',
      resourceType: 'vehicle_incident', resourceId: incident.id,
      subject: `${urgent ? '[Ưu tiên cao] ' : ''}Đã ghi nhận sự cố ${incident.incidentCode}`,
      body: 'BonBon đã ghi nhận báo cáo sự cố. Nếu có người gặp nguy hiểm, hãy liên hệ dịch vụ khẩn cấp chính thức trước; ứng dụng không điều phối cứu hộ.',
    });
  }

  private async autoLock(tx: Prisma.TransactionClient, incident: VehicleIncident, actor: Actor, role: IncidentRole,
    bookingStatus: string | null, correlationId: string) {
    if (!shouldAutoLock({role, severity: incident.severity, drivable: incident.vehicleDrivable, bookingStatus})) return;
    await this.safety.flag(tx, incident, {
      actorId: actor.accountId, role, state: 'SAFETY_REVIEW_REQUIRED', automatic: true, correlationId,
      reason: incident.severity === 'CRITICAL' ? 'Sự cố mức CRITICAL' : 'Xe được báo không thể tiếp tục vận hành',
    });
  }

  // ---- Reading ----

  async list(actor: Actor, view: View, query: IncidentQueryDto) {
    const internal = view === 'staff' || view === 'finance' ? await this.access.internalRole(this.db, actor) : null;
    if (view === 'staff' && internal !== 'STAFF' && internal !== 'INTERNAL_CONTROL') throw new ForbiddenException();
    if (view === 'finance' && internal !== 'FINANCE' && internal !== 'INTERNAL_CONTROL') throw new ForbiddenException();
    const scope: Prisma.VehicleIncidentWhereInput = view === 'my' ? {customerId: actor.accountId}
      : view === 'provider' ? await this.access.providerWhere(actor.accountId)
      : view === 'finance' ? this.financialWhere() : {};
    const where: Prisma.VehicleIncidentWhereInput = {AND: [scope, {
      status: query.status, severity: query.severity, vehicleId: query.vehicleId, bookingId: query.bookingId, providerId: query.providerId,
      createdAt: {gte: query.from && new Date(query.from), lte: query.to && new Date(query.to)},
      ...(query.locked ? {safetyFlags: {some: {releasedAt: null}}} : {}),
    }]};
    if (query.before && !await this.db.vehicleIncident.findFirst({where: {AND: [where, {id: query.before}]}, select: {id: true}})) {
      throw new NotFoundException();
    }
    const limit = query.limit ?? 20;
    const rows = await this.db.vehicleIncident.findMany({
      where, orderBy: [{createdAt: 'desc'}, {id: 'desc'}], take: limit + 1,
      ...(query.before ? {cursor: {id: query.before}, skip: 1} : {}),
      select: {id: true, incidentCode: true, category: true, severity: true, status: true, createdAt: true, escalatedAt: true, providerId: true,
        booking: {select: {code: true, vehicleLabel: true}}, vehicle: {select: {details: true}},
        safetyFlags: {where: {releasedAt: null}, select: {id: true}}},
    });
    const items = rows.slice(0, limit).map(({booking, vehicle, safetyFlags, ...row}) => ({
      ...row, bookingCode: booking?.code ?? null, vehicleLabel: booking?.vehicleLabel ?? this.label(vehicle.details), locked: safetyFlags.length > 0,
    }));
    return {viewerRole: internal ?? (view === 'my' ? 'CUSTOMER' : 'PROVIDER'), items, next: rows.length > limit ? items.at(-1)!.id : null};
  }

  private financialWhere(): Prisma.VehicleIncidentWhereInput {
    return {OR: [{costs: {some: {}}}, {claims: {some: {}}}, {deductions: {some: {}}}]};
  }

  private label(details: Prisma.JsonValue) {
    const {brand, model} = (details ?? {}) as Record<string, unknown>;
    return [brand, model].filter(Boolean).join(' ') || 'Xe';
  }

  async detail(actor: Actor, id: string) {
    const {role} = await this.access.find(actor, id);
    const row = await this.db.vehicleIncident.findFirst({
      where: {id, ...(role === 'FINANCE' ? this.financialWhere() : {})},
      include: {
        booking: {select: {code: true, vehicleLabel: true, status: true}}, vehicle: {select: {details: true}},
        evidence: {orderBy: {createdAt: 'desc'}, select: evidenceMetadata}, events: {orderBy: {createdAt: 'desc'}, take: 200},
        assignments: {where: {endedAt: null}}, safetyFlags: {orderBy: {createdAt: 'desc'}},
        claims: {orderBy: {createdAt: 'desc'}}, resolutions: {orderBy: {sequence: 'desc'}},
      },
    });
    if (!row) throw new NotFoundException();
    const ic = role === 'INTERNAL_CONTROL';
    const internal = ic || role === 'STAFF';
    const customer = role === 'CUSTOMER';
    const person = (account: string | null) => (role === 'STAFF' || account === actor.accountId ? account : maskSensitiveId(account));
    const readable = row.evidence.filter((item) => internal || canDownloadEvidence(role, item.kind, item.uploadedBy === actor.accountId));
    const [mine, deliveries] = await Promise.all([
      this.db.notificationDelivery.findMany({
        where: {accountId: actor.accountId, channel: 'IN_APP', resourceType: 'vehicle_incident', resourceId: id},
        orderBy: {createdAt: 'desc'}, take: 20, select: {id: true, eventType: true, subject: true, body: true, createdAt: true},
      }),
      internal ? this.db.notificationDelivery.groupBy({
        by: ['channel', 'status'], where: {resourceType: 'vehicle_incident', resourceId: id}, _count: {_all: true},
      }) : [],
    ]);
    return {
      viewerRole: role, id: row.id, incidentCode: row.incidentCode, version: row.version, status: row.status, category: row.category,
      severity: row.severity, reportedSeverity: row.reportedSeverity, reporterRole: row.reporterRole, reporterId: person(row.reporterId),
      vehicleId: row.vehicleId, vehicleLabel: row.booking?.vehicleLabel ?? this.label(row.vehicle.details),
      providerId: row.providerId, branchId: row.branchId, bookingId: row.bookingId, bookingCode: row.booking?.code ?? null,
      contractId: row.contractId, handoverId: row.handoverId, returnId: row.returnId,
      occurredAt: row.occurredAt, occurredPrecision: row.occurredPrecision,
      location: ic || role === 'FINANCE' ? hidden : row.location, description: ic || role === 'FINANCE' ? hidden : row.description,
      vehicleDrivable: row.vehicleDrivable, injuryStatus: ic || role === 'FINANCE' ? hidden : row.injuryStatus,
      authorityContacted: row.authorityContacted, insurerContacted: row.insurerContacted,
      responsibilityStatus: row.responsibilityStatus, acknowledgedAt: row.acknowledgedAt, escalatedAt: row.escalatedAt, createdAt: row.createdAt,
      nextStatuses: role === 'STAFF' ? nextIncidentStatuses(row.status) : [],
      vehicleLocked: row.safetyFlags.some((flag) => !flag.releasedAt),
      safetyFlags: customer || role === 'FINANCE' ? [] : row.safetyFlags.map((flag) => ({
        id: flag.id, operationalState: flag.operationalState, reason: ic ? maskFreeText(flag.reason) : flag.reason, automatic: flag.automatic,
        createdAt: flag.createdAt, releasedAt: flag.releasedAt, releaseReason: ic ? maskFreeText(flag.releaseReason) : flag.releaseReason,
      })),
      affectedBookings: role === 'STAFF' || role === 'PROVIDER' ? await this.safety.affectedBookings(this.db, row) : [],
      assignments: customer ? [] : row.assignments.map((item) => ({id: item.id, scope: item.scope, assigneeId: person(item.assigneeId), createdAt: item.createdAt})),
      evidence: readable.map((item) => ({
        ...item, label: ic ? maskFreeText(item.label) : item.label, uploadedBy: person(item.uploadedBy),
        downloadable: canDownloadEvidence(role, item.kind, item.uploadedBy === actor.accountId),
      })),
      claims: row.claims.map((claim) => customer ? {id: claim.id, claimCode: claim.claimCode, status: claim.status} : {
        id: claim.id, claimCode: claim.claimCode, status: claim.status, currency: claim.currency, version: claim.version,
        claimedAmount: money(claim.claimedAmount), confirmedAmount: money(claim.confirmedAmount), receivedAmount: money(claim.receivedAmount),
        insurerReference: ic ? maskSensitiveId(claim.insurerReference) : claim.insurerReference, submittedAt: claim.submittedAt,
      }),
      resolutions: row.resolutions.map((item) => ({
        id: item.id, sequence: item.sequence, summary: ic ? maskFreeText(item.summary) : item.summary, decisionSource: item.decisionSource,
        decidedBy: ic ? hidden : item.decidedBy, decidedAt: item.decidedAt, basis: ic ? maskFreeText(item.basis) : item.basis,
        responsibilityStatus: item.responsibilityStatus, compensationAmount: money(item.compensationAmount),
      })),
      events: row.events.filter((event) => internal || event.audience === 'ALL' || (event.audience === 'PROVIDER' && role === 'PROVIDER'))
        .map((event) => ({
          id: event.id, action: event.action, fromStatus: event.fromStatus, toStatus: event.toStatus, actorRole: event.actorRole, createdAt: event.createdAt,
          // Handling notes stay internal; a request for evidence is addressed to the parties.
          reason: internal ? (ic ? maskFreeText(event.reason) : event.reason)
            : event.action === 'EVIDENCE_REQUESTED' || event.audience === 'PROVIDER' ? event.reason : null,
          ...(internal ? {actorId: person(event.actorId), detail: event.detail} : {}),
        })),
      notifications: mine,
      notificationDelivery: deliveries.map((group) => ({channel: group.channel, status: group.status, count: group._count._all})),
    };
  }

  // ---- Parties add facts ----

  async supplement(actor: Actor, id: string, body: SupplementIncidentDto, correlationId: string) {
    await this.db.$transaction(async (tx) => {
      const {incident, role} = await this.access.lock(tx, actor, id);
      if (!['CUSTOMER', 'PROVIDER', 'STAFF'].includes(role)) throw new ForbiddenException();
      this.checkVersion(incident, body.version);
      if (['RESOLVED', 'CLOSED', 'CANCELLED'].includes(incident.status)) throw new ConflictException();
      const {now} = await bookingTime(tx);
      const data: Partial<VehicleIncident> = {
        ...(body.occurredAt ? this.occurrence(body, now) : {}),
        ...(body.location ? {location: body.location} : {}),
        ...(body.vehicleDrivable ? {vehicleDrivable: body.vehicleDrivable} : {}),
        ...(body.injuryStatus ? {injuryStatus: body.injuryStatus} : {}),
        ...(body.authorityContacted ? {authorityContacted: body.authorityContacted} : {}),
        ...(body.insurerContacted ? {insurerContacted: body.insurerContacted} : {}),
      };
      if (!body.note && !Object.keys(data).length) throw new BadRequestException();
      const updated = await tx.vehicleIncident.update({where: {id}, data: {...data, version: {increment: 1}}});
      const before = Object.fromEntries(Object.keys(data).map((key) => {
        const value = incident[key as keyof VehicleIncident];
        return [key, value instanceof Date ? value.toISOString() : value];
      }));
      // The original report is never rewritten: the note is a new event and replaced facts keep their old value.
      await this.access.record(tx, {
        incidentId: id, action: 'INFORMATION_ADDED', actorId: actor.accountId, role, reason: body.note, correlationId, audience: 'ALL',
        detail: {changed: Object.keys(data), before} as Prisma.InputJsonObject,
      });
      const booking = incident.bookingId ? await tx.booking.findUnique({where: {id: incident.bookingId}, select: {status: true}}) : null;
      if (body.vehicleDrivable === 'NO') await this.autoLock(tx, updated, actor, role, booking?.status ?? null, correlationId);
    });
    return this.detail(actor, id);
  }

  // ---- BonBon handling ----

  private checkVersion(row: {version: number}, version: number) {
    if (row.version !== version) throw new ConflictException();
  }

  private async move(tx: Prisma.TransactionClient, actor: Actor, incident: VehicleIncident, to: IncidentStatus, input: {
    reason: string; action?: string; correlationId: string; data?: Prisma.VehicleIncidentUncheckedUpdateInput; detail?: Prisma.InputJsonObject;
  }) {
    if (!canTransitionIncident(incident.status, to)) throw new ConflictException();
    const updated = await tx.vehicleIncident.update({where: {id: incident.id}, data: {...input.data, status: to, version: {increment: 1}}});
    await this.access.record(tx, {
      incidentId: incident.id, action: input.action ?? 'STATUS_CHANGED', actorId: actor.accountId, role: 'STAFF', from: incident.status, to,
      reason: input.reason, audience: 'ALL', correlationId: input.correlationId, detail: input.detail,
    });
    return updated;
  }

  private async tellParties(tx: Prisma.TransactionClient, incident: VehicleIncident, eventType: string, subject: string, body: string) {
    await this.notifications.notifyGroup(tx, [
      ...await this.access.providerAccounts(tx, incident), ...(incident.customerId ? [incident.customerId] : []),
    ], {eventType, resourceType: 'vehicle_incident', resourceId: incident.id, subject: `${subject} — ${incident.incidentCode}`, body});
  }

  async changeStatus(actor: Actor, id: string, body: IncidentStatusDto, correlationId: string) {
    const to = body.status as IncidentStatus;
    if (to === 'TRIAGED') throw new BadRequestException(); // classification goes through triage()
    await this.db.$transaction(async (tx) => {
      const incident = await this.access.lockAsStaff(tx, actor, id);
      this.checkVersion(incident, body.version);
      const openClaim = () => tx.insuranceClaim.findFirst({
        where: {incidentId: id, status: {notIn: ['CLOSED', 'CANCELLED']}}, select: {id: true},
      });
      if (to === 'RESOLVED') {
        const [resolution, reopened] = await Promise.all([
          tx.incidentResolution.findFirst({where: {incidentId: id}, orderBy: {sequence: 'desc'}}),
          tx.incidentEvent.findFirst({where: {incidentId: id, toStatus: 'REOPENED'}, orderBy: {createdAt: 'desc'}}),
        ]);
        if (!resolution || (reopened && resolution.createdAt <= reopened.createdAt)) throw new ConflictException();
      }
      if ((to === 'CLOSED' || to === 'CANCELLED') && await openClaim()) throw new ConflictException();
      const {now} = await bookingTime(tx);
      const updated = await this.move(tx, actor, incident, to, {
        reason: body.reason, correlationId, data: to === 'ACKNOWLEDGED' ? {acknowledgedAt: now} : {},
      });
      await this.tellParties(tx, updated, to === 'ACKNOWLEDGED' ? 'INCIDENT_ACKNOWLEDGED' : 'INCIDENT_STATUS_CHANGED',
        to === 'ACKNOWLEDGED' ? 'BonBon đã tiếp nhận sự cố' : 'Hồ sơ sự cố có cập nhật',
        'Mở hồ sơ sự cố trên BonBon để xem trạng thái mới nhất.');
    });
    return this.detail(actor, id);
  }

  async triage(actor: Actor, id: string, body: TriageDto, correlationId: string) {
    await this.db.$transaction(async (tx) => {
      const incident = await this.access.lockAsStaff(tx, actor, id);
      this.checkVersion(incident, body.version);
      const updated = await this.move(tx, actor, incident, 'TRIAGED', {
        action: 'TRIAGED', reason: body.reason, correlationId, data: {category: body.category, severity: body.severity},
        detail: {category: {from: incident.category, to: body.category}, severity: {from: incident.severity, to: body.severity}},
      });
      await this.afterSeverity(tx, actor, incident, updated, correlationId);
      await this.tellParties(tx, updated, 'INCIDENT_STATUS_CHANGED', 'Sự cố đã được phân loại', 'Mở hồ sơ sự cố trên BonBon để xem trạng thái mới nhất.');
    });
    return this.detail(actor, id);
  }

  async changeSeverity(actor: Actor, id: string, body: SeverityDto, correlationId: string) {
    await this.db.$transaction(async (tx) => {
      const incident = await this.access.lockAsStaff(tx, actor, id);
      this.checkVersion(incident, body.version);
      if (incident.severity === body.severity || ['CLOSED', 'CANCELLED'].includes(incident.status)) throw new ConflictException();
      const updated = await tx.vehicleIncident.update({where: {id}, data: {severity: body.severity, version: {increment: 1}}});
      await this.access.record(tx, {
        incidentId: id, action: 'SEVERITY_CHANGED', actorId: actor.accountId, role: 'STAFF', reason: body.reason, correlationId,
        detail: {severity: {from: incident.severity, to: body.severity}},
      });
      await this.afterSeverity(tx, actor, incident, updated, correlationId);
    });
    return this.detail(actor, id);
  }

  /** Raising to CRITICAL alerts the group and locks the car. Lowering severity never releases a lock. */
  private async afterSeverity(tx: Prisma.TransactionClient, actor: Actor, before: VehicleIncident, after: VehicleIncident, correlationId: string) {
    if (after.severity !== 'CRITICAL' || before.severity === 'CRITICAL') return;
    await this.notifications.notifyGroup(tx, await this.access.staffAccounts(tx, ['STAFF']), {
      eventType: 'INCIDENT_RAISED_CRITICAL', resourceType: 'vehicle_incident', resourceId: after.id,
      subject: `[Ưu tiên cao] Sự cố ${after.incidentCode} được nâng lên CRITICAL`, body: 'Cần người phụ trách xem xét ngay.',
    });
    await this.autoLock(tx, after, actor, 'STAFF', null, correlationId);
  }

  async assign(actor: Actor, id: string, body: AssignDto, correlationId: string) {
    const assigneeId = body.assigneeId ?? actor.accountId;
    await this.db.$transaction(async (tx) => {
      const {incident, role} = await this.access.lock(tx, actor, id);
      if (['CLOSED', 'CANCELLED'].includes(incident.status)) throw new ConflictException();
      const assignee = {...actor, accountId: assigneeId};
      if (body.scope === 'BONBON') {
        if (role !== 'STAFF') throw new ForbiddenException();
        await this.access.independent(tx, actor, incident.vehicleId);
        if (await this.access.role(tx, assignee, incident) !== 'STAFF') throw new BadRequestException();
        await this.access.independent(tx, assignee, incident.vehicleId);
      } else {
        if (role !== 'PROVIDER' || !await this.access.providerCan(tx, actor, incident, 'incident:manage')) throw new ForbiddenException();
        if (!await this.access.providerCan(tx, assignee, incident, 'incident:report')) throw new BadRequestException();
      }
      const current = await tx.incidentAssignment.findFirst({where: {incidentId: id, scope: body.scope, endedAt: null}});
      if (current?.assigneeId === assigneeId) throw new ConflictException();
      const {now} = await bookingTime(tx);
      if (current) await tx.incidentAssignment.update({where: {id: current.id}, data: {endedAt: now}});
      await tx.incidentAssignment.create({data: {
        id: randomUUID(), incidentId: id, scope: body.scope, assigneeId, assignedBy: actor.accountId, reason: body.reason,
      }});
      await this.access.record(tx, {
        incidentId: id, action: 'ASSIGNED', actorId: actor.accountId, role, reason: body.reason, correlationId,
        audience: body.scope === 'PROVIDER' ? 'PROVIDER' : 'INTERNAL', detail: {scope: body.scope, assigneeId, previousId: current?.assigneeId ?? null},
      });
      if (assigneeId !== actor.accountId) {
        await this.notifications.notifyGroup(tx, [assigneeId], {
          eventType: 'INCIDENT_ASSIGNED', resourceType: 'vehicle_incident', resourceId: id,
          subject: `Bạn được phân công sự cố ${incident.incidentCode}`, body: 'Mở hồ sơ sự cố trên BonBon để xử lý.',
        });
      }
    });
    return this.detail(actor, id);
  }

  /** People the caller may assign, shown by masked contact only. */
  async assignable(actor: Actor, id: string) {
    const {incident, role} = await this.access.find(actor, id);
    const scope = role === 'STAFF' ? 'BONBON'
      : role === 'PROVIDER' && await this.access.providerCan(this.db, actor, incident, 'incident:manage') ? 'PROVIDER' : null;
    if (!scope) throw new ForbiddenException();
    const ids = await this.db.$transaction((tx) => scope === 'BONBON' ? this.access.staffAccounts(tx, ['STAFF']) : this.access.providerAccounts(tx, incident));
    const contacts = await this.db.verifiedContact.findMany({
      where: {accountId: {in: ids}, verifiedAt: {not: null}}, distinct: ['accountId'], orderBy: [{accountId: 'asc'}, {kind: 'asc'}], take: 100,
      select: {accountId: true, kind: true, normalized: true},
    });
    return {scope, items: contacts.map((row) => ({
      id: row.accountId, self: row.accountId === actor.accountId,
      label: row.kind === 'EMAIL' ? row.normalized.slice(0, 2) + '***@' + row.normalized.split('@')[1] : '***' + row.normalized.slice(-3),
    }))};
  }

  async requestEvidence(actor: Actor, id: string, body: EvidenceRequestDto, correlationId: string) {
    await this.db.$transaction(async (tx) => {
      const incident = await this.access.lockAsStaff(tx, actor, id);
      this.checkVersion(incident, body.version);
      if (body.party === 'CUSTOMER' && !incident.customerId) throw new BadRequestException();
      const to = body.party === 'CUSTOMER' ? 'WAITING_FOR_CUSTOMER' : 'WAITING_FOR_PROVIDER';
      const input = {action: 'EVIDENCE_REQUESTED', reason: body.message, correlationId, detail: {party: body.party}};
      if (incident.status === to) {
        // A second request to the same party is still a new event.
        await tx.vehicleIncident.update({where: {id}, data: {version: {increment: 1}}});
        await this.access.record(tx, {incidentId: id, actorId: actor.accountId, role: 'STAFF', audience: 'ALL', from: to, to, ...input});
      } else {
        await this.move(tx, actor, incident, to, input);
      }
      await this.notifications.notifyGroup(tx, body.party === 'CUSTOMER' ? [incident.customerId!] : await this.access.providerAccounts(tx, incident), {
        eventType: 'INCIDENT_EVIDENCE_REQUESTED', resourceType: 'vehicle_incident', resourceId: id,
        subject: `Cần bổ sung bằng chứng — ${incident.incidentCode}`, body: 'BonBon cần thêm thông tin cho hồ sơ sự cố. Mở hồ sơ để xem nội dung yêu cầu.',
      });
    });
    return this.detail(actor, id);
  }

  /** Records a decision someone made, with its source and evidence. The system never derives fault or an amount. */
  async resolve(actor: Actor, id: string, body: ResolutionDto, correlationId: string) {
    if (body.decisionSource === 'BONBON_CASE_CLOSURE' &&
      (body.responsibilityStatus === 'DETERMINED_BY_AUTHORIZED_PARTY' || body.compensationAmount)) throw new BadRequestException();
    await this.db.$transaction(async (tx) => {
      const incident = await this.access.lockAsStaff(tx, actor, id);
      this.checkVersion(incident, body.version);
      if (incident.status !== 'RESOLUTION_PENDING') throw new ConflictException();
      const {now} = await bookingTime(tx);
      const decidedAt = new Date(body.decidedAt);
      if (decidedAt.getTime() > now.getTime() + 5 * 60_000) throw new BadRequestException();
      if (!await tx.caseEvidence.findFirst({where: {id: body.evidenceId, incidentId: id}, select: {id: true}})) throw new BadRequestException();
      const sequence = await tx.incidentResolution.count({where: {incidentId: id}}) + 1;
      const resolution = await tx.incidentResolution.create({data: {
        id: randomUUID(), incidentId: id, sequence, summary: body.summary, decisionSource: body.decisionSource, decidedBy: body.decidedBy,
        decidedAt, basis: body.basis, evidenceId: body.evidenceId, responsibilityStatus: body.responsibilityStatus,
        compensationAmount: body.compensationAmount, recordedBy: actor.accountId,
      }});
      await tx.vehicleIncident.update({where: {id}, data: {responsibilityStatus: body.responsibilityStatus, version: {increment: 1}}});
      await this.access.record(tx, {
        incidentId: id, action: 'RESOLUTION_RECORDED', actorId: actor.accountId, role: 'STAFF', reason: body.summary, audience: 'ALL', correlationId,
        detail: {resolutionId: resolution.id, sequence, decisionSource: body.decisionSource, evidenceId: body.evidenceId,
          responsibilityStatus: body.responsibilityStatus},
      });
    });
    return this.detail(actor, id);
  }
}
