import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type BusinessCapability,
  type BusinessPosition,
  canAssignPosition,
  canPositionPerform,
  normalizeContact,
} from '@bonbon/shared';
import {randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {AuditService} from '../../audit/audit.module';
import type {Actor} from '../../auth/access.guard';
import {PrismaService} from '../../database/prisma.module';
import {
  generateInvitationToken,
  hashOpaqueToken,
  isUniqueViolation,
  lockBusiness,
  maskContact,
  ProviderAccessService,
  type ResolvedBusinessContext,
} from '../provider-common';
import type {
  AssignBranchPositionDto,
  ChangeAssignmentPositionDto,
  EmployeeActionReasonDto,
  InviteEmployeeDto,
  SetOwnerFlagDto,
} from './business.dto';

type ProposedAssignment = {branchId: string; position: Exclude<BusinessPosition, 'OWNER'>};

@Injectable()
export class EmployeeService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly access: ProviderAccessService,
  ) {}

  async listEmployees(actor: Actor, businessId: string) {
    await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: false});
    const employees = await this.db.businessEmployee.findMany({
      where: {businessId},
      orderBy: [{isOwner: 'desc'}, {joinedAt: 'asc'}],
      include: {
        account: {
          select: {
            id: true,
            status: true,
            contacts: {
              where: {verifiedAt: {not: null}},
              select: {kind: true, normalized: true},
              take: 1,
              orderBy: {createdAt: 'asc'},
            },
          },
        },
        assignments: {
          orderBy: [{status: 'asc'}, {createdAt: 'asc'}],
          include: {
            branch: {select: {id: true, code: true, name: true, status: true}},
          },
        },
      },
    });

    return employees.map((e) => ({
      id: e.id,
      businessId: e.businessId,
      accountId: e.accountId,
      accountStatus: e.account.status,
      primaryContactMasked: e.account.contacts[0]
        ? maskContact(e.account.contacts[0].kind, e.account.contacts[0].normalized)
        : null,
      status: e.status,
      isOwner: e.isOwner,
      joinedAt: e.joinedAt,
      suspendedAt: e.suspendedAt,
      revokedAt: e.revokedAt,
      assignments: e.assignments.map((a) => ({
        id: a.id,
        branchId: a.branchId,
        branchCode: a.branch.code,
        branchName: a.branch.name,
        position: a.position,
        status: a.status,
        effectiveAt: a.effectiveAt,
        expiresAt: a.expiresAt,
        revokedAt: a.revokedAt,
      })),
    }));
  }

  async listRoleHistory(actor: Actor, businessId: string) {
    await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: false});
    return this.db.employeeRoleHistory.findMany({
      where: {businessId},
      orderBy: {at: 'desc'},
      take: 100,
    });
  }

  async listInvitations(actor: Actor, businessId: string) {
    await this.access.requireBusinessCapability(actor.accountId, businessId, 'employee:read', {
      requireVerified: false,
      allowAnyActiveBranch: true,
    });
    const invitations = await this.db.businessInvitation.findMany({
      where: {businessId},
      orderBy: {createdAt: 'desc'},
      take: 100,
      select: {
        id: true,
        businessId: true,
        inviteeContactKind: true,
        inviteeContactNormalized: true,
        inviteeAccountId: true,
        invitedBy: true,
        proposedAssignments: true,
        status: true,
        expiresAt: true,
        respondedAt: true,
        createdAt: true,
      },
    });
    return invitations.map((inv) => ({
      id: inv.id,
      businessId: inv.businessId,
      inviteeContactKind: inv.inviteeContactKind,
      inviteeContactMasked: maskContact(inv.inviteeContactKind, inv.inviteeContactNormalized),
      inviteeAccountId: inv.inviteeAccountId,
      invitedBy: inv.invitedBy,
      proposedAssignments: inv.proposedAssignments,
      status: inv.status,
      expiresAt: inv.expiresAt,
      respondedAt: inv.respondedAt,
      createdAt: inv.createdAt,
    }));
  }

  async listMyInvitations(actor: Actor) {
    const contacts = await this.db.verifiedContact.findMany({
      where: {accountId: actor.accountId, verifiedAt: {not: null}},
      select: {kind: true, normalized: true},
    });
    if (contacts.length === 0) return [];

    const invitations = await this.db.businessInvitation.findMany({
      where: {
        OR: contacts.map((c) => ({
          inviteeContactKind: c.kind,
          inviteeContactNormalized: c.normalized,
        })),
      },
      orderBy: {createdAt: 'desc'},
      select: {
        id: true,
        businessId: true,
        proposedAssignments: true,
        status: true,
        expiresAt: true,
        respondedAt: true,
        createdAt: true,
        business: {select: {id: true, legalName: true, taxCode: true, verificationStatus: true}},
      },
    });
    return invitations;
  }

  async invite(actor: Actor, businessId: string, body: InviteEmployeeDto, correlationId: string) {
    let contact;
    try {
      contact = normalizeContact(body.contact);
    } catch {
      throw new BadRequestException();
    }

    // Deduplicate proposed assignments
    const uniqueKey = new Set<string>();
    const assignments: ProposedAssignment[] = [];
    for (const item of body.assignments) {
      if ((item.position as string) === 'OWNER') throw new ForbiddenException();
      const key = `${item.branchId}:${item.position}`;
      if (!uniqueKey.has(key)) {
        uniqueKey.add(key);
        assignments.push(item);
      }
    }

    try {
      return await this.db.$transaction(async (tx) => {
        await lockBusiness(tx, businessId);
        const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {
          requireVerified: true,
          client: tx,
        });

        // Authorize EVERY proposed branch + position strictly inside actor's delegated scope.
        for (const item of assignments) {
          this.assertCanGrantAtBranch(ctx, item.branchId, item.position);
        }

        // Validate all proposed branches belong to this business and are ACTIVE.
        const branchIds = [...new Set(assignments.map((a) => a.branchId))];
        const branches = await tx.businessBranch.findMany({
          where: {id: {in: branchIds}, businessId, status: 'ACTIVE'},
          select: {id: true},
        });
        if (branches.length !== branchIds.length) throw new BadRequestException();

        const matchedContact = await tx.verifiedContact.findUnique({
          where: {kind_normalized: {kind: contact.kind, normalized: contact.normalized}},
          select: {accountId: true},
        });

        if (matchedContact) {
          const existingEmp = await tx.businessEmployee.findFirst({
            where: {businessId, accountId: matchedContact.accountId, status: 'ACTIVE', revokedAt: null},
            select: {id: true},
          });
          if (existingEmp) throw new ConflictException();
        }

        const rawToken = generateInvitationToken();
        const tokenHash = hashOpaqueToken(rawToken);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 7 * 86400_000);
        const invitationId = randomUUID();

        await tx.businessInvitation.create({
          data: {
            id: invitationId,
            businessId,
            inviteeContactKind: contact.kind,
            inviteeContactNormalized: contact.normalized,
            inviteeAccountId: matchedContact?.accountId ?? null,
            invitedBy: actor.accountId,
            tokenHash,
            proposedAssignments: assignments as unknown as Prisma.InputJsonValue,
            status: 'PENDING',
            expiresAt,
          },
        });

        await tx.employeeRoleHistory.create({
          data: {
            id: randomUUID(),
            businessId,
            branchId: assignments.length === 1 ? assignments[0].branchId : null,
            actorId: actor.accountId,
            action: 'INVITED',
            newPosition: assignments.map((a) => a.position).join(','),
            reason: `Gửi lời mời tham gia doanh nghiệp (${maskContact(contact.kind, contact.normalized)})`,
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_invitation',
          resourceId: invitationId,
          action: 'EMPLOYEE_INVITED',
          // Never store raw invitation token in audit logs.
          detail: {businessId, contactKind: contact.kind, assignmentCount: assignments.length, expiresAt: expiresAt.toISOString()},
        });

        return {
          id: invitationId,
          businessId,
          inviteeContactMasked: maskContact(contact.kind, contact.normalized),
          proposedAssignments: assignments,
          status: 'PENDING',
          expiresAt,
          // Synthetic local dev only: allows E2E/integration flow without external email provider.
          ...(process.env.BONBON_SYNTHETIC_ONLY === 'true' && process.env.NODE_ENV !== 'production'
            ? {devInviteToken: rawToken}
            : {}),
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async respondInvitation(
    actor: Actor,
    invitationId: string,
    token: string,
    decision: 'ACCEPT' | 'DECLINE',
    correlationId: string,
  ) {
    const tokenHash = hashOpaqueToken(token);
    return this.db.$transaction(async (tx) => {
      const invitation = await tx.businessInvitation.findUnique({where: {id: invitationId}});
      if (!invitation) throw new NotFoundException();
      await lockBusiness(tx, invitation.businessId);

      if (invitation.tokenHash !== tokenHash) throw new ForbiddenException();

      const now = new Date();
      if (invitation.status !== 'PENDING') throw new ConflictException();
      if (invitation.expiresAt <= now) {
        await tx.businessInvitation.update({
          where: {id: invitationId},
          data: {status: 'EXPIRED', respondedAt: now},
        });
        throw new ConflictException();
      }

      // Invitee MUST own the verified matching contact (prevents forged acceptance).
      const verifiedMatch = await tx.verifiedContact.findFirst({
        where: {
          accountId: actor.accountId,
          kind: invitation.inviteeContactKind,
          normalized: invitation.inviteeContactNormalized,
          verifiedAt: {not: null},
        },
        select: {id: true},
      });
      if (!verifiedMatch) throw new ForbiddenException();

      if (decision === 'DECLINE') {
        await tx.businessInvitation.update({
          where: {id: invitationId},
          data: {status: 'DECLINED', inviteeAccountId: actor.accountId, respondedAt: now},
        });
        await tx.employeeRoleHistory.create({
          data: {
            id: randomUUID(),
            businessId: invitation.businessId,
            actorId: actor.accountId,
            action: 'INVITE_DECLINED',
            reason: 'Người được mời từ chối tham gia doanh nghiệp',
          },
        });
        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'business_invitation',
          resourceId: invitationId,
          action: 'EMPLOYEE_INVITE_DECLINED',
          detail: {businessId: invitation.businessId},
        });
        return {id: invitationId, status: 'DECLINED'};
      }

      const business = await tx.business.findUniqueOrThrow({where: {id: invitation.businessId}});
      if (business.verificationStatus !== 'APPROVED') throw new ForbiddenException();

      const proposed = (invitation.proposedAssignments as unknown as ProposedAssignment[]) ?? [];
      if (!Array.isArray(proposed) || proposed.length === 0) throw new BadRequestException();
      if (proposed.some((p) => (p.position as string) === 'OWNER')) throw new ForbiddenException();

      let employee = await tx.businessEmployee.findUnique({
        where: {businessId_accountId: {businessId: invitation.businessId, accountId: actor.accountId}},
      });
      if (!employee) {
        employee = await tx.businessEmployee.create({
          data: {
            id: randomUUID(),
            businessId: invitation.businessId,
            accountId: actor.accountId,
            status: 'ACTIVE',
            isOwner: false,
            joinedAt: now,
          },
        });
      } else if (employee.status !== 'ACTIVE') {
        employee = await tx.businessEmployee.update({
          where: {id: employee.id},
          data: {status: 'ACTIVE', suspendedAt: null, revokedAt: null},
        });
      }

      for (const item of proposed) {
        const branch = await tx.businessBranch.findFirst({
          where: {id: item.branchId, businessId: invitation.businessId, status: 'ACTIVE'},
          select: {id: true},
        });
        if (!branch) throw new ConflictException();

        const exists = await tx.branchEmployeeAssignment.findFirst({
          where: {
            employeeId: employee.id,
            branchId: item.branchId,
            position: item.position,
            status: 'ACTIVE',
            revokedAt: null,
          },
        });
        if (!exists) {
          await tx.branchEmployeeAssignment.create({
            data: {
              id: randomUUID(),
              businessId: invitation.businessId,
              employeeId: employee.id,
              branchId: item.branchId,
              position: item.position,
              status: 'ACTIVE',
              grantedBy: invitation.invitedBy,
              effectiveAt: now,
            },
          });
          await tx.roleGrant.create({
            data: {
              id: randomUUID(),
              accountId: actor.accountId,
              role: 'BUSINESS_STAFF',
              profile: item.position,
              scopeId: business.providerId,
              branchId: item.branchId,
              grantedBy: invitation.invitedBy,
              effectiveAt: now,
            },
          });
          await tx.employeeRoleHistory.create({
            data: {
              id: randomUUID(),
              businessId: invitation.businessId,
              employeeId: employee.id,
              branchId: item.branchId,
              actorId: actor.accountId,
              action: 'POSITION_ASSIGNED',
              newPosition: item.position,
              reason: 'Kích hoạt vai trò sau khi chấp nhận lời mời',
            },
          });
        }
      }

      await tx.businessInvitation.update({
        where: {id: invitationId},
        data: {status: 'ACCEPTED', inviteeAccountId: actor.accountId, respondedAt: now},
      });

      await tx.employeeRoleHistory.create({
        data: {
          id: randomUUID(),
          businessId: invitation.businessId,
          employeeId: employee.id,
          actorId: actor.accountId,
          action: 'INVITE_ACCEPTED',
          reason: 'Người được mời chấp nhận tham gia doanh nghiệp',
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_invitation',
        resourceId: invitationId,
        action: 'EMPLOYEE_INVITE_ACCEPTED',
        detail: {businessId: invitation.businessId, employeeId: employee.id, assignedCount: proposed.length},
      });

      return {id: invitationId, status: 'ACCEPTED', employeeId: employee.id};
    });
  }

  async assignBranchPosition(
    actor: Actor,
    businessId: string,
    employeeId: string,
    body: AssignBranchPositionDto,
    correlationId: string,
  ) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockBusiness(tx, businessId);
        const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {
          requireVerified: true,
          client: tx,
        });

        const employee = await tx.businessEmployee.findFirst({where: {id: employeeId, businessId}});
        if (!employee || employee.status !== 'ACTIVE') throw new NotFoundException();

        // Prevent self-promotion.
        if (employee.accountId === actor.accountId) {
          throw new ForbiddenException();
        }

        // MANAGER cannot modify an OWNER or assign OWNER/MANAGER.
        this.assertCanGrantAtBranch(ctx, body.branchId, body.position, employee.isOwner);

        const branch = await tx.businessBranch.findFirst({
          where: {id: body.branchId, businessId, status: 'ACTIVE'},
          select: {id: true},
        });
        if (!branch) throw new NotFoundException();

        const now = new Date();
        const assignmentId = randomUUID();
        const assignment = await tx.branchEmployeeAssignment.create({
          data: {
            id: assignmentId,
            businessId,
            employeeId,
            branchId: body.branchId,
            position: body.position,
            status: 'ACTIVE',
            grantedBy: actor.accountId,
            effectiveAt: now,
          },
        });

        await tx.roleGrant.create({
          data: {
            id: randomUUID(),
            accountId: employee.accountId,
            role: body.position === 'OWNER' ? 'BUSINESS_OWNER' : 'BUSINESS_STAFF',
            profile: body.position === 'OWNER' ? null : body.position,
            scopeId: ctx.business.providerId,
            branchId: body.position === 'OWNER' ? null : body.branchId,
            grantedBy: actor.accountId,
            effectiveAt: now,
          },
        });

        await tx.employeeRoleHistory.create({
          data: {
            id: randomUUID(),
            businessId,
            employeeId,
            branchId: body.branchId,
            actorId: actor.accountId,
            action: 'POSITION_ASSIGNED',
            newPosition: body.position,
            reason: body.reason ?? 'Cấp vai trò theo chi nhánh',
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'branch_employee_assignment',
          resourceId: assignmentId,
          action: 'EMPLOYEE_POSITION_ASSIGNED',
          detail: {businessId, employeeId, branchId: body.branchId, position: body.position},
        });

        return assignment;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async changeAssignmentPosition(
    actor: Actor,
    businessId: string,
    employeeId: string,
    assignmentId: string,
    body: ChangeAssignmentPositionDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {
        requireVerified: true,
        client: tx,
      });

      const employee = await tx.businessEmployee.findFirst({where: {id: employeeId, businessId}});
      if (!employee) throw new NotFoundException();
      if (employee.accountId === actor.accountId) throw new ForbiddenException();

      const current = await tx.branchEmployeeAssignment.findFirst({
        where: {id: assignmentId, businessId, employeeId, status: 'ACTIVE', revokedAt: null},
      });
      if (!current) throw new NotFoundException();

      // Actor must be allowed to manage both old and new position at that branch.
      this.assertCanGrantAtBranch(ctx, current.branchId, current.position as BusinessPosition, employee.isOwner);
      this.assertCanGrantAtBranch(ctx, current.branchId, body.position, employee.isOwner);

      if (current.position === body.position) return current;

      const now = new Date();
      // Revoke old assignment + old role_grant immediately.
      await tx.branchEmployeeAssignment.update({
        where: {id: assignmentId},
        data: {status: 'REVOKED', revokedAt: now},
      });
      await tx.roleGrant.updateMany({
        where: {
          accountId: employee.accountId,
          scopeId: ctx.business.providerId,
          branchId: current.branchId,
          profile: current.position,
          revokedAt: null,
        },
        data: {revokedAt: now},
      });

      const nextId = randomUUID();
      const updated = await tx.branchEmployeeAssignment.create({
        data: {
          id: nextId,
          businessId,
          employeeId,
          branchId: current.branchId,
          position: body.position,
          status: 'ACTIVE',
          grantedBy: actor.accountId,
          effectiveAt: now,
        },
      });
      await tx.roleGrant.create({
        data: {
          id: randomUUID(),
          accountId: employee.accountId,
          role: body.position === 'OWNER' ? 'BUSINESS_OWNER' : 'BUSINESS_STAFF',
          profile: body.position === 'OWNER' ? null : body.position,
          scopeId: ctx.business.providerId,
          branchId: body.position === 'OWNER' ? null : current.branchId,
          grantedBy: actor.accountId,
          effectiveAt: now,
        },
      });

      await tx.employeeRoleHistory.create({
        data: {
          id: randomUUID(),
          businessId,
          employeeId,
          branchId: current.branchId,
          actorId: actor.accountId,
          action: 'POSITION_CHANGED',
          previousPosition: current.position,
          newPosition: body.position,
          reason: body.reason,
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'branch_employee_assignment',
        resourceId: nextId,
        action: 'EMPLOYEE_POSITION_CHANGED',
        detail: {
          businessId,
          employeeId,
          branchId: current.branchId,
          previousPosition: current.position,
          newPosition: body.position,
          reason: body.reason,
        },
      });

      return updated;
    });
  }

  async revokeAssignment(
    actor: Actor,
    businessId: string,
    employeeId: string,
    assignmentId: string,
    body: EmployeeActionReasonDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {
        requireVerified: true,
        client: tx,
      });

      const employee = await tx.businessEmployee.findFirst({where: {id: employeeId, businessId}});
      if (!employee) throw new NotFoundException();

      const current = await tx.branchEmployeeAssignment.findFirst({
        where: {id: assignmentId, businessId, employeeId, revokedAt: null},
      });
      if (!current) throw new NotFoundException();

      this.assertCanGrantAtBranch(ctx, current.branchId, current.position as BusinessPosition, employee.isOwner);

      const now = new Date();
      const updated = await tx.branchEmployeeAssignment.update({
        where: {id: assignmentId},
        data: {status: 'REVOKED', revokedAt: now},
      });

      await tx.roleGrant.updateMany({
        where: {
          accountId: employee.accountId,
          scopeId: ctx.business.providerId,
          branchId: current.branchId,
          profile: current.position,
          revokedAt: null,
        },
        data: {revokedAt: now},
      });

      await tx.employeeRoleHistory.create({
        data: {
          id: randomUUID(),
          businessId,
          employeeId,
          branchId: current.branchId,
          actorId: actor.accountId,
          action: 'POSITION_REVOKED',
          previousPosition: current.position,
          reason: body.reason,
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'branch_employee_assignment',
        resourceId: assignmentId,
        action: 'EMPLOYEE_POSITION_REVOKED',
        detail: {businessId, employeeId, branchId: current.branchId, position: current.position, reason: body.reason},
      });

      return updated;
    });
  }

  async updateEmployeeStatus(
    actor: Actor,
    businessId: string,
    employeeId: string,
    target: 'SUSPENDED' | 'REVOKED' | 'ACTIVE',
    body: EmployeeActionReasonDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      const ctx = await this.access.requireBusinessCapability(actor.accountId, businessId, 'employee:manage_business', {
        requireVerified: true,
        client: tx,
      });

      const employee = await tx.businessEmployee.findFirst({where: {id: employeeId, businessId}});
      if (!employee) throw new NotFoundException();

      // Guard last OWNER: never suspend or revoke the last active OWNER of the business.
      if (employee.isOwner && target !== 'ACTIVE') {
        const activeOwners = await tx.businessEmployee.count({
          where: {businessId, isOwner: true, status: 'ACTIVE', revokedAt: null},
        });
        if (activeOwners <= 1) {
          throw new ConflictException();
        }
      }

      const now = new Date();
      const updated = await tx.businessEmployee.update({
        where: {id: employeeId},
        data: {
          status: target,
          suspendedAt: target === 'SUSPENDED' ? now : null,
          revokedAt: target === 'REVOKED' ? now : null,
        },
      });

      if (target !== 'ACTIVE') {
        await tx.branchEmployeeAssignment.updateMany({
          where: {businessId, employeeId, status: 'ACTIVE', revokedAt: null},
          data: {status: target, revokedAt: target === 'REVOKED' ? now : null},
        });
        await tx.roleGrant.updateMany({
          where: {accountId: employee.accountId, scopeId: ctx.business.providerId, revokedAt: null},
          data: {revokedAt: now},
        });
      }

      const action =
        target === 'SUSPENDED'
          ? 'EMPLOYEE_SUSPENDED'
          : target === 'REVOKED'
            ? 'EMPLOYEE_REVOKED'
            : 'EMPLOYEE_REACTIVATED';

      await tx.employeeRoleHistory.create({
        data: {
          id: randomUUID(),
          businessId,
          employeeId,
          actorId: actor.accountId,
          action,
          reason: body.reason,
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_employee',
        resourceId: employeeId,
        action,
        detail: {businessId, targetStatus: target, reason: body.reason},
      });

      return updated;
    });
  }

  async setOwnerFlag(
    actor: Actor,
    businessId: string,
    employeeId: string,
    body: SetOwnerFlagDto,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockBusiness(tx, businessId);
      const ctx = await this.access.requireBusinessCapability(actor.accountId, businessId, 'employee:grant_owner', {
        requireVerified: true,
        client: tx,
      });

      const employee = await tx.businessEmployee.findFirst({where: {id: employeeId, businessId}});
      if (!employee || employee.status !== 'ACTIVE') throw new NotFoundException();

      if (!body.isOwner && employee.isOwner) {
        const activeOwners = await tx.businessEmployee.count({
          where: {businessId, isOwner: true, status: 'ACTIVE', revokedAt: null},
        });
        if (activeOwners <= 1) throw new ConflictException();
      }

      if (employee.isOwner === body.isOwner) return employee;

      const now = new Date();
      const updated = await tx.businessEmployee.update({
        where: {id: employeeId},
        data: {isOwner: body.isOwner},
      });

      if (body.isOwner) {
        await tx.roleGrant.create({
          data: {
            id: randomUUID(),
            accountId: employee.accountId,
            role: 'BUSINESS_OWNER',
            scopeId: ctx.business.providerId,
            branchId: null,
            profile: null,
            grantedBy: actor.accountId,
            effectiveAt: now,
          },
        });
      } else {
        await tx.roleGrant.updateMany({
          where: {accountId: employee.accountId, role: 'BUSINESS_OWNER', scopeId: ctx.business.providerId, revokedAt: null},
          data: {revokedAt: now},
        });
      }

      await tx.employeeRoleHistory.create({
        data: {
          id: randomUUID(),
          businessId,
          employeeId,
          actorId: actor.accountId,
          action: body.isOwner ? 'OWNER_GRANTED' : 'OWNER_REVOKED',
          previousPosition: employee.isOwner ? 'OWNER' : null,
          newPosition: body.isOwner ? 'OWNER' : null,
          reason: body.reason,
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'business_employee',
        resourceId: employeeId,
        action: body.isOwner ? 'EMPLOYEE_OWNER_GRANTED' : 'EMPLOYEE_OWNER_REVOKED',
        detail: {businessId, isOwner: body.isOwner, reason: body.reason},
      });

      return updated;
    });
  }

  async checkBranchPermission(
    actor: Actor,
    businessId: string,
    branchId: string,
    capability: BusinessCapability,
  ) {
    try {
      await this.access.requireBusinessCapability(actor.accountId, businessId, capability, {
        branchId,
        requireVerified: true,
      });
      return {allowed: true, businessId, branchId, capability};
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return {allowed: false, businessId, branchId, capability};
      }
      throw error;
    }
  }

  private assertCanGrantAtBranch(
    ctx: ResolvedBusinessContext,
    branchId: string,
    targetPosition: BusinessPosition,
    targetEmployeeIsOwner = false,
  ) {
    if (ctx.employee.isOwner) return;
    if (targetEmployeeIsOwner) throw new ForbiddenException();

    const actorBranchPositions = ctx.assignments
      .filter((a) => a.branchId === branchId && canPositionPerform(a.position, 'employee:manage_branch'))
      .map((a) => a.position);

    const allowed = actorBranchPositions.some((pos) => canAssignPosition(false, pos, targetPosition));
    if (!allowed) throw new ForbiddenException();
  }
}
