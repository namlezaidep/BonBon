import {ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma, VehicleIncident} from '@prisma/client';
import {BUSINESS_POSITIONS, type BusinessCapability, canPositionPerform} from '@bonbon/shared';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import type {Actor} from '../auth/access.guard';
import {lockBookingVehicle} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {RolesService} from '../roles/roles.module';
import {VehicleAccess} from '../vehicles/vehicle-access';
import type {IncidentRole} from './incident-state';

type Scope = Pick<VehicleIncident, 'providerId' | 'branchId' | 'vehicleId'> & {customerId?: string | null; reporterId?: string};
const positionsFor = (capability: BusinessCapability) => BUSINESS_POSITIONS.filter((p) => canPositionPerform(p, capability));

@Injectable()
export class IncidentAccess {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly vehicles: VehicleAccess,
    private readonly audit: AuditService,
  ) {}

  /** Read-mode scope check: a suspended provider must still be able to report a safety problem. */
  async providerCan(client: Prisma.TransactionClient, actor: Actor, scope: Scope, capability: BusinessCapability) {
    try {
      await this.vehicles.providerScope(client, actor, scope.providerId, scope.branchId, capability);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException || error instanceof NotFoundException) return false;
      throw error;
    }
  }

  /**
   * The narrowest relationship wins: a staff member who rented the car or works for the provider
   * is treated as that party and never as an independent handler.
   */
  async role(client: Prisma.TransactionClient, actor: Actor, scope: Scope): Promise<IncidentRole | null> {
    if (scope.customerId && scope.customerId === actor.accountId) return 'CUSTOMER';
    if (await this.providerCan(client, actor, scope, 'incident:read')) return 'PROVIDER';
    if (scope.reporterId === actor.accountId && await this.providerCan(client, actor, scope, 'incident:report')) return 'PROVIDER';
    return this.internalRole(client, actor);
  }

  async internalRole(client: Prisma.TransactionClient, actor: Actor): Promise<IncidentRole | null> {
    if (await this.roles.isInternalControl(actor.accountId, client)) return 'INTERNAL_CONTROL';
    const roles = await this.roles.globalRoles(actor.accountId, client);
    if (roles.includes('STAFF') || roles.includes('ADMIN')) return 'STAFF';
    return roles.includes('FINANCE') ? 'FINANCE' : null;
  }

  /** Same rules as role(), resolved to the incident's own provider and branch. */
  async providerWhere(accountId: string): Promise<Prisma.VehicleIncidentWhereInput> {
    const now = new Date();
    const branchesWith = (capability: BusinessCapability) => this.db.branchEmployeeAssignment.findMany({
      where: {position: {in: positionsFor(capability)}, status: 'ACTIVE', revokedAt: null, effectiveAt: {lte: now},
        OR: [{expiresAt: null}, {expiresAt: {gt: now}}], employee: {accountId, status: 'ACTIVE', revokedAt: null}},
      select: {branchId: true},
    }).then((rows) => rows.map((row) => row.branchId));
    const [hosts, owned, readable, reportable] = await Promise.all([
      this.db.c2CHost.findMany({where: {accountId}, select: {providerId: true}}),
      this.db.businessEmployee.findMany({where: {accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}, select: {businessId: true}}),
      branchesWith('incident:read'),
      branchesWith('incident:report'),
    ]);
    return {OR: [
      {branchId: null, providerId: {in: hosts.map((row) => row.providerId)}},
      {businessId: {in: owned.map((row) => row.businessId)}},
      {branchId: {in: readable}},
      {reporterId: accountId, branchId: {in: reportable}},
    ]};
  }

  async find(actor: Actor, id: string, client: Prisma.TransactionClient = this.db) {
    const incident = await client.vehicleIncident.findUnique({where: {id}});
    const role = incident && await this.role(client, actor, incident);
    // Outsiders cannot tell a foreign incident from a missing one.
    if (!incident || !role) throw new NotFoundException();
    return {incident, role};
  }

  /** Locks vehicle, then incident, then re-reads scope so every write decides on current state. */
  async lock(tx: Prisma.TransactionClient, actor: Actor, id: string) {
    const seed = await tx.vehicleIncident.findUnique({where: {id}, select: {vehicleId: true}});
    if (!seed) throw new NotFoundException();
    await lockBookingVehicle(tx, seed.vehicleId);
    await tx.$queryRaw`SELECT id FROM vehicle_incident WHERE id=${id}::uuid FOR UPDATE`;
    return this.find(actor, id, tx);
  }

  async lockAsStaff(tx: Prisma.TransactionClient, actor: Actor, id: string) {
    const {incident, role} = await this.lock(tx, actor, id);
    if (role !== 'STAFF') throw new ForbiddenException();
    await this.independent(tx, actor, incident.vehicleId);
    return incident;
  }

  async independent(tx: Prisma.TransactionClient, actor: Actor, vehicleId: string) {
    await this.vehicles.independentStaff(tx, actor, await tx.vehicle.findUniqueOrThrow({where: {id: vehicleId}}));
  }

  staffAccounts(tx: Prisma.TransactionClient, roles: string[]) {
    const now = new Date();
    return tx.roleGrant.findMany({
      where: {role: {in: roles}, profile: null, scopeId: null, branchId: null, effectiveAt: {lte: now}, revokedAt: null,
        OR: [{expiresAt: null}, {expiresAt: {gt: now}}], account: {status: 'ACTIVE'}},
      select: {accountId: true}, distinct: ['accountId'],
    }).then((rows) => rows.map((row) => row.accountId));
  }

  async providerAccounts(tx: Prisma.TransactionClient, scope: Scope) {
    const now = new Date();
    const provider = await tx.provider.findUniqueOrThrow({where: {id: scope.providerId}, include: {c2cHost: true, business: true}});
    if (provider.c2cHost) return [provider.c2cHost.accountId];
    const employees = await tx.businessEmployee.findMany({
      where: {businessId: provider.business?.id, status: 'ACTIVE', revokedAt: null, account: {status: 'ACTIVE'}, OR: [
        {isOwner: true},
        {assignments: {some: {branchId: scope.branchId ?? undefined, position: {in: positionsFor('incident:read')}, status: 'ACTIVE',
          revokedAt: null, effectiveAt: {lte: now}, OR: [{expiresAt: null}, {expiresAt: {gt: now}}]}}},
      ]},
      select: {accountId: true},
    });
    return employees.map((row) => row.accountId);
  }

  /** One append-only case event plus the platform audit row. */
  async record(tx: Prisma.TransactionClient, input: {
    incidentId: string; action: string; actorId?: string; role: IncidentRole | 'SYSTEM'; correlationId: string;
    from?: string; to?: string; reason?: string; audience?: 'ALL' | 'PROVIDER' | 'INTERNAL'; detail?: Prisma.InputJsonObject;
  }) {
    await tx.incidentEvent.create({data: {
      id: randomUUID(), incidentId: input.incidentId, action: input.action, fromStatus: input.from, toStatus: input.to,
      actorId: input.actorId, actorRole: input.role, audience: input.audience ?? 'INTERNAL', reason: input.reason,
      detail: input.detail ?? {}, correlationId: input.correlationId,
    }});
    await this.audit.record(tx, {
      actorId: input.actorId, correlationId: input.correlationId, resourceType: 'vehicle_incident', resourceId: input.incidentId,
      action: 'INCIDENT_' + input.action, detail: {...(input.from ? {from: input.from, to: input.to} : {}), ...input.detail},
    });
  }
}
