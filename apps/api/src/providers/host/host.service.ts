import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {canTransitionVerification, type VerificationStatus} from '@bonbon/shared';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../../audit/audit.module';
import type {Actor} from '../../auth/access.guard';
import {lockAccount} from '../../database/account-lock';
import {PrismaService} from '../../database/prisma.module';
import {
  isUniqueViolation,
  lockHost,
  maskContact,
  type OptionalReviewReasonDto,
  type ReviewDecisionDto,
} from '../provider-common';
import type {AddHostDocumentDto, CreateHostVerificationDto, RegisterHostDto, UpdateHostDto} from './host.dto';

const REQUIRED_HOST_DOC_KINDS = [
  'IDENTITY_VERIFICATION_REF',
  'VEHICLE_REGISTRATION_REF',
  'OWNERSHIP_OR_RIGHT_TO_RENT_REF',
] as const;

@Injectable()
export class HostService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async register(actor: Actor, body: RegisterHostDto, correlationId: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockAccount(tx, actor.accountId);
        const account = await tx.account.findFirst({
          where: {id: actor.accountId, status: 'ACTIVE'},
          select: {id: true, contacts: {where: {verifiedAt: {not: null}}, select: {id: true}}},
        });
        if (!account) throw new ForbiddenException();
        if (account.contacts.length === 0) throw new BadRequestException();

        const existing = await tx.c2CHost.findUnique({where: {accountId: actor.accountId}, select: {id: true}});
        if (existing) throw new ConflictException();

        const now = new Date();
        const providerId = randomUUID();
        const hostId = randomUUID();

        await tx.provider.create({
          data: {
            id: providerId,
            type: 'C2C',
            ownerAccountId: actor.accountId,
            status: 'DRAFT',
            version: 1,
          },
        });

        const host = await tx.c2CHost.create({
          data: {
            id: hostId,
            providerId,
            providerType: 'C2C',
            accountId: actor.accountId,
            legalFullName: body.legalFullName,
            city: body.city ?? null,
            bio: body.bio ?? null,
            registrationStatus: 'DRAFT',
            verificationStatus: 'DRAFT',
            version: 1,
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'c2c_host',
          resourceId: hostId,
          action: 'HOST_REGISTERED',
          detail: {providerId, registrationStatus: 'DRAFT', verifiedAt: null, timestamp: now.toISOString()},
        });

        return {
          id: host.id,
          providerId: host.providerId,
          accountId: host.accountId,
          legalFullName: host.legalFullName,
          city: host.city,
          bio: host.bio,
          registrationStatus: host.registrationStatus,
          verificationStatus: host.verificationStatus,
          submittedAt: host.submittedAt,
          verifiedAt: host.verifiedAt,
          version: host.version,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async getMyHost(actor: Actor) {
    const host = await this.db.c2CHost.findUnique({
      where: {accountId: actor.accountId},
      include: {
        account: {
          select: {
            contacts: {
              where: {verifiedAt: {not: null}},
              select: {kind: true, normalized: true, verifiedAt: true},
              orderBy: {createdAt: 'asc'},
            },
          },
        },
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
      },
    });
    if (!host) throw new NotFoundException();

    return {
      id: host.id,
      providerId: host.providerId,
      accountId: host.accountId,
      legalFullName: host.legalFullName,
      city: host.city,
      bio: host.bio,
      registrationStatus: host.registrationStatus,
      verificationStatus: host.verificationStatus,
      submittedAt: host.submittedAt,
      verifiedAt: host.verifiedAt,
      version: host.version,
      createdAt: host.createdAt,
      updatedAt: host.updatedAt,
      verifiedContacts: host.account.contacts.map((c) => ({
        kind: c.kind,
        masked: maskContact(c.kind, c.normalized),
        verifiedAt: c.verifiedAt,
      })),
      verifications: host.verifications.map((v) => ({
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

  async updateMyHost(actor: Actor, body: UpdateHostDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.c2CHost.findUnique({where: {accountId: actor.accountId}});
      if (!existing) throw new NotFoundException();
      await lockHost(tx, existing.id);

      const updated = await tx.c2CHost.update({
        where: {id: existing.id},
        data: {
          legalFullName: body.legalFullName ?? existing.legalFullName,
          city: body.city !== undefined ? body.city : existing.city,
          bio: body.bio !== undefined ? body.bio : existing.bio,
          version: {increment: 1},
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'c2c_host',
        resourceId: existing.id,
        action: 'HOST_PROFILE_UPDATED',
        detail: {
          changedFields: Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined),
          version: updated.version,
        },
      });

      return {
        id: updated.id,
        providerId: updated.providerId,
        legalFullName: updated.legalFullName,
        city: updated.city,
        bio: updated.bio,
        registrationStatus: updated.registrationStatus,
        verificationStatus: updated.verificationStatus,
        version: updated.version,
      };
    });
  }

  async createVerification(actor: Actor, body: CreateHostVerificationDto, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const host = await tx.c2CHost.findUnique({where: {accountId: actor.accountId}});
      if (!host) throw new NotFoundException();
      await lockHost(tx, host.id);

      const latest = await tx.hostVerification.findFirst({
        where: {hostId: host.id},
        orderBy: {version: 'desc'},
      });
      if (latest && ['DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(latest.status)) {
        throw new ConflictException();
      }

      const nextVersion = (latest?.version ?? 0) + 1;
      const verificationId = randomUUID();
      const verification = await tx.hostVerification.create({
        data: {
          id: verificationId,
          hostId: host.id,
          version: nextVersion,
          status: 'DRAFT',
          applicantNote: body.applicantNote ?? null,
        },
      });

      await tx.hostVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: null,
          toStatus: 'DRAFT',
          reason: nextVersion > 1 ? 'Tạo phiên bản hồ sơ bổ sung mới' : 'Tạo hồ sơ xác minh mới',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'host_verification',
        resourceId: verificationId,
        action: nextVersion > 1 ? 'HOST_VERIFICATION_RESUBMIT_CREATED' : 'HOST_VERIFICATION_CREATED',
        detail: {hostId: host.id, version: nextVersion},
      });

      return {
        id: verification.id,
        hostId: verification.hostId,
        version: verification.version,
        status: verification.status,
        applicantNote: verification.applicantNote,
        createdAt: verification.createdAt,
      };
    });
  }

  async addDocument(actor: Actor, verificationId: string, body: AddHostDocumentDto, correlationId: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        const verification = await tx.hostVerification.findUnique({
          where: {id: verificationId},
          include: {host: true},
        });
        if (!verification) throw new NotFoundException();
        if (verification.host.accountId !== actor.accountId) throw new ForbiddenException();
        await lockHost(tx, verification.hostId);

        if (!['DRAFT', 'NEEDS_RESUBMISSION'].includes(verification.status)) {
          throw new ConflictException();
        }

        const docId = randomUUID();
        const doc = await tx.hostVerificationDocument.create({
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
          resourceType: 'host_verification',
          resourceId: verificationId,
          action: 'HOST_VERIFICATION_DOCUMENT_ADDED',
          // Never log storageKey contents or raw document payloads.
          detail: {documentId: docId, kind: body.kind, mimeType: body.mimeType, sizeBytes: body.sizeBytes},
        });

        return doc;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async submitVerification(actor: Actor, verificationId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const verification = await tx.hostVerification.findUnique({
        where: {id: verificationId},
        include: {host: true, documents: {select: {kind: true}}},
      });
      if (!verification) throw new NotFoundException();
      if (verification.host.accountId !== actor.accountId) throw new ForbiddenException();
      await lockHost(tx, verification.hostId);

      if (!canTransitionVerification(verification.status as VerificationStatus, 'PENDING')) {
        throw new ConflictException();
      }

      // Per B1.5: Host must provide identity verification ref, vehicle registration ref, and ownership/right-to-rent ref.
      const providedKinds = new Set(verification.documents.map((d) => d.kind));
      if (!REQUIRED_HOST_DOC_KINDS.every((kind) => providedKinds.has(kind))) {
        throw new BadRequestException();
      }

      const now = new Date();
      // Never auto-approve based on uploaded documents. Always enters PENDING for STAFF review.
      const updated = await tx.hostVerification.update({
        where: {id: verificationId},
        data: {status: 'PENDING', submittedAt: now},
      });

      await tx.c2CHost.update({
        where: {id: verification.hostId},
        data: {
          registrationStatus: 'PENDING',
          verificationStatus: 'PENDING',
          submittedAt: verification.host.submittedAt ?? now,
          version: {increment: 1},
        },
      });

      await tx.provider.update({
        where: {id: verification.host.providerId},
        data: {status: 'PENDING', version: {increment: 1}},
      });

      await tx.hostVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: verification.status,
          toStatus: 'PENDING',
          reason: 'Người dùng gửi hồ sơ chờ nhân viên BonBon xét duyệt',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'host_verification',
        resourceId: verificationId,
        action: 'HOST_VERIFICATION_SUBMITTED',
        detail: {hostId: verification.hostId, version: verification.version, documentCount: verification.documents.length},
      });

      return {
        id: updated.id,
        hostId: updated.hostId,
        version: updated.version,
        status: updated.status,
        submittedAt: updated.submittedAt,
      };
    });
  }

  async listMyVerifications(actor: Actor) {
    const host = await this.db.c2CHost.findUnique({
      where: {accountId: actor.accountId},
      select: {id: true},
    });
    if (!host) throw new NotFoundException();

    return this.db.hostVerification.findMany({
      where: {hostId: host.id},
      orderBy: {version: 'desc'},
      select: {
        id: true,
        version: true,
        status: true,
        applicantNote: true,
        decisionReason: true,
        submittedAt: true,
        decidedAt: true,
        expiresAt: true,
        createdAt: true,
        documents: {
          select: {id: true, kind: true, displayLabel: true, mimeType: true, sizeBytes: true, createdAt: true},
        },
        history: {
          orderBy: {at: 'asc'},
          select: {id: true, fromStatus: true, toStatus: true, reason: true, at: true},
        },
      },
    });
  }

  // --- STAFF Review ---

  async staffListVerifications(status?: string) {
    const allowed = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED'];
    const where = status && allowed.includes(status) ? {status} : {status: {in: ['PENDING', 'UNDER_REVIEW', 'NEEDS_RESUBMISSION', 'APPROVED', 'REJECTED']}};
    return this.db.hostVerification.findMany({
      where,
      orderBy: [{submittedAt: 'asc'}, {createdAt: 'desc'}],
      take: 100,
      select: {
        id: true,
        hostId: true,
        version: true,
        status: true,
        submittedAt: true,
        decidedAt: true,
        decisionReason: true,
        host: {
          select: {
            id: true,
            providerId: true,
            legalFullName: true,
            city: true,
            registrationStatus: true,
            verificationStatus: true,
          },
        },
        _count: {select: {documents: true}},
      },
    });
  }

  async staffGetVerificationDetail(verificationId: string) {
    const verification = await this.db.hostVerification.findUnique({
      where: {id: verificationId},
      select: {
        id: true,
        hostId: true,
        version: true,
        status: true,
        applicantNote: true,
        reviewerId: true,
        decisionReason: true,
        submittedAt: true,
        decidedAt: true,
        expiresAt: true,
        createdAt: true,
        host: {
          select: {
            id: true,
            providerId: true,
            accountId: true,
            legalFullName: true,
            city: true,
            bio: true,
            registrationStatus: true,
            verificationStatus: true,
            account: {
              select: {
                contacts: {
                  where: {verifiedAt: {not: null}},
                  select: {kind: true, normalized: true, verifiedAt: true},
                },
              },
            },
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
    return {
      ...verification,
      host: {
        id: verification.host.id,
        providerId: verification.host.providerId,
        legalFullName: verification.host.legalFullName,
        city: verification.host.city,
        bio: verification.host.bio,
        registrationStatus: verification.host.registrationStatus,
        verificationStatus: verification.host.verificationStatus,
        verifiedContacts: verification.host.account.contacts.map((c) => ({
          kind: c.kind,
          masked: maskContact(c.kind, c.normalized),
          verifiedAt: c.verifiedAt,
        })),
      },
    };
  }

  async staffStartReview(actor: Actor, verificationId: string, correlationId: string) {
    return this.db.$transaction(async (tx) => {
      const verification = await tx.hostVerification.findUnique({
        where: {id: verificationId},
        include: {host: true},
      });
      if (!verification) throw new NotFoundException();
      if (verification.host.accountId === actor.accountId) {
        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'host_verification',
          resourceId: verificationId,
          action: 'HOST_VERIFICATION_SELF_REVIEW_DENIED',
          detail: {hostId: verification.hostId},
        });
        throw new ForbiddenException();
      }
      await lockHost(tx, verification.hostId);

      if (!canTransitionVerification(verification.status as VerificationStatus, 'UNDER_REVIEW')) {
        throw new ConflictException();
      }

      const updated = await tx.hostVerification.update({
        where: {id: verificationId},
        data: {status: 'UNDER_REVIEW', reviewerId: actor.accountId},
      });

      await tx.c2CHost.update({
        where: {id: verification.hostId},
        data: {verificationStatus: 'UNDER_REVIEW', version: {increment: 1}},
      });

      await tx.hostVerificationHistory.create({
        data: {
          id: randomUUID(),
          verificationId,
          actorId: actor.accountId,
          fromStatus: verification.status,
          toStatus: 'UNDER_REVIEW',
          reason: 'Nhân viên bắt đầu xét duyệt hồ sơ',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'host_verification',
        resourceId: verificationId,
        action: 'HOST_VERIFICATION_REVIEW_STARTED',
        detail: {hostId: verification.hostId},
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
    const reason = body.reason?.trim() || (target === 'APPROVED' ? 'Đã xác minh đủ điều kiện C2C Host' : '');
    if (target !== 'APPROVED' && reason.length < 5) throw new BadRequestException();

    try {
      return await this.db.$transaction(async (tx) => {
        const verification = await tx.hostVerification.findUnique({
          where: {id: verificationId},
          include: {host: true},
        });
        if (!verification) throw new NotFoundException();
        if (verification.host.accountId === actor.accountId) {
          throw new ForbiddenException();
        }
        await lockHost(tx, verification.hostId);

        if (!canTransitionVerification(verification.status as VerificationStatus, target)) {
          throw new ConflictException();
        }

        const now = new Date();
        const expiresAt = target === 'APPROVED' ? new Date(now.getTime() + 365 * 86400_000) : null;
        const updated = await tx.hostVerification.update({
          where: {id: verificationId},
          data: {
            status: target,
            reviewerId: actor.accountId,
            decisionReason: reason,
            decidedAt: now,
            expiresAt,
          },
        });

        await tx.c2CHost.update({
          where: {id: verification.hostId},
          data: {
            registrationStatus: target,
            verificationStatus: target,
            verifiedAt: target === 'APPROVED' ? now : verification.host.verifiedAt,
            version: {increment: 1},
          },
        });

        await tx.provider.update({
          where: {id: verification.host.providerId},
          data: {status: target, version: {increment: 1}},
        });

        if (target === 'APPROVED') {
          const existingGrant = await tx.roleGrant.findFirst({
            where: {
              accountId: verification.host.accountId,
              role: 'INDIVIDUAL_HOST',
              scopeId: verification.host.providerId,
              branchId: null,
              profile: null,
              revokedAt: null,
            },
          });
          if (!existingGrant) {
            await tx.roleGrant.create({
              data: {
                id: randomUUID(),
                accountId: verification.host.accountId,
                role: 'INDIVIDUAL_HOST',
                scopeId: verification.host.providerId,
                branchId: null,
                profile: null,
                grantedBy: actor.accountId,
                effectiveAt: now,
              },
            });
          }
        }

        await tx.hostVerificationHistory.create({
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
          resourceType: 'host_verification',
          resourceId: verificationId,
          action: `HOST_VERIFICATION_${target}`,
          detail: {hostId: verification.hostId, providerId: verification.host.providerId, reason},
        });

        return {
          id: updated.id,
          hostId: updated.hostId,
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
          resourceType: 'host_verification',
          resourceId: verificationId,
          action: 'HOST_VERIFICATION_SELF_REVIEW_DENIED',
          detail: {attemptedDecision: target},
        });
      }
      throw error;
    }
  }
}
