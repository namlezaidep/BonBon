import {Body,CanActivate,ConflictException,Controller,ExecutionContext,ForbiddenException,Get,Injectable,Module,NotFoundException,Post,Req,SetMetadata,UseGuards} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {Reflector} from '@nestjs/core';
import {ApiBearerAuth,ApiCreatedResponse,ApiOkResponse,ApiProperty,ApiResponse,ApiTags} from '@nestjs/swagger';
import {IsIn,IsString,IsUUID,Length} from 'class-validator';
import {Transform} from 'class-transformer';
import {randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {AuditModule,AuditService} from '../audit/audit.module';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor,ActorRequest} from '../auth/access.guard';
import {HttpErrorDto} from '../auth/auth.dto';
import {lockAccount} from '../database/account-lock';
import {PrismaService} from '../database/prisma.module';
import {activeSessionWindow} from '../auth/session-policy';

const internalRoles=['STAFF','ADMIN','FINANCE'] as const;
const globalRoles=['CUSTOMER',...internalRoles] as const;
export type GlobalRole=typeof globalRoles[number];
type InternalRole=typeof internalRoles[number];
type ProviderRole='INDIVIDUAL_HOST'|'BUSINESS_OWNER'|'BUSINESS_STAFF';
const ROLE_METADATA=Symbol('ROLE_METADATA');
export const Roles=(...roles:GlobalRole[])=>SetMetadata(ROLE_METADATA,roles);

function activeGrants(accountId:string,now=new Date()):Prisma.RoleGrantWhereInput {
 return {accountId,effectiveAt:{lte:now},revokedAt:null,OR:[{expiresAt:null},{expiresAt:{gt:now}}],account:{status:'ACTIVE'}};
}

export class InternalGrantDto {
 @ApiProperty({format:'uuid'}) @IsUUID() accountId!:string;
 @ApiProperty({enum:internalRoles}) @IsIn(internalRoles) role!:InternalRole;
 @ApiProperty({example:'Synthetic test approval'}) @Transform(({value})=>typeof value==='string'?value.trim():value)
 @IsString() @Length(8,200) reason!:string;
}
export class InternalGrantResult {
 @ApiProperty({format:'uuid'}) id!:string;
 @ApiProperty({enum:internalRoles}) role!:InternalRole;
 @ApiProperty({format:'date-time'}) expiresAt!:Date;
}
class AdminAccessDto {
 @ApiProperty({example:true}) allowed!:boolean;
}

@Injectable()
export class RolesService {
 constructor(private readonly db:PrismaService,private readonly audit:AuditService,private readonly config:ConfigService) {}

 async globalRoles(accountId:string,client:Prisma.TransactionClient=this.db):Promise<GlobalRole[]> {
  const grants=await client.roleGrant.findMany({
   where:{...activeGrants(accountId),scopeId:null,branchId:null,profile:null,role:{in:[...globalRoles]}},
   select:{role:true},
  });
  const names=new Set(grants.map(grant=>grant.role));
  return globalRoles.filter(role=>names.has(role));
 }

 async isInternalControl(accountId:string,client:Prisma.TransactionClient=this.db):Promise<boolean> {
  const grant=await client.roleGrant.findFirst({
   where:{...activeGrants(accountId),scopeId:null,branchId:null,profile:'INTERNAL_CONTROL'},
   select:{id:true},
  });
  return Boolean(grant);
 }

 async hasProviderRole(accountId:string,role:ProviderRole,providerId:string,branchId?:string) {
  if((role==='BUSINESS_STAFF'&&!branchId)||(role==='INDIVIDUAL_HOST'&&branchId)) return false;
  const grant=await this.db.roleGrant.findFirst({
   where:{...activeGrants(accountId),role,scopeId:providerId,branchId:branchId??null,profile:null},select:{id:true},
  });
  return Boolean(grant);
 }

 async grantInternal(actor:Actor,body:InternalGrantDto,correlationId:string):Promise<InternalGrantResult> {
  try {
   if(this.config.get('BONBON_SYNTHETIC_ROLE_GRANTS')!=='true'||actor.accountId===body.accountId) throw new ForbiddenException();
   return await this.db.$transaction(async tx=>{
    for(const id of [actor.accountId,body.accountId].sort()) await lockAccount(tx,id);
    const now=new Date();
    const grants=await tx.roleGrant.findMany({
     where:{...activeGrants(actor.accountId,now),scopeId:null,branchId:null,
      account:{status:'ACTIVE',sessions:{some:{id:actor.sessionId,...activeSessionWindow(now)}}}},select:{role:true,profile:true},
    });
    if(grants.some(g=>g.profile==='INTERNAL_CONTROL')||
       !grants.some(g=>g.role==='ADMIN'&&g.profile===null)||
       !grants.some(g=>g.role==='ADMIN'&&g.profile==='ROLE_PROVISIONER')) throw new ForbiddenException();
    const target=await tx.account.findFirst({where:{id:body.accountId,status:'ACTIVE'},select:{id:true}});
    if(!target) throw new NotFoundException();
    if(await tx.roleGrant.findFirst({where:{...activeGrants(target.id,now),role:body.role,scopeId:null,branchId:null,profile:null}})) {
     throw new ConflictException();
    }
    const id=randomUUID();
    const expiresAt=new Date(now.getTime()+7*86400_000);
    await tx.roleGrant.create({data:{id,accountId:target.id,grantedBy:actor.accountId,role:body.role,effectiveAt:now,expiresAt}});
    await this.audit.record(tx,{actorId:actor.accountId,correlationId,action:'INTERNAL_ROLE_GRANTED',resourceType:'role_grant',
     resourceId:id,detail:{accountId:target.id,role:body.role,reason:body.reason.trim()}});
    return {id,role:body.role,expiresAt};
   });
  } catch(error) {
   if(error instanceof ForbiddenException) await this.audit.record(this.db,{actorId:actor.accountId,correlationId,
    action:'ROLE_GRANT_DENIED',resourceType:'account',resourceId:body.accountId});
   throw error;
  }
 }
}

@Injectable()
export class RolesGuard implements CanActivate {
 constructor(private readonly roles:RolesService,private readonly reflector:Reflector) {}
 async canActivate(context:ExecutionContext) {
  const required=this.reflector.getAllAndOverride<GlobalRole[]>(ROLE_METADATA,[context.getHandler(),context.getClass()]);
  const {actor}=context.switchToHttp().getRequest<ActorRequest>();
  if(!actor||!required?.length) throw new ForbiddenException();
  const actual=await this.roles.globalRoles(actor.accountId);
  if(!required.every(role=>actual.includes(role))) throw new ForbiddenException();
  return true;
 }
}

@ApiTags('identity administration')
@ApiBearerAuth()
@ApiResponse({status:401,type:HttpErrorDto})
@ApiResponse({status:403,type:HttpErrorDto})
@Controller('admin')
@UseGuards(RolesGuard)
@Roles('ADMIN')
class InternalRolesController {
 constructor(private readonly roles:RolesService) {}

 @Get('identity-access') @ApiOkResponse({type:AdminAccessDto})
 checkAccess() {return {allowed:true};}

 @Post('role-grants') @ApiCreatedResponse({type:InternalGrantResult})
 @ApiResponse({status:409,type:HttpErrorDto})
 grant(@CurrentUser() actor:Actor,@Body() body:InternalGrantDto,@Req() req:ActorRequest) {
  return this.roles.grantInternal(actor,body,req.correlationId);
 }
}

@Module({imports:[AuditModule],controllers:[InternalRolesController],providers:[RolesService,RolesGuard],exports:[RolesService,RolesGuard]})
export class RolesModule {}
