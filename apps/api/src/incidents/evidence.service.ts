import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import type {Actor} from '../auth/access.guard';
import {PrismaService} from '../database/prisma.module';
import {NotificationService} from '../notifications/notification.service';
import {isUniqueViolation} from '../providers/provider-common';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {EVIDENCE_STORAGE, type EvidenceStorage, inspectEvidenceFile} from './evidence-storage';
import {IncidentAccess} from './incident-access';
import type {CaseEvidenceDto, PolicyEvidenceDto} from './incident.dto';
import {canDownloadEvidence, canUploadEvidence} from './incident-state';

type InspectedFile = Awaited<ReturnType<typeof inspectEvidenceFile>>;
export const evidenceMetadata = {
  id: true, kind: true, label: true, mimeType: true, sizeBytes: true, sha256: true, claimId: true, supersedesId: true,
  uploadedBy: true, uploaderRole: true, createdAt: true,
} as const;

@Injectable()
export class EvidenceService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: IncidentAccess,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    @Inject(EVIDENCE_STORAGE) private readonly storage: EvidenceStorage,
  ) {}

  private async store(tx: Prisma.TransactionClient, file: InspectedFile, data: {
    incidentId?: string; policyId?: string; claimId?: string; supersedesId?: string;
    kind: string; label: string; uploadedBy: string; uploaderRole: string;
  }) {
    const {content, ...metadata} = file;
    return tx.caseEvidence.create({
      data: {id: randomUUID(), ...data, ...metadata, storageBackend: this.storage.backend, storageKey: await this.storage.put(tx, content)},
      select: evidenceMetadata,
    });
  }

  async upload(actor: Actor, incidentId: string, body: CaseEvidenceDto, file: UploadedVehicleFile | undefined, correlationId: string) {
    // Authorise before spending work on the file; the locked check below is the one that decides.
    const seen = await this.access.find(actor, incidentId);
    if (!canUploadEvidence(seen.role, seen.incident.status)) this.refuseUpload(seen.role);
    const inspected = await inspectEvidenceFile(file);
    try {
      return await this.db.$transaction(async (tx) => {
        const {incident, role} = await this.access.lock(tx, actor, incidentId);
        if (!canUploadEvidence(role, incident.status)) this.refuseUpload(role);
        if (body.claimId) {
          if (role !== 'STAFF') throw new ForbiddenException();
          if (!await tx.insuranceClaim.findFirst({where: {id: body.claimId, incidentId}, select: {id: true}})) throw new BadRequestException();
        }
        // A replacement is a new row that points at the old one. The old file stays readable.
        if (body.supersedesId && !await tx.caseEvidence.findFirst({
          where: {id: body.supersedesId, incidentId, uploadedBy: actor.accountId, kind: body.kind}, select: {id: true},
        })) throw new BadRequestException();
        const saved = await this.store(tx, inspected, {
          incidentId, claimId: body.claimId, supersedesId: body.supersedesId, kind: body.kind, label: body.label,
          uploadedBy: actor.accountId, uploaderRole: role,
        });
        await this.access.record(tx, {
          incidentId, action: 'EVIDENCE_ADDED', actorId: actor.accountId, role, correlationId,
          audience: canDownloadEvidence('CUSTOMER', body.kind, false) || role === 'CUSTOMER' ? 'ALL' : 'INTERNAL',
          detail: {evidenceId: saved.id, kind: saved.kind, sha256: saved.sha256, sizeBytes: saved.sizeBytes,
            ...(body.supersedesId ? {supersedesId: body.supersedesId} : {})},
        });
        const handler = await tx.incidentAssignment.findFirst({where: {incidentId, scope: 'BONBON', endedAt: null}});
        if (handler && handler.assigneeId !== actor.accountId) {
          await this.notifications.notifyGroup(tx, [handler.assigneeId], {
            eventType: 'INCIDENT_EVIDENCE_ADDED', resourceType: 'vehicle_incident', resourceId: incidentId,
            subject: `Có bằng chứng mới — ${incident.incidentCode}`, body: 'Một bên liên quan vừa bổ sung bằng chứng vào hồ sơ sự cố.',
          });
        }
        return saved;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  private refuseUpload(role: string): never {
    throw ['CUSTOMER', 'PROVIDER', 'STAFF'].includes(role) ? new ConflictException() : new ForbiddenException();
  }

  async uploadPolicyDocument(tx: Prisma.TransactionClient, actor: Actor, policyId: string, role: 'PROVIDER' | 'STAFF',
    body: PolicyEvidenceDto, file: InspectedFile, correlationId: string) {
    if (body.supersedesId && !await tx.caseEvidence.findFirst({where: {id: body.supersedesId, policyId}, select: {id: true}})) {
      throw new BadRequestException();
    }
    const saved = await this.store(tx, file, {
      policyId, supersedesId: body.supersedesId, kind: 'INSURANCE_DOCUMENT', label: body.label, uploadedBy: actor.accountId, uploaderRole: role,
    });
    await this.audit.record(tx, {
      actorId: actor.accountId, correlationId, resourceType: 'vehicle_insurance_policy', resourceId: policyId,
      action: 'INSURANCE_POLICY_DOCUMENT_ADDED', detail: {evidenceId: saved.id, sha256: saved.sha256, sizeBytes: saved.sizeBytes},
    });
    return saved;
  }

  /** Every download is authorised against the parent record and written to the audit log before any byte leaves. */
  async download(actor: Actor, id: string, correlationId: string) {
    const item = await this.db.caseEvidence.findUnique({where: {id}, include: {policy: {select: {vehicleId: true, providerId: true, branchId: true}}}});
    if (!item) throw new NotFoundException();
    const role = item.incidentId
      ? (await this.access.find(actor, item.incidentId)).role
      : await this.access.role(this.db, actor, item.policy!);
    if (!role) throw new NotFoundException();
    if (!canDownloadEvidence(role, item.kind, item.uploadedBy === actor.accountId)) throw new ForbiddenException();
    if (item.storageBackend !== this.storage.backend) throw new NotFoundException();
    await this.audit.record(this.db, {
      actorId: actor.accountId, correlationId, resourceType: 'case_evidence', resourceId: id, action: 'CASE_EVIDENCE_DOWNLOADED',
      detail: {role, kind: item.kind, incidentId: item.incidentId, policyId: item.policyId},
    });
    return {content: await this.storage.get(this.db, item.storageKey), mimeType: item.mimeType, sha256: item.sha256};
  }
}
