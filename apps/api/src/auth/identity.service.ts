import {BadRequestException,ConflictException,Inject,Injectable,UnauthorizedException} from '@nestjs/common';
import {normalizeContact,type Contact} from '@bonbon/shared';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {AuditService} from '../audit/audit.module';
import {lockAccount} from '../database/account-lock';
import {PrismaService} from '../database/prisma.module';
import {CONTACT_DELIVERY,type ChallengePurpose,type ContactDelivery} from './contact-delivery';
import {newRefreshToken,tokenHash} from './token';
import {hashPassword as derivePassword,verifyPassword} from './password';
import {activeSessionWindow} from './session-policy';
import type {Actor} from './access.guard';

const accepted={accepted:true} as const;
const invalid=()=>new UnauthorizedException();
const withAccount={account:true} as const;
const purposeTtl:Record<ChallengePurpose,number>={VERIFY:600_000,RESET:900_000};
type ContactWithAccount=Prisma.VerifiedContactGetPayload<{include:typeof withAccount}>;

export function parseContact(input:string):Contact {
 try {return normalizeContact(input);} catch {throw new BadRequestException();}
}

@Injectable()
export class IdentityService {
 constructor(private readonly db:PrismaService,private readonly audit:AuditService,
   @Inject(CONTACT_DELIVERY) private readonly delivery:ContactDelivery) {}

 private async issue(tx:Prisma.TransactionClient,contactId:string,purpose:ChallengePurpose) {
  const code=newRefreshToken();
  const issuedAt=new Date();
  const expiresAt=new Date(issuedAt.getTime()+purposeTtl[purpose]);
  const fields={codeHash:tokenHash(code),issuedAt,expiresAt,consumedAt:null};
  await tx.contactChallenge.upsert({
   where:{contactId_purpose:{contactId,purpose}},
   create:{contactId,purpose,...fields},
   update:fields,
  });
  return {code,expiresAt};
 }

 private find(contact:Contact,tx:Prisma.TransactionClient=this.db) {
  return tx.verifiedContact.findUnique({where:{kind_normalized:contact},include:withAccount});
 }

 async register(raw:string,password:string,correlationId:string) {
  const contact=parseContact(raw);
  const passwordHash=await derivePassword(password);
  const message=await this.uniqueContact(()=>this.db.$transaction(async tx=>{
   const accountId=randomUUID();
   await tx.account.create({data:{id:accountId,passwordHash,status:'PENDING_CONTACT'}});
   const {id}=await tx.verifiedContact.create({data:{id:randomUUID(),accountId,...contact}});
   await tx.roleGrant.create({data:{id:randomUUID(),accountId,role:'CUSTOMER',effectiveAt:new Date()}});
   const challenge=await this.issue(tx,id,'VERIFY');
   await this.audit.record(tx,{actorId:accountId,correlationId,action:'ACCOUNT_REGISTERED',resourceType:'account',resourceId:accountId});
   return challenge;
  }));
  this.delivery.deliver({contact,purpose:'VERIFY',...message});
  return accepted;
 }

 async addContact(actor:Actor,raw:string,correlationId:string) {
  const {accountId,sessionId}=actor;
  const contact=parseContact(raw);
  const challenge=await this.uniqueContact(()=>this.db.$transaction(async tx=>{
   await lockAccount(tx,accountId);
   const account=await tx.account.findFirst({where:{id:accountId,status:'ACTIVE',
    sessions:{some:{id:sessionId,...activeSessionWindow(new Date())}}},select:{id:true}});
   if(!account) throw invalid();
   const {id}=await tx.verifiedContact.create({data:{id:randomUUID(),accountId,...contact}});
   const message=await this.issue(tx,id,'VERIFY');
   await this.audit.record(tx,{actorId:accountId,correlationId,action:'CONTACT_ADDED',resourceType:'contact',resourceId:id});
   return message;
  }));
  this.delivery.deliver({contact,purpose:'VERIFY',...challenge});
  return accepted;
 }

 private async uniqueContact<T>(write:()=>Promise<T>) {
  try { return await write(); }
  catch(error) {
   if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002') throw new ConflictException();
   throw error;
  }
 }

