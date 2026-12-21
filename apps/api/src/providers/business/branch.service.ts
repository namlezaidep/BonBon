import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {normalizeBranchCode, normalizeContact} from '@bonbon/shared';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../../audit/audit.module';
import type {Actor} from '../../auth/access.guard';
import {PrismaService} from '../../database/prisma.module';
import {isUniqueViolation, lockBusiness, ProviderAccessService} from '../provider-common';
import type {CreateBranchDto, DeactivateBranchDto, UpdateBranchDto} from './business.dto';

@Injectable()
export class BranchService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly access: ProviderAccessService,
  ) {}

  async create(actor: Actor, businessId: string, body: CreateBranchDto, correlationId: string) {
    let code: string;
    let phone: string | null = null;
    try {
      code = normalizeBranchCode(body.code);
      if (body.phone) {
        const c = normalizeContact(body.phone);
        if (c.kind !== 'PHONE') throw new Error('INVALID_PHONE');
        phone = c.normalized;
      }
    } catch {
      throw new BadRequestException();
    }

    try {
      return await this.db.$transaction(async (tx) => {
        await lockBusiness(tx, businessId);
        // Verified business required for operational branch management.
        // OWNER can create branches business-wide; MANAGER with active branch:manage can also manage if allowed at any active branch.
        await this.access.requireBusinessCapability(actor.accountId, businessId, 'branch:manage', {
          requireVerified: true,
          allowAnyActiveBranch: true,
          client: tx,
        });

        if (body.managerAccountId) {
          const manager = await tx.businessEmployee.findFirst({
            where: {businessId, accountId: body.managerAccountId, status: 'ACTIVE', revokedAt: null},
            select: {id: true},
          });
          if (!manager) throw new BadRequestException();
        }

        const branchId = randomUUID();
        const branch = await tx.businessBranch.create({
          data: {
            id: branchId,
            businessId,
            code,
            name: body.name,
            address: body.address,
            phone,
            managerAccountId: body.managerAccountId ?? null,
            status: 'ACTIVE',
            version: 1,
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_branch',
          resourceId: branchId,
          action: 'BRANCH_CREATED',
          detail: {businessId, code, name: body.name},
        });

        return branch;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async list(actor: Actor, businessId: string) {
    await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: false});
    return this.db.businessBranch.findMany({
      where: {businessId},
      orderBy: [{status: 'asc'}, {createdAt: 'asc'}],
      include: {
        _count: {
          select: {
            assignments: {where: {status: 'ACTIVE', revokedAt: null}},
          },
        },
      },
    });
  }

  async detail(actor: Actor, businessId: string, branchId: string) {
    const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: false});
    const branch = await this.db.businessBranch.findFirst({
      where: {id: branchId, businessId},
      include: {
        assignments: {
          where: {status: 'ACTIVE', revokedAt: null},
          include: {
            employee: {
              select: {
                id: true,
                accountId: true,
                isOwner: true,
                status: true,
              },
            },
          },
        },
      },
    });
    if (!branch) throw new NotFoundException();
    return {
      ...branch,
      myPositionsAtBranch: this.access.positionsAtBranch(ctx, branchId),
    };
  }

  async update(
    actor: Actor,
    businessId: string,
    branchId: string,
    body: UpdateBranchDto,
    correlationId: string,
  ) {
    let phone: string | undefined;
    try {
      if (body.phone !== undefined) {
        const c = normalizeContact(body.phone);
        if (c.kind !== 'PHONE') throw new Error('INVALID_PHONE');
        phone = c.normalized;
      }
    } catch {
      throw new BadRequestException();
    }

    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'branch:manage', {
        branchId,
        requireVerified: true,
        client: tx,
      });

      const current = await tx.businessBranch.findFirst({where: {id: branchId, businessId}});
      if (!current) throw new NotFoundException();

      if (body.managerAccountId) {
        const manager = await tx.businessEmployee.findFirst({
          where: {businessId, accountId: body.managerAccountId, status: 'ACTIVE', revokedAt: null},
          select: {id: true},
        });
        if (!manager) throw new BadRequestException();
      }

      const updated = await tx.businessBranch.update({
        where: {id: branchId},
        data: {
          name: body.name ?? current.name,
          address: body.address ?? current.address,
          phone: phone !== undefined ? phone : current.phone,
          managerAccountId: body.managerAccountId !== undefined ? body.managerAccountId : current.managerAccountId,
          version: {increment: 1},
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_branch',
        resourceId: branchId,
        action: 'BRANCH_UPDATED',
        detail: {
          businessId,
          changedFields: Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined),
          version: updated.version,
        },
      });

      return updated;
    });
  }

  // Soft-deactivate only. Never hard delete branches so historical records stay intact.
  async deactivate(
    actor: Actor,
    businessId: string,
    branchId: string,
    body: DeactivateBranchDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'branch:manage', {
        branchId,
        requireVerified: true,
        client: tx,
      });

      const current = await tx.businessBranch.findFirst({where: {id: branchId, businessId}});
      if (!current) throw new NotFoundException();
      if (current.status === 'INACTIVE') throw new ConflictException();

      const now = new Date();
      const updated = await tx.businessBranch.update({
        where: {id: branchId},
        data: {
          status: 'INACTIVE',
          deactivatedAt: now,
          deactivatedBy: actor.accountId,
          deactivationReason: body.reason,
          version: {increment: 1},
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_branch',
        resourceId: branchId,
        action: 'BRANCH_DEACTIVATED',
        detail: {businessId, reason: body.reason},
      });

      return updated;
    });
  }
}
