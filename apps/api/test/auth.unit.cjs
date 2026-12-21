const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {JwtService}=require('@nestjs/jwt');
const {validate}=require('class-validator');
const {normalizeContact}=require('@bonbon/shared');
const {RegistrationDto,ConfirmContactDto}=require('../dist/auth/auth.dto');
const {JwtAccessStrategy}=require('../dist/auth/access.guard');
const {AuthService}=require('../dist/auth/auth.service');
const {IdentityService}=require('../dist/auth/identity.service');
const jwt=new JwtService({secret:'Synthetic unit test signing secret only'});
const claims=()=>({sub:randomUUID(),sid:randomUUID()});
const sign=(value,extra={})=>jwt.sign(value,{algorithm:'HS256',issuer:'bonbon-local',audience:'bonbon-api',expiresIn:60,...extra});

test('password handling salts identical credentials and only verifies the original password',async()=>{
 const {hashPassword,verifyPassword}=require('../dist/auth/password');
 const value='Synthetic unit password 5693';
 const [a,b]=await Promise.all([hashPassword(value),hashPassword(value)]);
 assert.match(a,/^\$argon2id\$/);
 assert.notEqual(a,b);
 assert.equal(a.includes(value),false);
 assert.equal(await verifyPassword(a,value),true);
 assert.equal(await verifyPassword(a,'wrong password'),false);
 assert.equal(await verifyPassword('invalid stored hash',value),false);
});
test('registration and confirmation validate lengths, code shape, and reject fields outside their DTOs',async()=>{
 const register=Object.assign(new RegistrationDto(),{contact:'test@example.invalid',password:'123456789012'});
 assert.deepEqual(await validate(register,{whitelist:true,forbidNonWhitelisted:true}),[]);
 const bad=Object.assign(new ConfirmContactDto(),{contact:'test@example.invalid',password:'short',code:'bad',role:'ADMIN'});
 const invalid=await validate(bad,{whitelist:true,forbidNonWhitelisted:true});
 assert.deepEqual(invalid.map(value=>value.property).sort(),['code','password','role']);
});
test('email and VN phone normalize before lookups',()=>{
 assert.deepEqual(normalizeContact('  CASE@example.invalid  '),{kind:'EMAIL',normalized:'case@example.invalid'});
 assert.deepEqual(normalizeContact('090-012-3456'),{kind:'PHONE',normalized:'+84900123456'});
});
test('JWT strategy rejects wrong audience, expired and missing expiry before looking up a session',async()=>{
 let calls=0;
 const strategy=new JwtAccessStrategy(jwt,{session:{findFirst:async()=>{calls++;return null;}}});
 const value=claims();
 const missingExpiry=jwt.sign(value,{algorithm:'HS256',issuer:'bonbon-local',audience:'bonbon-api'});
 for(const token of [sign(value,{audience:'another-service'}),sign(value,{expiresIn:-1}),missingExpiry]) {
  await assert.rejects(()=>strategy.authenticate('Bearer '+token),{status:401});
 }
 assert.equal(calls,0);
});
test('valid JWT still requires a live server-side session',async()=>{
 const value=claims();
 const emptyStrategy=new JwtAccessStrategy(jwt,{session:{findFirst:async()=>null}});
 await assert.rejects(()=>emptyStrategy.authenticate('Bearer '+sign(value)),{status:401});
 const strategy=new JwtAccessStrategy(jwt,{session:{findFirst:async()=>({id:value.sid})}});
 assert.deepEqual(await strategy.authenticate('Bearer '+sign(value)),{accountId:value.sub,sessionId:value.sid});
});
test('role guard requires backend authorization even with an authenticated actor',async()=>{
 const {RolesGuard}=require('../dist/roles/roles.module');
 const scope={getHandler:()=>undefined,getClass:()=>undefined,switchToHttp:()=>({getRequest:()=>({actor:{accountId:'customer'}})})};
 const reflector={getAllAndOverride:()=>['ADMIN']};
 const guard=new RolesGuard({globalRoles:async()=>['CUSTOMER']},reflector);
 await assert.rejects(()=>guard.canActivate(scope),{status:403});
 const authorized=new RolesGuard({globalRoles:async()=>['ADMIN']},reflector);
 assert.equal(await authorized.canActivate(scope),true);
});
test('document eligibility requires the latest approved unexpired version of both required kinds',()=>{
 const {hasCurrentDriverDocuments,canMoveReview}=require('../dist/users/identity-document-policy');
 const now=new Date('2031-01-10T00:00:00Z');
 const validUntil=new Date('2031-02-01T00:00:00Z');
 const id={kind:'CCCD',version:1,status:'APPROVED',validUntil};
 const license={kind:'GPLX',version:1,status:'APPROVED',validUntil};
 assert.equal(hasCurrentDriverDocuments([id,license],now),true);
 assert.equal(hasCurrentDriverDocuments([id,{...license,validUntil:now}],now),false);
 assert.equal(hasCurrentDriverDocuments([id,license,{...license,version:2,status:'REJECTED'}],now),false);
 assert.equal(canMoveReview('REJECTED','DRAFT'),false);
 assert.equal(canMoveReview('UNDER_REVIEW','REJECTED'),true);
});
test('login rejects a known contact with the wrong password before starting a session transaction',async()=>{
 const {hashPassword}=require('../dist/auth/password');
 const passwordHash=await hashPassword('Synthetic known credential 7348');
 const fixture={verifiedContact:{findUnique:async()=>({verifiedAt:new Date(),account:{passwordHash,status:'ACTIVE'}})},
  $transaction:()=>assert.fail('invalid credentials touched session transaction')};
 let denied=0;
 const service=new AuthService(fixture,jwt,{denied:async()=>{denied++;}},{});
 await assert.rejects(()=>service.login('fixture@example.invalid','wrong password',randomUUID()),{status:401});
 assert.equal(denied,1);
});
test('refresh issues distinct tokens and commits family revocation on a replay',async()=>{
 const {tokenHash}=require('../dist/auth/token');
 const original='a'.repeat(64);
 const current={id:randomUUID(),accountId:randomUUID(),familyId:randomUUID(),account:{status:'ACTIVE'},
  expiresAt:new Date(Date.now()+600000),idleExpiresAt:null,revokedAt:null};
 let child,revocation,inside=false;
 const sessions={
  findUnique:async({where})=>where.tokenHash===tokenHash(original)?current:null,
  update:async({data})=>{Object.assign(current,data);},
  create:async({data})=>{child=data;return data;},
  updateMany:async({where,data})=>{assert.equal(inside,true);revocation={where,data};},
 };
 const fixture={session:sessions,$queryRaw:async()=>[], $transaction:async action=>{
  inside=true;
  try{return await action(fixture);}finally{inside=false;}
 }};
 const service=new AuthService(fixture,jwt,{record:async()=>{}},{getOrThrow:()=>600});
 const rotated=await service.refresh(original,randomUUID());
 assert.notEqual(rotated.refreshToken,original);
 assert.equal(child.tokenHash,tokenHash(rotated.refreshToken));
 assert.equal(child.familyId,current.familyId);
 assert.ok(current.rotatedAt);
 await assert.rejects(()=>service.refresh(original,randomUUID()),{status:401});
 assert.deepEqual(revocation.where,{accountId:current.accountId,familyId:current.familyId,revokedAt:null});
 assert.ok(revocation.data.revokedAt);
});
test('logout restricts session revocation to the actor and selected family',async()=>{
 const accountId=randomUUID(),sessionId=randomUUID(),familyId=randomUUID();
 let mutation;
 const fixture={$queryRaw:async()=>[],session:{
  findFirst:async({where})=>where.accountId===accountId&&where.id===sessionId?{familyId}:null,
  updateMany:async input=>{mutation=input;},
 },$transaction:async action=>action(fixture)};
 const service=new AuthService(fixture,jwt,{record:async()=>{}},{});
 await service.logout(randomUUID(),sessionId,randomUUID());
 assert.equal(mutation,undefined);
 await service.logout(accountId,sessionId,randomUUID());
 assert.deepEqual(mutation.where,{accountId,familyId,revokedAt:null});
});
test('expired password reset challenge never proceeds to a password replacement transaction',async()=>{
 const {tokenHash}=require('../dist/auth/token');
 const code='b'.repeat(64);
 const db={
  verifiedContact:{findUnique:async()=>({id:randomUUID(),verifiedAt:new Date(),account:{status:'ACTIVE'}})},
  contactChallenge:{findUnique:async()=>({codeHash:tokenHash(code),consumedAt:null,expiresAt:new Date(0)})},
  $transaction:()=>assert.fail('expired code opened a credential mutation transaction'),
 };
 const service=new IdentityService(db,{},{});
 await assert.rejects(()=>service.confirm('fixture@example.invalid',code,'Synthetic new password', 'RESET',randomUUID()),{status:401});
});
test('role provisioner cannot grant an internal role to their own identity',async()=>{
 const {RolesService}=require('../dist/roles/roles.module');
 const actor=claims();
 const attempted={accountId:actor.sub,role:'ADMIN',reason:'Synthetic self-grant test'};
 const fixture={$transaction:()=>assert.fail('self-grant reached persistence')};
 const service=new RolesService(fixture,{record:async()=>{}},{get:()=> 'true'});
 await assert.rejects(()=>service.grantInternal({accountId:actor.sub,sessionId:actor.sid},attempted,randomUUID()),{status:403});
});
