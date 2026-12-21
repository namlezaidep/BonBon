import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import argon2 from 'argon2';
import {randomUUID} from 'node:crypto';
import {assertBonbonDevDatabase} from '../../../packages/shared/src/index.ts';
if(process.env.NODE_ENV==='production'||process.env.BONBON_SYNTHETIC_ONLY!=='true') throw Error('SYNTHETIC_LOCAL_ONLY');
assertBonbonDevDatabase(process.env.DATABASE_URL||'');
const password=process.env.SEED_PASSWORD;
if (!password || password.length<12||password.startsWith('REPLACE_')||password.length>128) throw Error('Set strong local SEED_PASSWORD');
const db=new PrismaClient({adapter:new PrismaPg({
 connectionString:process.env.DATABASE_URL,
 connectionTimeoutMillis:5000,
 options:'-c timezone=UTC',
})});
const id='5a000001-0000-4000-8000-000000000001';
const contactId='5a000001-0000-4000-8000-000000000002';
const roleId='5a000001-0000-4000-8000-000000000003';
try {
 const hash=await argon2.hash(password,{type:argon2.argon2id});
 await db.$transaction(async tx=>{
  // Never reset existing account/role/password implicitly; fixed synthetic UUID, no legacy data.
  await tx.account.upsert({where:{id},update:{},create:{id,passwordHash:hash,status:'ACTIVE'}});
  await tx.verifiedContact.upsert({where:{id:contactId},update:{},create:{id:contactId,accountId:id,kind:'EMAIL',normalized:'customer@example.invalid',verifiedAt:new Date()}});
  await tx.roleGrant.upsert({where:{id:roleId},update:{},create:{id:roleId,accountId:id,role:'CUSTOMER',effectiveAt:new Date()}});
  await tx.auditEvent.create({data:{id:randomUUID(),actorId:id,correlationId:randomUUID(),resourceType:'account',resourceId:id,action:'SYNTHETIC_SEED',detail:{synthetic:true}}});
 });
 console.log('Synthetic fixture ensured; password for existing account not reset.');
} finally { await db.$disconnect(); }
