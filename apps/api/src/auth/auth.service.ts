import {HttpException,Injectable,UnauthorizedException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {JwtService} from '@nestjs/jwt';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {normalizeContact} from '@bonbon/shared';
import {PrismaService} from '../database/prisma.module';
import {AuditService} from '../audit/audit.module';
import {TokenDto} from './auth.dto';
import {newRefreshToken,tokenHash} from './token';
import {lockAccount} from '../database/account-lock';
import {hashPassword,verifyPassword} from './password';
type SessionResult={accountId:string;id:string;refreshToken:string;idleExpiresAt:Date};
export const LOGIN_TABLE_LIMIT=100_000; // about 20 MB
const invalid=()=>new UnauthorizedException('Invalid credentials or session');
@Injectable()
export class AuthService {
 private readonly loginAttempts=new Map<string,{count:number;until:number}>();
 constructor(private db:PrismaService,private jwt:JwtService,private audit:AuditService,private config:ConfigService){}
 private async mint(tx:Prisma.TransactionClient,accountId:string,familyId:string,expiresAt:Date):Promise<SessionResult>{
  const refreshToken=newRefreshToken();
  const idleExpiresAt=new Date(Math.min(expiresAt.getTime(),Date.now()+1000*this.config.getOrThrow<number>('AUTH_REFRESH_IDLE_SECONDS')));
  const session=await tx.session.create({data:{id:randomUUID(),accountId,familyId,expiresAt,idleExpiresAt,tokenHash:tokenHash(refreshToken)}});
  return {accountId,id:session.id,refreshToken,idleExpiresAt};
 }
 private async tokens(session:SessionResult):Promise<TokenDto>{
  const expiresIn=this.config.getOrThrow<number>('AUTH_ACCESS_TTL_SECONDS');
  return {accessToken:await this.jwt.signAsync({sub:session.accountId,sid:session.id},{expiresIn}),
   refreshToken:session.refreshToken,tokenType:'Bearer',expiresIn,
   refreshExpiresIn:Math.max(0,Math.ceil((session.idleExpiresAt.getTime()-Date.now())/1000))};
 }
 private async reserveLogin(key:string,correlationId:string) {
  const now=Date.now();
  // Every entry lives equally long, so the oldest come first.
  for(const [id,entry] of this.loginAttempts) {if(entry.until>now) break; this.loginAttempts.delete(id);}
  const attempt=this.loginAttempts.get(key);
  if(attempt&&attempt.count>=6) {
   // One row per blocked identifier and window, without the identifier and whether it exists.
   if(attempt.count++===6) await this.audit.record(this.db,{correlationId,action:'LOGIN_THROTTLED'});
   throw new HttpException('Too many requests',429);
  }
  // Full table: refuse rather than stop counting. Large enough that made-up identifiers cannot lock everyone out cheaply.
  if(!attempt&&this.loginAttempts.size>=LOGIN_TABLE_LIMIT) throw new HttpException('Too many requests',429);
  if(attempt) attempt.count++;
  else this.loginAttempts.set(key,{count:1,until:now+300_000});
 }
 async login(raw:string,password:string,correlationId:string){
  let contact:ReturnType<typeof normalizeContact>;
  try {contact=normalizeContact(raw);} catch{await this.audit.denied(correlationId);throw invalid();}
  const key=tokenHash(contact.kind+':'+contact.normalized);
  await this.reserveLogin(key,correlationId);
  const found=await this.db.verifiedContact.findUnique({where:{kind_normalized:contact},include:{account:true}});
  // Avoid cheap early exit for nonexistent identities. Argon2id parameters default dev library, tune before production.
  const ok=found?await verifyPassword(found.account.passwordHash,password):(await hashPassword(password),false);
  if(!found||!ok||!found.verifiedAt||found.account.status!=='ACTIVE'){await this.audit.denied(correlationId);throw invalid();}
  const result=await this.db.$transaction(async tx=>{
   await lockAccount(tx,found.accountId);
   const actual=await tx.verifiedContact.findUnique({where:{id:found.id},include:{account:true}});
   if(!actual?.verifiedAt||actual.account.status!=='ACTIVE'||actual.account.passwordHash!==found.account.passwordHash)return null;
   const s=await this.mint(tx,actual.accountId,randomUUID(),new Date(Date.now()+7*86400000));
   await this.audit.record(tx,{actorId:s.accountId,correlationId,action:'LOGIN',resourceId:s.id});
   return s;
  });
  if(!result)throw invalid();
  this.loginAttempts.delete(key);
  return this.tokens(result);
 }
 async refresh(refreshToken:string,correlationId:string){
  const hash=tokenHash(refreshToken);
  const first=await this.db.session.findUnique({where:{tokenHash:hash}});
  if(!first){await this.audit.denied(correlationId);throw invalid();}
  const result=await this.db.$transaction(async tx=>{
   await lockAccount(tx,first.accountId);
   const s=await tx.session.findUnique({where:{tokenHash:hash},include:{account:true}});
   if(!s)return null;
   if(s.revokedAt){
    await tx.session.updateMany({where:{familyId:s.familyId,accountId:s.accountId,revokedAt:null},data:{revokedAt:new Date()}});
    await this.audit.record(tx,{actorId:s.accountId,correlationId,action:'REFRESH_REPLAY_FAMILY_REVOKED',resourceId:s.id});
    return null; // commit family revocation BEFORE throwing unauthorized outside transaction
   }
   const now=new Date();
   if(s.expiresAt<=now||(s.idleExpiresAt&&s.idleExpiresAt<=now)||s.account.status!=='ACTIVE')return null;
   await tx.session.update({where:{id:s.id},data:{revokedAt:now,rotatedAt:now}});
   const next=await this.mint(tx,s.accountId,s.familyId,s.expiresAt);
   await this.audit.record(tx,{actorId:s.accountId,correlationId,action:'REFRESH_ROTATED',resourceId:next.id});
   return next;
  });
  if(!result)throw invalid();
  return this.tokens(result);
 }
 async logout(accountId:string,sessionId:string,correlationId:string){
  await this.db.$transaction(async tx=>{
   await lockAccount(tx,accountId);
   const s=await tx.session.findFirst({where:{id:sessionId,accountId}});
   if(!s)return;
   await tx.session.updateMany({where:{familyId:s.familyId,accountId,revokedAt:null},data:{revokedAt:new Date()}});
   await this.audit.record(tx,{actorId:accountId,correlationId,action:'LOGOUT',resourceId:sessionId});
  });
 }
 async logoutAll(accountId:string,correlationId:string) {
  await this.db.$transaction(async tx=>{
   await lockAccount(tx,accountId);
   await tx.session.updateMany({where:{accountId,revokedAt:null},data:{revokedAt:new Date()}});
   await this.audit.record(tx,{actorId:accountId,correlationId,action:'LOGOUT_ALL'});
  });
 }
}
