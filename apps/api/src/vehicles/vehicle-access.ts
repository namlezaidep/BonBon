import {ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma,Vehicle} from '@prisma/client';
import type {BusinessCapability} from '@bonbon/shared';
import type {Actor} from '../auth/access.guard';
import {lockBusiness,lockHost,ProviderAccessService} from '../providers/provider-common';

@Injectable()
export class VehicleAccess {
  constructor(private readonly providers:ProviderAccessService) {}

  async providerScope(tx:Prisma.TransactionClient,actor:Actor,providerId:string,branchId:string|null,capability:BusinessCapability, write=false) {
    const provider=await tx.provider.findUnique({
      where:{id:providerId},include:{c2cHost:true,business:true,ownerAccount:{select:{status:true}}},
    });
    if (!provider) throw new NotFoundException();
    if (write) {
      if (provider.business) await lockBusiness(tx,provider.business.id);
      if (provider.c2cHost) await lockHost(tx,provider.c2cHost.id);
    }
    const ready=write ? await tx.provider.findUniqueOrThrow({
      where:{id:providerId},include:{c2cHost:true,business:true,ownerAccount:{select:{status:true}}},
    }) : provider;
    const verifyCurrent=write&&(capability==='vehicle:manage_price'||capability==='vehicle:manage_policy');
    if (ready.type==='C2C' && ready.c2cHost?.accountId===actor.accountId && !branchId) {
      if (write && (ready.status!=='APPROVED'||ready.ownerAccount.status!=='ACTIVE'||ready.c2cHost.verificationStatus!=='APPROVED'||ready.c2cHost.registrationStatus!=='APPROVED')) {
        throw new ForbiddenException();
      }
      if (verifyCurrent) {
        const version=await tx.hostVerification.findFirst({where:{hostId:ready.c2cHost.id},orderBy:{version:'desc'}});
        if (!version||version.status!=='APPROVED'||(version.expiresAt&&version.expiresAt<=new Date())) throw new ForbiddenException();
      }
      return {providerType:'C2C',businessId:null,branchId:null} as const;
    }
    if (!ready.business || !branchId) throw new ForbiddenException();
    const branch=await tx.businessBranch.findFirst({where:{id:branchId,businessId:ready.business.id}});
    if (!branch || (write&&branch.status!=='ACTIVE')) throw new ForbiddenException();
    if (write&&(ready.status!=='APPROVED'||ready.business.registrationStatus!=='APPROVED')) throw new ForbiddenException();
    await this.providers.requireBusinessCapability(actor.accountId,ready.business.id,capability,{
      branchId,requireVerified:write,client:tx,
    });
    if (verifyCurrent) {
      const version=await tx.businessVerification.findFirst({where:{businessId:ready.business.id},orderBy:{version:'desc'}});
      if (!version||version.status!=='APPROVED'||(version.expiresAt&&version.expiresAt<=new Date())) throw new ForbiddenException();
    }
    return {providerType:'B2C',businessId:ready.business.id,branchId} as const;
  }

  async independentStaff(tx:Prisma.TransactionClient,actor:Actor,vehicle:Vehicle) {
    const provider=await tx.provider.findUniqueOrThrow({where:{id:vehicle.providerId},select:{ownerAccountId:true}});
    if (vehicle.createdById===actor.accountId || vehicle.managerId===actor.accountId || provider.ownerAccountId===actor.accountId) {
      throw new ForbiddenException();
    }
    if (vehicle.businessId && await tx.businessEmployee.findFirst({
      where:{businessId:vehicle.businessId,accountId:actor.accountId,status:'ACTIVE',revokedAt:null},select:{id:true},
    })) throw new ForbiddenException();
  }

  async branches(tx:Prisma.TransactionClient,actor:Actor,providerId:string) {
    const provider=await tx.provider.findUnique({
      where:{id:providerId},include:{
        c2cHost:true,
        business:{include:{branches:{where:{status:'ACTIVE'},select:{id:true,name:true},orderBy:{name:'asc'}}}},
      },
    });
    if (!provider) throw new NotFoundException();
    if (provider.c2cHost?.accountId===actor.accountId) {
      return {providerType:'C2C',canCreate:provider.status==='APPROVED'&&provider.c2cHost.verificationStatus==='APPROVED',branches:[]};
    }
    if (!provider.business) throw new ForbiddenException();
    const ctx=await this.providers.requireBusinessMember(actor.accountId,provider.business.id,{client:tx});
    const usable=provider.status==='APPROVED'&&ctx.business.verificationStatus==='APPROVED';
    const choices=provider.business.branches.filter(b=>ctx.employee.isOwner||ctx.assignments.some(a=>a.branchId===b.id))
      .map(b=>({...b,canCreate:usable&&(ctx.employee.isOwner||ctx.assignments.some(a=>a.branchId===b.id&&a.position==='MANAGER'))}));
    return {providerType:'B2C',canCreate:choices.some(b=>b.canCreate),branches:choices};
  }
}
