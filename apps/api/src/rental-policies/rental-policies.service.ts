import {BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma, RentalPolicy, RentalPolicyVersion} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import type {Actor} from '../auth/access.guard';
import {PrismaService} from '../database/prisma.module';
import {isUniqueViolation} from '../providers/provider-common';
import {RolesService} from '../roles/roles.module';
import {SearchService} from '../search/search.service';
import {VehicleAccess} from '../vehicles/vehicle-access';
import type {EditPolicyDto, PolicyDraftDto, ReviewPolicyDto} from './policy.dto';
import {approvalRequirement, operationalClauses, type PolicyCategory} from './policy-rules';

const newest = {version:'desc'} as const;
const reviewStates = ['DRAFT','PENDING_APPROVAL','ACTIVE'];

function text(raw: string, minimum = 3) {
  const value = raw.trim();
  if (value.length < minimum) throw new BadRequestException();
  return value;
}

function current(at: Date): Prisma.RentalPolicyVersionWhereInput {
  return {status:'ACTIVE',effectiveAt:{lte:at},OR:[{expiresAt:null},{expiresAt:{gt:at}}]};
}

function internal(version: RentalPolicyVersion, category: string) {
  return {...version, approvalRequirement:approvalRequirement(category as PolicyCategory,version.content)};
}

