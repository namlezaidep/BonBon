import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  canTransitionVerification,
  normalizeContact,
  normalizeTaxCode,
  type VerificationStatus,
} from '@bonbon/shared';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../../audit/audit.module';
import type {Actor} from '../../auth/access.guard';
import {lockAccount} from '../../database/account-lock';
import {PrismaService} from '../../database/prisma.module';
import {
  isUniqueViolation,
  lockBusiness,
  type OptionalReviewReasonDto,
  ProviderAccessService,
  type ReviewDecisionDto,
} from '../provider-common';
import type {
  AddBusinessDocumentDto,
  CreateBusinessVerificationDto,
  RegisterBusinessDto,
  UpdateBusinessDto,
} from './business.dto';

const REQUIRED_BUSINESS_DOC_KINDS = [
  'BUSINESS_REGISTRATION_REF',
  'LEGAL_REPRESENTATIVE_REF',
  'BUSINESS_RIGHT_TO_OPERATE_REF',
  'VEHICLE_EXPLOITATION_RIGHT_REF',
] as const;

@Injectable()
export class BusinessService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly access: ProviderAccessService,
  ) {}

  async register(actor: Actor, body: RegisterBusinessDto, correlationId: string) {
    let taxCode: string;
    let contactEmail: string | null = null;
    let contactPhone: string | null = null;
    try {
      taxCode = normalizeTaxCode(body.taxCode);
      if (body.contactEmail) {
        const c = normalizeContact(body.contactEmail);
        if (c.kind !== 'EMAIL') throw new Error('INVALID_EMAIL');
        contactEmail = c.normalized;
      }
      if (body.contactPhone) {
        const c = normalizeContact(body.contactPhone);
        if (c.kind !== 'PHONE') throw new Error('INVALID_PHONE');
        contactPhone = c.normalized;
      }
    } catch {
      throw new BadRequestException();
    }

    try {
      return await this.db.$transaction(async (tx) => {
        await lockAccount(tx, actor.accountId);
        const account = await tx.account.findFirst({
          where: {id: actor.accountId, status: 'ACTIVE'},
          select: {id: true, contacts: {where: {verifiedAt: {not: null}}, select: {id: true}}},
        });
        if (!account) throw new ForbiddenException();
        if (account.contacts.length === 0) throw new BadRequestException();

        const now = new Date();
        const providerId = randomUUID();
        const businessId = randomUUID();
        const employeeId = randomUUID();

        await tx.provider.create({
          data: {
            id: providerId,
            type: 'B2C',
            ownerAccountId: actor.accountId,
            status: 'DRAFT',
            version: 1,
          },
        });

        const business = await tx.business.create({
          data: {
            id: businessId,
            providerId,
            providerType: 'B2C',
            createdByAccountId: actor.accountId,
            legalName: body.legalName,
            taxCode,
            registeredAddress: body.registeredAddress,
            representativeName: body.representativeName,
            contactEmail,
            contactPhone,
            registrationStatus: 'DRAFT',
            verificationStatus: 'DRAFT',
            version: 1,
          },
        });

        await tx.businessEmployee.create({
          data: {
            id: employeeId,
            businessId,
            accountId: actor.accountId,
            status: 'ACTIVE',
            isOwner: true,
            joinedAt: now,
          },
        });

        await tx.roleGrant.create({
          data: {
            id: randomUUID(),
            accountId: actor.accountId,
            role: 'BUSINESS_OWNER',
            scopeId: providerId,
            branchId: null,
            profile: null,
            grantedBy: actor.accountId,
            effectiveAt: now,
          },
        });

        await tx.employeeRoleHistory.create({
          data: {
            id: randomUUID(),
            businessId,
            employeeId,
            actorId: actor.accountId,
            action: 'OWNER_GRANTED',
            newPosition: 'OWNER',
            reason: 'Người sáng lập đăng ký doanh nghiệp',
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business',
          resourceId: businessId,
          action: 'BUSINESS_REGISTERED',
          detail: {providerId, taxCode, registrationStatus: 'DRAFT'},
        });

        return {
          id: business.id,
          providerId: business.providerId,
          legalName: business.legalName,
          taxCode: business.taxCode,
          registeredAddress: business.registeredAddress,
          representativeName: business.representativeName,
          contactEmail: business.contactEmail,
          contactPhone: business.contactPhone,
          registrationStatus: business.registrationStatus,
          verificationStatus: business.verificationStatus,
          submittedAt: business.submittedAt,
          verifiedAt: business.verifiedAt,
          version: business.version,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async listMyBusinesses(actor: Actor) {
    const memberships = await this.db.businessEmployee.findMany({
      where: {accountId: actor.accountId, status: 'ACTIVE', revokedAt: null},
      include: {
        business: {
          select: {
            id: true,
            providerId: true,
            legalName: true,
            taxCode: true,
            registeredAddress: true,
            representativeName: true,
            registrationStatus: true,
            verificationStatus: true,
            submittedAt: true,
            verifiedAt: true,
            createdAt: true,
            _count: {select: {branches: true, employees: {where: {status: 'ACTIVE'}}}},
          },
        },
        assignments: {
          where: {status: 'ACTIVE', revokedAt: null},
          select: {id: true, branchId: true, position: true},
        },
      },
      orderBy: {joinedAt: 'desc'},
    });

    return memberships.map((m) => ({
      ...m.business,
      membership: {
        employeeId: m.id,
        isOwner: m.isOwner,
        assignments: m.assignments,
      },
    }));
  }

  async getBusiness(actor: Actor, businessId: string) {
    const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: false});
    const business = await this.db.business.findUnique({
      where: {id: businessId},
      include: {
        verifications: {
          orderBy: {version: 'desc'},
          include: {
            documents: {
              orderBy: {createdAt: 'asc'},
              select: {id: true, kind: true, displayLabel: true, mimeType: true, sizeBytes: true, createdAt: true},
            },
            history: {
              orderBy: {at: 'asc'},
              select: {id: true, fromStatus: true, toStatus: true, reason: true, at: true, actorId: true},
            },
          },
        },
        _count: {
          select: {
            branches: true,
            employees: {where: {status: 'ACTIVE'}},
          },
        },
      },
    });
    if (!business) throw new NotFoundException();
    return {
      id: business.id,
      providerId: business.providerId,
      legalName: business.legalName,
      taxCode: business.taxCode,
      registeredAddress: business.registeredAddress,
      representativeName: business.representativeName,
      contactEmail: business.contactEmail,
      contactPhone: business.contactPhone,
      registrationStatus: business.registrationStatus,
      verificationStatus: business.verificationStatus,
      submittedAt: business.submittedAt,
      verifiedAt: business.verifiedAt,
      version: business.version,
      counts: business._count,
      myAccess: {
        employeeId: ctx.employee.id,
        isOwner: ctx.employee.isOwner,
        assignments: ctx.assignments,
      },
      verifications: business.verifications.map((v) => ({
        id: v.id,
        version: v.version,
        status: v.status,
        applicantNote: v.applicantNote,
        decisionReason: v.decisionReason,
        submittedAt: v.submittedAt,
        decidedAt: v.decidedAt,
        expiresAt: v.expiresAt,
        createdAt: v.createdAt,
        documents: v.documents,
        history: v.history,
      })),
    };
  }

  async updateBusiness(actor: Actor, businessId: string, body: UpdateBusinessDto, correlationId: string) {
    let contactEmail: string | undefined;
    let contactPhone: string | undefined;
    try {
      if (body.contactEmail !== undefined) {
        const c = normalizeContact(body.contactEmail);
        if (c.kind !== 'EMAIL') throw new Error('INVALID_EMAIL');
        contactEmail = c.normalized;
      }
      if (body.contactPhone !== undefined) {
        const c = normalizeContact(body.contactPhone);
        if (c.kind !== 'PHONE') throw new Error('INVALID_PHONE');
        contactPhone = c.normalized;
      }
    } catch {
      throw new BadRequestException();
    }

    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'business:update', {
        requireVerified: false,
        client: tx,
      });

      const current = await tx.business.findUniqueOrThrow({where: {id: businessId}});
      const updated = await tx.business.update({
        where: {id: businessId},
        data: {
          legalName: body.legalName ?? current.legalName,
          registeredAddress: body.registeredAddress ?? current.registeredAddress,
          representativeName: body.representativeName ?? current.representativeName,
          contactEmail: contactEmail !== undefined ? contactEmail : current.contactEmail,
          contactPhone: contactPhone !== undefined ? contactPhone : current.contactPhone,
          version: {increment: 1},
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business',
        resourceId: businessId,
        action: 'BUSINESS_UPDATED',
        detail: {
          changedFields: Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined),
          version: updated.version,
        },
      });

      return {
        id: updated.id,
        legalName: updated.legalName,
        taxCode: updated.taxCode,
        registeredAddress: updated.registeredAddress,
        representativeName: updated.representativeName,
        contactEmail: updated.contactEmail,
        contactPhone: updated.contactPhone,
        registrationStatus: updated.registrationStatus,
        verificationStatus: updated.verificationStatus,
        version: updated.version,
      };
    });
  }

  async createVerification(
    actor: Actor,
    businessId: string,
    body: CreateBusinessVerificationDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'business:update', {
        requireVerified: false,
        client: tx,
      });

      const latest = await tx.businessVerification.findFirst({
        where: {businessId},
        orderBy: {version: 'desc'},
      });
      if (latest && ['DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(latest.status)) {
        throw new ConflictException();
      }

      const nextVersion = (latest?.version ?? 0) + 1;
      const verificationId = randomUUID();
      const created = await tx.businessVerification.create({
        data: {
          id: verificationId,
          businessId,
          version: nextVersion,
          status: 'DRAFT',
          applicantNote: body.applicantNote ?? null,
        },
      });

      await tx.businessVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: null,
          toStatus: 'DRAFT',
          reason: nextVersion > 1 ? 'Tạo phiên bản hồ sơ bổ sung doanh nghiệp' : 'Tạo hồ sơ xác minh doanh nghiệp',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_verification',
        resourceId: verificationId,
        action: nextVersion > 1 ? 'BUSINESS_VERIFICATION_RESUBMIT_CREATED' : 'BUSINESS_VERIFICATION_CREATED',
        detail: {businessId, version: nextVersion},
      });

      return {
        id: created.id,
        businessId: created.businessId,
        version: created.version,
        status: created.status,
        applicantNote: created.applicantNote,
        createdAt: created.createdAt,
      };
    });
  }

  async addDocument(
    actor: Actor,
    businessId: string,
    verificationId: string,
    body: AddBusinessDocumentDto,
    correlationId: string,
  ) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockBusiness(tx, businessId);
        await this.access.requireBusinessCapability(actor.accountId, businessId, 'business:update', {
          requireVerified: false,
          client: tx,
        });

        const verification = await tx.businessVerification.findUnique({where: {id: verificationId}});
        if (!verification || verification.businessId !== businessId) throw new NotFoundException();
        if (!['DRAFT', 'NEEDS_RESUBMISSION'].includes(verification.status)) throw new ConflictException();

        const docId = randomUUID();
        const doc = await tx.businessVerificationDocument.create({
          data: {
            id: docId,
            verificationId,
            kind: body.kind,
            displayLabel: body.displayLabel,
            storageKey: body.storageKey,
            sha256: body.sha256,
            mimeType: body.mimeType,
            sizeBytes: body.sizeBytes,
            uploadedBy: actor.accountId,
          },
          select: {id: true, kind: true, displayLabel: true, mimeType: true, sizeBytes: true, createdAt: true},
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_verification',
          resourceId: verificationId,
          action: 'BUSINESS_VERIFICATION_DOCUMENT_ADDED',
          detail: {businessId, documentId: docId, kind: body.kind, mimeType: body.mimeType, sizeBytes: body.sizeBytes},
        });

        return doc;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async submitVerification(actor: Actor, businessId: string, verificationId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      const ctx = await this.access.requireBusinessCapability(actor.accountId, businessId, 'business:update', {
        requireVerified: false,
        client: tx,
      });

      const verification = await tx.businessVerification.findUnique({
        where: {id: verificationId},
        include: {documents: {select: {kind: true}}},
      });
      if (!verification || verification.businessId !== businessId) throw new NotFoundException();
      if (!canTransitionVerification(verification.status as VerificationStatus, 'PENDING')) {
        throw new ConflictException();
      }

      const providedKinds = new Set(verification.documents.map((d) => d.kind));
      if (!REQUIRED_BUSINESS_DOC_KINDS.every((kind) => providedKinds.has(kind))) {
        throw new BadRequestException();
      }

      const now = new Date();
      // Never auto-approve. Always transitions to PENDING for STAFF review.
      const updated = await tx.businessVerification.update({
        where: {id: verificationId},
        data: {status: 'PENDING', submittedAt: now},
      });

      await tx.business.update({
        where: {id: businessId},
        data: {
          registrationStatus: 'PENDING',
          verificationStatus: 'PENDING',
          submittedAt: now,
          version: {increment: 1},
        },
      });

      await tx.provider.update({
        where: {id: ctx.business.providerId},
        data: {status: 'PENDING', version: {increment: 1}},
      });

      await tx.businessVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: verification.status,
          toStatus: 'PENDING',
          reason: 'Doanh nghiệp gửi hồ sơ pháp lý chờ BonBon xét duyệt',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_verification',
        resourceId: verificationId,
        action: 'BUSINESS_VERIFICATION_SUBMITTED',
        detail: {businessId, version: verification.version, documentCount: verification.documents.length},
      });

      return {
        id: updated.id,
        businessId: updated.businessId,
        version: updated.version,
        status: updated.status,
        submittedAt: updated.submittedAt,
      };
    });
  }

  // --- STAFF Review ---

  async staffListVerifications(status?: string) {
    const allowed = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED'];
    const where =
      status && allowed.includes(status)
        ? {status}
        : {status: {in: ['PENDING', 'UNDER_REVIEW', 'NEEDS_RESUBMISSION', 'APPROVED', 'REJECTED']}};
    return this.db.businessVerification.findMany({
      where,
      orderBy: [{submittedAt: 'asc'}, {createdAt: 'desc'}],
      take: 100,
      select: {
        id: true,
        businessId: true,
        version: true,
        status: true,
        submittedAt: true,
        decidedAt: true,
        decisionReason: true,
        business: {
          select: {
            id: true,
            providerId: true,
            legalName: true,
            taxCode: true,
            representativeName: true,
            registrationStatus: true,
            verificationStatus: true,
          },
        },
        _count: {select: {documents: true}},
      },
    });
  }

  async staffGetVerificationDetail(verificationId: string) {
    const verification = await this.db.businessVerification.findUnique({
      where: {id: verificationId},
      select: {
        id: true,
        businessId: true,
        version: true,
        status: true,
        applicantNote: true,
        reviewerId: true,
        decisionReason: true,
        submittedAt: true,
        decidedAt: true,
        expiresAt: true,
        createdAt: true,
        business: {
          select: {
            id: true,
            providerId: true,
            legalName: true,
            taxCode: true,
            registeredAddress: true,
            representativeName: true,
            contactEmail: true,
            contactPhone: true,
            registrationStatus: true,
            verificationStatus: true,
          },
        },
        documents: {
          orderBy: {createdAt: 'asc'},
          select: {id: true, kind: true, displayLabel: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true},
        },
        history: {
          orderBy: {at: 'asc'},
          select: {id: true, actorId: true, fromStatus: true, toStatus: true, reason: true, at: true},
        },
      },
    });
    if (!verification) throw new NotFoundException();
    return verification;
  }

  async staffStartReview(actor: Actor, verificationId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const verification = await tx.businessVerification.findUnique({
        where: {id: verificationId},
        include: {business: true},
      });
      if (!verification) throw new NotFoundException();
      await this.assertNotBusinessMember(tx, verification.businessId, verification.business.createdByAccountId, actor.accountId);
      await lockBusiness(tx, verification.businessId);

      if (!canTransitionVerification(verification.status as VerificationStatus, 'UNDER_REVIEW')) {
        throw new ConflictException();
      }

      const updated = await tx.businessVerification.update({
        where: {id: verificationId},
        data: {status: 'UNDER_REVIEW', reviewerId: actor.accountId},
      });

      await tx.business.update({
        where: {id: verification.businessId},
        data: {verificationStatus: 'UNDER_REVIEW', version: {increment: 1}},
      });

      await tx.businessVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: verification.status,
          toStatus: 'UNDER_REVIEW',
          reason: 'Nhân viên BonBon bắt đầu rà soát hồ sơ doanh nghiệp',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_verification',
        resourceId: verificationId,
        action: 'BUSINESS_VERIFICATION_REVIEW_STARTED',
        detail: {businessId: verification.businessId},
      });

      return {id: updated.id, status: updated.status, reviewerId: updated.reviewerId};
    });
  }

  async staffDecide(
    actor: Actor,
    verificationId: string,
    target: 'APPROVED' | 'REJECTED' | 'NEEDS_RESUBMISSION',
    body: ReviewDecisionDto | OptionalReviewReasonDto,
    correlationId: string,
  ) {
    const reason = body.reason?.trim() || (target === 'APPROVED' ? 'Doanh nghiệp đã được BonBon xác minh' : '');
    if (target !== 'APPROVED' && reason.length < 5) throw new BadRequestException();

    try {
      return await this.db.$transaction(async (tx) => {
        const verification = await tx.businessVerification.findUnique({
          where: {id: verificationId},
          include: {business: true},
        });
        if (!verification) throw new NotFoundException();
        await this.assertNotBusinessMember(tx, verification.businessId, verification.business.createdByAccountId, actor.accountId);
        await lockBusiness(tx, verification.businessId);

        if (!canTransitionVerification(verification.status as VerificationStatus, target)) {
          throw new ConflictException();
        }

        const now = new Date();
        const expiresAt = target === 'APPROVED' ? new Date(now.getTime() + 365 * 86400_000) : null;
        const updated = await tx.businessVerification.update({
          where: {id: verificationId},
          data: {
            status: target,
            reviewerId: actor.accountId,
            decisionReason: reason,
            decidedAt: now,
            expiresAt,
          },
        });

        await tx.business.update({
          where: {id: verification.businessId},
          data: {
            registrationStatus: target,
            verificationStatus: target,
            verifiedAt: target === 'APPROVED' ? now : verification.business.verifiedAt,
            version: {increment: 1},
          },
        });

        await tx.provider.update({
          where: {id: verification.business.providerId},
          data: {status: target, version: {increment: 1}},
        });

        await tx.businessVerificationHistory.create({
          data: {
            id: randomUUID(),
            verificationId,
            actorId: actor.accountId,
            fromStatus: verification.status,
            toStatus: target,
            reason,
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_verification',
          resourceId: verificationId,
          action: `BUSINESS_VERIFICATION_${target}`,
          detail: {businessId: verification.businessId, providerId: verification.business.providerId, reason},
        });

        return {
          id: updated.id,
          businessId: updated.businessId,
          status: updated.status,
          reviewerId: updated.reviewerId,
          decisionReason: updated.decisionReason,
          decidedAt: updated.decidedAt,
          expiresAt: updated.expiresAt,
        };
      });
    } catch (error) {
      if (error instanceof ForbiddenException) {
        await this.audit.record(this.db, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_verification',
          resourceId: verificationId,
          action: 'BUSINESS_VERIFICATION_SELF_REVIEW_DENIED',
          detail: {attemptedDecision: target},
        });
      }
      throw error;
    }
  }

  private async assertNotBusinessMember(
    tx: PrismaService | Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    businessId: string,
    creatorAccountId: string,
    reviewerAccountId: string,
  ) {
    if (creatorAccountId === reviewerAccountId) throw new ForbiddenException();
    const membership = await tx.businessEmployee.findFirst({
      where: {businessId, accountId: reviewerAccountId, status: 'ACTIVE', revokedAt: null},
      select: {id: true},
    });
    if (membership) throw new ForbiddenException();
  }
}