 async requestCode(raw:string,purpose:ChallengePurpose,correlationId:string) {
  const start=Date.now();
  let contact:Contact|undefined;
  try{contact=normalizeContact(raw);}catch{/* Use the same public response. */}
  if(contact) {
   const found=await this.find(contact);
   if(found) {
    const message=await this.db.$transaction(async tx=>{
     await lockAccount(tx,found.accountId);
     const current=await tx.verifiedContact.findUnique({where:{id:found.id},include:withAccount});
     if(!this.eligible(current,purpose)) return null;
     const previous=await tx.contactChallenge.findUnique({where:{contactId_purpose:{contactId:found.id,purpose}}});
     if(previous&&!previous.consumedAt&&Date.now()-previous.issuedAt.getTime()<60_000) return null;
     const challenge=await this.issue(tx,found.id,purpose);
     await this.audit.record(tx,{actorId:found.accountId,correlationId,resourceType:'contact',resourceId:found.id,
       action:purpose==='RESET'?'PASSWORD_RESET_REQUESTED':'CONTACT_VERIFICATION_REQUESTED'});
     return challenge;
    });
    if(message) this.delivery.deliver({contact,purpose,...message});
   }
  }
  await delay(Math.max(0,150-(Date.now()-start)));
  return accepted;
 }

 private eligible(contact:ContactWithAccount|null,purpose:ChallengePurpose): contact is ContactWithAccount {
  if(!contact) return false;
  const {status}=contact.account;
  return purpose==='RESET' ? status==='ACTIVE'&&Boolean(contact.verifiedAt)
    : (status==='PENDING_CONTACT'||status==='ACTIVE')&&!contact.verifiedAt;
 }

 async confirm(raw:string,code:string,password:string,purpose:ChallengePurpose,correlationId:string) {
  const contact=parseContact(raw);
  const match=await this.find(contact);
  if(!this.eligible(match,purpose)) throw invalid();
  const where={contactId_purpose:{contactId:match.id,purpose}};
  const codeHash=tokenHash(code);
  const preview=await this.db.contactChallenge.findUnique({where});
  if(!preview||preview.codeHash!==codeHash||preview.consumedAt||preview.expiresAt<=new Date()) throw invalid();
  // An unverified registrant cannot preserve a prechosen password once the actual contact owner verifies.
  const writesPassword=purpose==='RESET'||match.account.status==='PENDING_CONTACT';
  const passwordHash=writesPassword?await derivePassword(password):undefined;
  if(!writesPassword&&!await verifyPassword(match.account.passwordHash,password)) throw invalid();
  await this.db.$transaction(async tx=>{
   await lockAccount(tx,match.accountId);
   const current=await tx.verifiedContact.findUnique({where:{id:match.id},include:withAccount});
   if(!this.eligible(current,purpose)||current.account.version!==match.account.version) throw invalid();
   const now=new Date();
   const used=await tx.contactChallenge.updateMany({
    where:{contactId:match.id,purpose,codeHash,consumedAt:null,expiresAt:{gt:now}},data:{consumedAt:now},
   });
   if(used.count!==1) throw invalid();
   if(purpose==='VERIFY') {
    await tx.verifiedContact.update({where:{id:match.id},data:{verifiedAt:now}});
    if(passwordHash) await tx.account.update({where:{id:match.accountId},data:{passwordHash,status:'ACTIVE',version:{increment:1}}});
   } else if(passwordHash) {
    await this.replacePassword(tx,match.accountId,passwordHash,now);
   }
   await this.audit.record(tx,{actorId:match.accountId,correlationId,resourceType:'contact',resourceId:match.id,
     action:purpose==='VERIFY'?'CONTACT_VERIFIED':'PASSWORD_RESET'});
  });
 }

 private async replacePassword(tx:Prisma.TransactionClient,id:string,passwordHash:string,now:Date) {
  await tx.account.update({where:{id},data:{passwordHash,version:{increment:1}}});
  await tx.session.updateMany({where:{accountId:id,revokedAt:null},data:{revokedAt:now}});
  await tx.contactChallenge.updateMany({
   where:{contact:{accountId:id},purpose:'RESET',consumedAt:null},data:{consumedAt:now},
  });
 }

 async changePassword(id:string,sessionId:string,currentPassword:string,password:string,correlationId:string) {
  const account=await this.db.account.findUnique({where:{id}});
  if(account?.status!=='ACTIVE'||!await verifyPassword(account.passwordHash,currentPassword)) {
   await this.audit.denied(correlationId);
   throw invalid();
  }
  const passwordHash=await derivePassword(password);
  await this.db.$transaction(async tx=>{
   await lockAccount(tx,id);
   const active=await tx.account.findFirst({where:{id,status:'ACTIVE',version:account.version,
    sessions:{some:{id:sessionId,...activeSessionWindow(new Date())}}}});
   if(!active) throw invalid();
   await this.replacePassword(tx,id,passwordHash,new Date());
   await this.audit.record(tx,{actorId:id,correlationId,resourceType:'account',resourceId:id,action:'PASSWORD_CHANGED'});
  });
 }
}