@Injectable()
export class RentalPoliciesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: VehicleAccess,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly search: SearchService,
  ) {}

  private async scopedVehicle(tx: Prisma.TransactionClient, actor: Actor, vehicleId: string, write: boolean) {
    if (write) await tx.$queryRaw`SELECT id FROM vehicle WHERE id=${vehicleId}::uuid FOR UPDATE`;
    const vehicle = await tx.vehicle.findUnique({where:{id:vehicleId}});
    if (!vehicle) throw new NotFoundException();
    await this.access.providerScope(tx,actor,vehicle.providerId,vehicle.branchId,'vehicle:manage_policy',write);
    if (write && vehicle.listingStatus==='ARCHIVED') throw new ConflictException();
    return vehicle;
  }

  private async requireRole(tx: Prisma.TransactionClient, actor: Actor, role: 'ADMIN' | 'STAFF') {
    if (!(await this.roles.globalRoles(actor.accountId,tx)).includes(role)) throw new ForbiddenException();
  }

  private async log(tx: Prisma.TransactionClient, actor: Actor, correlationId: string,
    version: RentalPolicyVersion, action: string, reason?: string) {
    await this.audit.record(tx,{actorId:actor.accountId,correlationId,resourceType:'rental_policy',
      resourceId:version.policyId,action:'POLICY_'+action,
      detail:{version:version.version,versionId:version.id,status:version.status,...(reason?{reason}:{})},
    });
  }

  async create(actor: Actor, vehicleId: string | null, body: PolicyDraftDto, correlationId: string) {
    try {
      return await this.db.$transaction(async tx=>{
        const vehicle=vehicleId?await this.scopedVehicle(tx,actor,vehicleId,true):null;
        if (!vehicle) await this.requireRole(tx,actor,'ADMIN');
        const policy=await tx.rentalPolicy.create({data:{
          id:randomUUID(),vehicleId,providerId:vehicle?.providerId??null,category:body.category,createdById:actor.accountId,
        }});
        const version=await this.newDraft(tx,policy,actor,1,body.content);
        await this.log(tx,actor,correlationId,version,'CREATED');
        return {...policy,versions:[internal(version,policy.category)]};
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  private newDraft(tx: Prisma.TransactionClient, policy: RentalPolicy, actor: Actor, version: number, content: string) {
    return tx.rentalPolicyVersion.create({data:{
      id:randomUUID(),policyId:policy.id,content:text(content),version,status:'DRAFT',
      authorId:actor.accountId,updatedById:actor.accountId,
    }});
  }

  private async lock(tx: Prisma.TransactionClient, id: string, version: number) {
    await tx.$queryRaw`SELECT id FROM rental_policy WHERE id=${id}::uuid FOR UPDATE`;
    const policy=await tx.rentalPolicy.findUnique({where:{id},include:{versions:{orderBy:newest,take:1}}});
    if (!policy) throw new NotFoundException();
    const latest=policy.versions[0];
    if (!latest || latest.version!==version) throw new ConflictException();
    return {policy,latest};
  }

  private async changeStatus(tx: Prisma.TransactionClient, id: string, actor: Actor, status: string) {
    return tx.rentalPolicyVersion.update({where:{id},data:{status,updatedById:actor.accountId}});
  }

  private async authorizeEdit(tx: Prisma.TransactionClient, actor: Actor, policy: RentalPolicy) {
    if (!policy.vehicleId) return this.requireRole(tx,actor,'ADMIN');
    const vehicle=await this.scopedVehicle(tx,actor,policy.vehicleId,true);
    if (vehicle.providerId!==policy.providerId) throw new ForbiddenException();
  }

  async edit(actor: Actor, id: string, body: EditPolicyDto, correlationId: string) {
    return this.db.$transaction(async tx=>{
      const {policy,latest}=await this.lock(tx,id,body.version);
      await this.authorizeEdit(tx,actor,policy);
      if (latest.status==='PENDING_APPROVAL') throw new ConflictException();
      if (latest.status==='DRAFT') {
        const old=await this.changeStatus(tx,latest.id,actor,'INACTIVE');
        await this.log(tx,actor,correlationId,old,'DRAFT_REPLACED');
      }
      const draft=await this.newDraft(tx,policy,actor,latest.version+1,body.content);
      await this.log(tx,actor,correlationId,draft,'DRAFT_CREATED');
      return internal(draft,policy.category);
    });
  }

  async submit(actor: Actor, id: string, version: number, correlationId: string) {
    return this.db.$transaction(async tx=>{
      const {policy,latest}=await this.lock(tx,id,version);
      await this.authorizeEdit(tx,actor,policy);
      if (latest.status!=='DRAFT') throw new ConflictException();
      const pending=await this.changeStatus(tx,latest.id,actor,'PENDING_APPROVAL');
      await this.log(tx,actor,correlationId,pending,'SUBMITTED');
      return internal(pending,policy.category);
    });
  }

  async retire(actor: Actor, id: string, version: number, correlationId: string) {
    return this.db.$transaction(async tx=>{
      const {policy}=await this.lock(tx,id,version);
      await this.authorizeEdit(tx,actor,policy);
      const versions=await tx.rentalPolicyVersion.findMany({where:{policyId:id,status:{in:reviewStates}}});
      for (const item of versions) {
        const retired=await this.changeStatus(tx,item.id,actor,'INACTIVE');
        await this.log(tx,actor,correlationId,retired,'RETIRED');
      }
      return {id,retired:versions.length};
    });
  }

  async review(actor: Actor, id: string, body: ReviewPolicyDto, correlationId: string) {
    return this.db.$transaction(async tx=>{
      // Serialize precedence checks across the platform and vehicle scopes.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(704071)`;
      const {policy,latest}=await this.lock(tx,id,body.version);
      await this.requireRole(tx,actor,policy.vehicleId?'STAFF':'ADMIN');
      if (policy.createdById===actor.accountId || latest.authorId===actor.accountId) throw new ForbiddenException();
      if (policy.vehicleId) {
        const vehicle=await tx.vehicle.findUniqueOrThrow({where:{id:policy.vehicleId}});
        await this.access.independentStaff(tx,actor,vehicle);
        if (vehicle.providerId!==policy.providerId || vehicle.listingStatus==='ARCHIVED') throw new ConflictException();
      }
      if (latest.status!=='PENDING_APPROVAL') throw new ConflictException();
      const reason=text(body.reason);
      if (body.action==='REJECT') {
        const rejected=await this.changeStatus(tx,latest.id,actor,'REJECTED');
        await this.log(tx,actor,correlationId,rejected,'REJECTED',reason);
        return internal(rejected,policy.category);
      }
      if (approvalRequirement(policy.category as PolicyCategory,latest.content)) throw new ConflictException();
      const now=new Date();
      if (policy.vehicleId && await tx.rentalPolicyVersion.findFirst({
        where:{...current(now),policy:{vehicleId:null,category:policy.category}},select:{id:true},
      })) throw new ConflictException();
      const expiresAt=body.expiresAt?new Date(body.expiresAt):null;
      if (expiresAt && (!/T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(body.expiresAt!) || expiresAt<=now)) throw new BadRequestException();
      const previous=await tx.rentalPolicyVersion.findFirst({where:{policyId:id,status:'ACTIVE'}});
      if (previous) {
        const retired=await this.changeStatus(tx,previous.id,actor,'INACTIVE');
        await this.log(tx,actor,correlationId,retired,'SUPERSEDED');
      }
      const active=await tx.rentalPolicyVersion.update({where:{id:latest.id},data:{
        status:'ACTIVE',updatedById:actor.accountId,effectiveAt:now,expiresAt,
      }});
      await this.log(tx,actor,correlationId,active,'APPROVED',reason);
      return internal(active,policy.category);
    });
  }

  async management(actor: Actor, vehicleId: string) {
    const vehicle=await this.scopedVehicle(this.db,actor,vehicleId,false);
    const policies=await this.db.rentalPolicy.findMany({
      where:{vehicleId,providerId:vehicle.providerId},orderBy:{category:'asc'},
      include:{versions:{orderBy:newest,take:50}},
    });
    return {policies:policies.map(policy=>({...policy,versions:policy.versions.map(v=>internal(v,policy.category))})),
      options:operationalClauses};
  }

  async queue(actor: Actor) {
    const roles=await this.roles.globalRoles(actor.accountId);
    const scopes: Prisma.RentalPolicyWhereInput[]=[];
    if (roles.includes('ADMIN')) scopes.push({vehicleId:null});
    if (roles.includes('STAFF')) scopes.push({vehicleId:{not:null}});
    if (!scopes.length) throw new ForbiddenException();
    const versions=await this.db.rentalPolicyVersion.findMany({
      where:{OR:[{status:'PENDING_APPROVAL'}, ...(roles.includes('ADMIN')?[{policy:{vehicleId:null}}]:[])],
        policy:{OR:scopes}},
      include:{policy:true},orderBy:{updatedAt:'desc'},take:100,
    });
    return {versions:versions.map(v=>({...internal(v,v.policy.category),policy:v.policy})),
      options:operationalClauses,canManagePlatform:roles.includes('ADMIN')};
  }

  async applicable(tx: Prisma.TransactionClient, vehicleId: string, providerId: string, at: Date) {
    const rows=await tx.rentalPolicyVersion.findMany({
      where:{...current(at),policy:{OR:[{vehicleId:null},{vehicleId,providerId}]}},
      include:{policy:{select:{category:true,vehicleId:true}}},orderBy:{policy:{category:'asc'}},
    });
    const platform=new Set(rows.filter(row=>row.policy.vehicleId===null).map(row=>row.policy.category));
    return rows.filter(row=>!row.policy.vehicleId || !platform.has(row.policy.category)).map(row=>({
      policyId:row.policyId,policyVersionId:row.id,version:row.version,category:row.policy.category,content:row.content,
      source:row.policy.vehicleId?'PROVIDER':'PLATFORM',effectiveAt:row.effectiveAt,expiresAt:row.expiresAt,
    }));
  }

  async publicPolicies(vehicleId: string) {
    return this.db.$transaction(async tx=>{
      const source=await this.search.priceSource(vehicleId,tx);
      return this.applicable(tx,vehicleId,source.providerId,source.at);
    },{isolationLevel:'RepeatableRead'});
  }
}
