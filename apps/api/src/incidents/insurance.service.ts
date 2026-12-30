import {BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {InsuranceClaim, Prisma, VehicleInsurancePolicy} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import type {Actor} from '../auth/access.guard';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {maskSensitiveId} from '../deposit-deductions/deduction-dispute-state';
import {NotificationService} from '../notifications/notification.service';
import {isUniqueViolation} from '../providers/provider-common';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {inspectEvidenceFile} from './evidence-storage';
import {evidenceMetadata, EvidenceService} from './evidence.service';
import {IncidentAccess} from './incident-access';
import type {
  ClaimStatusDto, CreateClaimDto, CreatePolicyDto, EditClaimDto, EditPolicyDto, PolicyEvidenceDto, ReviewPolicyDto,
} from './incident.dto';
import {
  canTransitionClaim, claimAmountsValid, claimNeedsDecisionEvidence, type ClaimStatus, effectivePolicyStatus, type IncidentRole, maskFreeText,
  nextClaimStatuses, policyPeriodContains, vietnamDate,
} from './incident-state';
import {caseCode} from './incidents.service';

const big = (value: {toString(): string} | null | undefined) => (value == null ? null : BigInt(value.toString()));
const notifiedClaimStatuses: Record<string, string> = {
  SUBMITTED: 'Hồ sơ bảo hiểm đã được ghi nhận gửi đi', MORE_INFORMATION_REQUIRED: 'Hồ sơ bảo hiểm cần bổ sung thông tin',
  APPROVED: 'Hồ sơ bảo hiểm đã có kết quả', PARTIALLY_APPROVED: 'Hồ sơ bảo hiểm đã có kết quả', REJECTED: 'Hồ sơ bảo hiểm đã có kết quả',
};

@Injectable()
export class InsuranceService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: IncidentAccess,
    private readonly audit: AuditService,
    private readonly evidence: EvidenceService,
    private readonly notifications: NotificationService,
  ) {}

  // ---- Policies ----

  private policyView(policy: VehicleInsurancePolicy, role: IncidentRole) {
    const masked = role === 'INTERNAL_CONTROL';
    const date = (value: Date) => value.toISOString().slice(0, 10);
    return {
      id: policy.id, vehicleId: policy.vehicleId, insurerName: policy.insurerName, insuranceType: policy.insuranceType, version: policy.version,
      policyNumber: masked ? maskSensitiveId(policy.policyNumber) : policy.policyNumber, insuredParty: masked ? 'Đã ẩn' : policy.insuredParty,
      effectiveDate: date(policy.effectiveDate), expirationDate: date(policy.expirationDate),
      coverageSummary: masked ? maskFreeText(policy.coverageSummary) : policy.coverageSummary,
      status: effectivePolicyStatus(policy.status, policy.expirationDate, vietnamDate(new Date())),
      verifiedAt: policy.verifiedAt, reviewNote: masked ? maskFreeText(policy.reviewNote) : policy.reviewNote, createdAt: policy.createdAt,
      notice: 'LEGAL_REVIEW_REQUIRED: trạng thái VERIFIED chỉ xác nhận tài liệu, không kết luận phạm vi bồi thường.',
    };
  }

  private dates(input: {effectiveDate: string; expirationDate: string}) {
    if (input.expirationDate <= input.effectiveDate) throw new BadRequestException();
    return {effectiveDate: new Date(input.effectiveDate), expirationDate: new Date(input.expirationDate)};
  }

  private recordPolicy(tx: Prisma.TransactionClient, actor: Actor, policy: VehicleInsurancePolicy, action: string, correlationId: string, detail: Prisma.InputJsonObject = {}) {
    return this.audit.record(tx, {actorId: actor.accountId, correlationId, resourceType: 'vehicle_insurance_policy', resourceId: policy.id,
      action: 'INSURANCE_POLICY_' + action, detail: {vehicleId: policy.vehicleId, status: policy.status, version: policy.version, ...detail}});
  }

  async createPolicy(actor: Actor, vehicleId: string, body: CreatePolicyDto, correlationId: string) {
    const dates = this.dates(body);
    try {
      return await this.db.$transaction(async (tx) => {
        await lockBookingVehicle(tx, vehicleId);
        const vehicle = await tx.vehicle.findUniqueOrThrow({where: {id: vehicleId}});
        const scope = {vehicleId, providerId: vehicle.providerId, branchId: vehicle.branchId};
        if (!await this.access.providerCan(tx, actor, scope, 'insurance:manage')) throw new ForbiddenException();
        const policy = await tx.vehicleInsurancePolicy.create({data: {
          id: randomUUID(), ...scope, businessId: vehicle.businessId, insurerName: body.insurerName, policyNumber: body.policyNumber,
          insuranceType: body.insuranceType, insuredParty: body.insuredParty, coverageSummary: body.coverageSummary, ...dates, createdBy: actor.accountId,
        }});
        await this.recordPolicy(tx, actor, policy, 'CREATED', correlationId);
        return this.policyView(policy, 'PROVIDER');
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  private async lockPolicy(tx: Prisma.TransactionClient, actor: Actor, id: string) {
    const seed = await tx.vehicleInsurancePolicy.findUnique({where: {id}, select: {vehicleId: true}});
    if (!seed) throw new NotFoundException();
    await lockBookingVehicle(tx, seed.vehicleId);
    await tx.$queryRaw`SELECT id FROM vehicle_insurance_policy WHERE id=${id}::uuid FOR UPDATE`;
    const policy = await tx.vehicleInsurancePolicy.findUniqueOrThrow({where: {id}});
    const role = await this.access.role(tx, actor, policy);
    if (!role) throw new NotFoundException();
    return {policy, role};
  }

  private async requireManager(tx: Prisma.TransactionClient, actor: Actor, policy: VehicleInsurancePolicy, role: IncidentRole) {
    if (role !== 'PROVIDER' || !await this.access.providerCan(tx, actor, policy, 'insurance:manage')) throw new ForbiddenException();
    if (policy.status === 'REJECTED') throw new ConflictException(); // a rejected record stays as evidence; file a new one
  }

  async editPolicy(actor: Actor, id: string, body: EditPolicyDto, correlationId: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        const {policy, role} = await this.lockPolicy(tx, actor, id);
        await this.requireManager(tx, actor, policy, role);
        if (policy.version !== body.version) throw new ConflictException();
        const {version: _version, effectiveDate, expirationDate, ...text} = body;
        const updated = await tx.vehicleInsurancePolicy.update({where: {id}, data: {
          ...text,
          ...this.dates({
            effectiveDate: effectiveDate ?? policy.effectiveDate.toISOString().slice(0, 10),
            expirationDate: expirationDate ?? policy.expirationDate.toISOString().slice(0, 10),
          }),
          // Any change undoes an earlier verification.
          status: policy.status === 'PENDING' ? 'PENDING' : 'REQUIRES_REVIEW', verifiedBy: null, verifiedAt: null, version: {increment: 1},
        }});
        await this.recordPolicy(tx, actor, updated, 'UPDATED', correlationId, {previousStatus: policy.status});
        return this.policyView(updated, role);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async uploadPolicyDocument(actor: Actor, id: string, body: PolicyEvidenceDto, file: UploadedVehicleFile | undefined, correlationId: string) {
    const seen = await this.db.vehicleInsurancePolicy.findUnique({where: {id}});
    if (!seen || !await this.access.role(this.db, actor, seen)) throw new NotFoundException();
    const inspected = await inspectEvidenceFile(file);
    return this.db.$transaction(async (tx) => {
      const {policy, role} = await this.lockPolicy(tx, actor, id);
      await this.requireManager(tx, actor, policy, role);
      const saved = await this.evidence.uploadPolicyDocument(tx, actor, id, 'PROVIDER', body, inspected, correlationId);
      if (policy.status !== 'PENDING') {
        await tx.vehicleInsurancePolicy.update({where: {id}, data: {
          status: 'REQUIRES_REVIEW', verifiedBy: null, verifiedAt: null, version: {increment: 1},
        }});
      }
      return saved;
    });
  }

  async reviewPolicy(actor: Actor, id: string, body: ReviewPolicyDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const {policy, role} = await this.lockPolicy(tx, actor, id);
      if (role !== 'STAFF') throw new ForbiddenException();
      await this.access.independent(tx, actor, policy.vehicleId);
      if (policy.version !== body.version || policy.status === body.status || policy.status === 'REJECTED') throw new ConflictException();
      const {now} = await bookingTime(tx);
      if (body.status === 'VERIFIED') {
        const documents = await tx.caseEvidence.count({where: {policyId: id}});
        if (!documents || policy.expirationDate.toISOString().slice(0, 10) < vietnamDate(now)) throw new ConflictException();
      }
      const updated = await tx.vehicleInsurancePolicy.update({where: {id}, data: {
        status: body.status, reviewNote: body.note, version: {increment: 1},
        verifiedBy: body.status === 'VERIFIED' ? actor.accountId : null, verifiedAt: body.status === 'VERIFIED' ? now : null,
      }});
      await this.recordPolicy(tx, actor, updated, 'REVIEWED', correlationId, {previousStatus: policy.status, note: body.note});
      await this.notifications.notifyGroup(tx, await this.access.providerAccounts(tx, policy), {
        eventType: 'INSURANCE_POLICY_' + body.status, resourceType: 'vehicle_insurance_policy', resourceId: id,
        subject: 'Kết quả kiểm tra tài liệu bảo hiểm', body: 'BonBon đã cập nhật trạng thái tài liệu bảo hiểm của xe. Mở hồ sơ để xem chi tiết.',
      });
      return this.policyView(updated, role);
    });
  }

  async vehiclePolicies(actor: Actor, vehicleId: string) {
    const vehicle = await this.db.vehicle.findUnique({where: {id: vehicleId}, select: {providerId: true, branchId: true, details: true}});
    const role = vehicle && await this.access.role(this.db, actor, {...vehicle, vehicleId});
    if (!vehicle || !role || role === 'FINANCE') throw new NotFoundException();
    const rows = await this.db.vehicleInsurancePolicy.findMany({
      where: {vehicleId, ...(role === 'PROVIDER' ? {providerId: vehicle.providerId} : {})}, orderBy: {createdAt: 'desc'},
      include: {evidence: {select: evidenceMetadata, orderBy: {createdAt: 'desc'}}},
    });
    return {viewerRole: role, vehicleId, items: rows.map(({evidence, ...policy}) => ({
      ...this.policyView(policy, role),
      evidence: evidence.map(({uploadedBy: _owner, ...item}) => ({...item, downloadable: role !== 'INTERNAL_CONTROL'})),
    }))};
  }

  async policyQueue(actor: Actor, status?: string) {
    const role = await this.access.internalRole(this.db, actor);
    if (role !== 'STAFF' && role !== 'INTERNAL_CONTROL') throw new ForbiddenException();
    const rows = await this.db.vehicleInsurancePolicy.findMany({
      where: {status: status ?? {in: ['PENDING', 'REQUIRES_REVIEW']}}, orderBy: {createdAt: 'desc'}, take: 100,
      include: {vehicle: {select: {details: true}}, evidence: {select: evidenceMetadata}},
    });
    return {viewerRole: role, items: rows.map(({vehicle, evidence, ...policy}) => {
      const {brand, model} = vehicle.details as Record<string, unknown>;
      return {...this.policyView(policy, role), vehicleLabel: [brand, model].filter(Boolean).join(' '),
        evidence: evidence.map(({uploadedBy: _owner, ...item}) => ({...item, downloadable: role === 'STAFF'}))};
    })};
  }

  // ---- Claims: a manual record of what BonBon staff exchanged with the insurer ----

  private claimView(claim: InsuranceClaim & {events?: unknown[]}, role: IncidentRole) {
    const masked = role === 'INTERNAL_CONTROL';
    const {requestKey: _key, policySnapshot, createdBy, ...rest} = claim;
    const snapshot = policySnapshot as Record<string, unknown>;
    return {...rest,
      claimedAmount: rest.claimedAmount?.toString() ?? null, confirmedAmount: rest.confirmedAmount?.toString() ?? null,
      receivedAmount: rest.receivedAmount?.toString() ?? null, notes: masked ? maskFreeText(rest.notes) : rest.notes,
      insurerReference: masked ? maskSensitiveId(rest.insurerReference) : rest.insurerReference,
      createdBy: role === 'STAFF' ? createdBy : maskSensitiveId(createdBy),
      policy: masked ? {...snapshot, policyNumber: maskSensitiveId(String(snapshot.policyNumber)), insuredParty: 'Đã ẩn'} : snapshot,
      nextStatuses: role === 'STAFF' ? nextClaimStatuses(rest.status) : [],
      notice: 'Số tiền yêu cầu không phải khoản đã được bảo hiểm chấp thuận và không được ghi nhận doanh thu hay phải thu.',
    };
  }

  private event(tx: Prisma.TransactionClient, actor: Actor, claimId: string, action: string, correlationId: string,
    input: {from?: string; to?: string; reason?: string; detail?: Prisma.InputJsonObject}) {
    return tx.insuranceClaimEvent.create({data: {
      id: randomUUID(), claimId, action, actorId: actor.accountId, correlationId,
      fromStatus: input.from, toStatus: input.to, reason: input.reason, detail: input.detail ?? {},
    }});
  }

  async createClaim(actor: Actor, incidentId: string, body: CreateClaimDto, correlationId: string) {
    try {
      const claimId = await this.db.$transaction(async (tx) => {
        const incident = await this.access.lockAsStaff(tx, actor, incidentId);
        const existing = await tx.insuranceClaim.findUnique({where: {createdBy_requestKey: {createdBy: actor.accountId, requestKey: body.requestKey}}});
        if (existing) {
          if (existing.incidentId !== incidentId || existing.policyId !== body.policyId) throw new ConflictException();
          return existing.id;
        }
        if (['REPORTED', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED', 'CANCELLED'].includes(incident.status)) throw new ConflictException();
        const policy = await tx.vehicleInsurancePolicy.findFirst({
          where: {id: body.policyId, vehicleId: incident.vehicleId, providerId: incident.providerId},
        });
        if (!policy) throw new BadRequestException();
        // A policy that has expired since the event can still be the right one, provided it was verified.
        if (!['VERIFIED', 'EXPIRED'].includes(policy.status) || !policy.verifiedAt) throw new ConflictException();
        const claim = await tx.insuranceClaim.create({data: {
          id: randomUUID(), claimCode: caseCode('CLM'), requestKey: body.requestKey, incidentId, policyId: policy.id,
          claimedAmount: body.claimedAmount, notes: body.notes, createdBy: actor.accountId,
          policySnapshot: {
            insurerName: policy.insurerName, policyNumber: policy.policyNumber, insuranceType: policy.insuranceType, insuredParty: policy.insuredParty,
            effectiveDate: policy.effectiveDate.toISOString().slice(0, 10), expirationDate: policy.expirationDate.toISOString().slice(0, 10),
            policyVersion: policy.version,
            // Date arithmetic for the handler. Not a statement about cover.
            incidentWithinPolicyDates: policyPeriodContains(policy, incident.occurredAt && vietnamDate(incident.occurredAt)),
          },
        }});
        await this.event(tx, actor, claim.id, 'CREATED', correlationId, {to: 'DRAFT', detail: {claimedAmount: body.claimedAmount ?? null}});
        await this.access.record(tx, {
          incidentId, action: 'CLAIM_CREATED', actorId: actor.accountId, role: 'STAFF', audience: 'PROVIDER', correlationId,
          detail: {claimId: claim.id, claimCode: claim.claimCode, policyId: policy.id},
        });
        return claim.id;
      });
      return this.claim(actor, claimId);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async claim(actor: Actor, id: string) {
    const claim = await this.db.insuranceClaim.findUnique({where: {id}, include: {events: {orderBy: {createdAt: 'desc'}}}});
    if (!claim) throw new NotFoundException();
    const {role} = await this.access.find(actor, claim.incidentId);
    if (role === 'CUSTOMER') return {id: claim.id, claimCode: claim.claimCode, status: claim.status, viewerRole: role};
    const {events, ...rest} = claim;
    return {...this.claimView(rest, role), viewerRole: role, events: events.map((event) => ({
      id: event.id, action: event.action, fromStatus: event.fromStatus, toStatus: event.toStatus, createdAt: event.createdAt,
      reason: role === 'INTERNAL_CONTROL' ? maskFreeText(event.reason) : event.reason,
    }))};
  }

  async claims(actor: Actor, status?: string) {
    const role = await this.access.internalRole(this.db, actor);
    if (!role) throw new ForbiddenException();
    const rows = await this.db.insuranceClaim.findMany({where: {status}, orderBy: {createdAt: 'desc'}, take: 100});
    return {viewerRole: role, items: rows.map((row) => this.claimView(row, role))};
  }

  private async lockClaim(tx: Prisma.TransactionClient, actor: Actor, id: string, version: number) {
    const seed = await tx.insuranceClaim.findUnique({where: {id}, select: {incidentId: true}});
    if (!seed) throw new NotFoundException();
    const incident = await this.access.lockAsStaff(tx, actor, seed.incidentId);
    const claim = await tx.insuranceClaim.findUniqueOrThrow({where: {id}});
    if (claim.version !== version) throw new ConflictException();
    return {incident, claim};
  }

  async editClaim(actor: Actor, id: string, body: EditClaimDto, correlationId: string) {
    await this.db.$transaction(async (tx) => {
      const {claim} = await this.lockClaim(tx, actor, id, body.version);
      if (!['DRAFT', 'MORE_INFORMATION_REQUIRED'].includes(claim.status)) throw new ConflictException();
      if (!body.claimedAmount && !body.notes) throw new BadRequestException();
      await tx.insuranceClaim.update({where: {id}, data: {claimedAmount: body.claimedAmount, notes: body.notes, version: {increment: 1}}});
      await this.event(tx, actor, id, 'UPDATED', correlationId, {detail: {
        claimedAmount: {from: claim.claimedAmount?.toString() ?? null, to: body.claimedAmount ?? claim.claimedAmount?.toString() ?? null}, notesChanged: Boolean(body.notes),
      }});
    });
    return this.claim(actor, id);
  }

  async changeClaim(actor: Actor, id: string, body: ClaimStatusDto, correlationId: string) {
    const to = body.status as ClaimStatus;
    await this.db.$transaction(async (tx) => {
      const {incident, claim} = await this.lockClaim(tx, actor, id, body.version);
      if (!canTransitionClaim(claim.status, to)) throw new ConflictException();
      const deciding = to === 'APPROVED' || to === 'PARTIALLY_APPROVED';
      if ((body.confirmedAmount && !deciding) || (body.receivedAmount && to !== 'PAID')) throw new BadRequestException();
      const confirmed = deciding ? big(body.confirmedAmount) : ['PAID', 'CLOSED'].includes(to) ? big(claim.confirmedAmount) : null;
      const received = to === 'PAID' ? big(body.receivedAmount) : big(claim.receivedAmount);
      if (!claimAmountsValid(to, {claimed: big(claim.claimedAmount), confirmed, received})) throw new BadRequestException();
      if (to === 'READY_TO_SUBMIT' && !await tx.caseEvidence.count({where: {incidentId: incident.id}})) throw new ConflictException();
      if (claimNeedsDecisionEvidence(to)) {
        if (!body.evidenceId || !await tx.caseEvidence.findFirst({
          where: {id: body.evidenceId, incidentId: incident.id, kind: 'INSURANCE_DOCUMENT'}, select: {id: true},
        })) throw new BadRequestException();
      }
      const {now} = await bookingTime(tx);
      const updated = await tx.insuranceClaim.update({where: {id}, data: {
        status: to, version: {increment: 1}, insurerReference: body.insurerReference,
        confirmedAmount: confirmed?.toString() ?? null, receivedAmount: received?.toString() ?? null,
        ...(to === 'SUBMITTED' ? {submittedAt: now} : {}),
        ...(deciding || to === 'REJECTED' ? {decidedAt: now} : {}),
      }});
      const detail = {
        claimId: id, claimCode: claim.claimCode, evidenceId: body.evidenceId ?? null,
        confirmedAmount: updated.confirmedAmount?.toString() ?? null, receivedAmount: updated.receivedAmount?.toString() ?? null,
      };
      await this.event(tx, actor, id, 'STATUS_CHANGED', correlationId, {from: claim.status, to, reason: body.reason, detail});
      await this.access.record(tx, {
        incidentId: incident.id, action: 'CLAIM_STATUS_CHANGED', actorId: actor.accountId, role: 'STAFF', audience: 'PROVIDER',
        reason: body.reason, correlationId, detail: {...detail, claimFrom: claim.status, claimTo: to},
      });
      if (notifiedClaimStatuses[to]) {
        await this.notifications.notifyGroup(tx, [
          ...await this.access.providerAccounts(tx, incident), ...(incident.customerId ? [incident.customerId] : []),
        ], {
          eventType: 'INSURANCE_CLAIM_' + to, resourceType: 'vehicle_incident', resourceId: incident.id,
          subject: `${notifiedClaimStatuses[to]} — ${claim.claimCode}`, body: 'Mở hồ sơ sự cố trên BonBon để xem trạng thái hồ sơ bảo hiểm.',
        });
      }
    });
    return this.claim(actor, id);
  }
}
