const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, randomBytes, createHash} = require('node:crypto');
const {existsSync} = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (process.env.BONBON_SYNTHETIC_ONLY !== 'true' || process.env.BONBON_RUN_INTEGRATION !== 'true'
    || new URL(process.env.DATABASE_URL || 'postgresql://none/invalid').pathname !== '/bonbon_test') {
  throw Error('Explicit isolated bonbon_test required');
}
const inboxKey = randomBytes(32).toString('hex');
process.env.BONBON_MOCK_INBOX_KEY = inboxKey;
process.env.BONBON_SYNTHETIC_ROLE_GRANTS = 'true';
require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const argon2 = require('argon2');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
let app, db;
const password = 'Synthetic test password 4837';
const replacement = 'Synthetic replacement 6340';
const email = () => `user-${randomUUID()}@example.invalid`;
const auth = (token) => ({Authorization: 'Bearer ' + token});
const post = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).post('/api/v1/' + route).set(headers).send(body);
const me = (token) => request(app.getHttpServer()).get('/api/v1/me').set(auth(token));
const login = (contact, secret = password) => post('auth/login', {contact, password: secret});
const register = (contact) => post('auth/register', {contact, password});
async function codeFor(contact, purpose) {
  const response = await post('auth/mock-inbox', {contact, purpose}, {'X-BonBon-Mock-Key': inboxKey});
  assert.equal(response.status, 200);
  assert.match(response.body.code, /^[a-f0-9]{64}$/);
  return response.body.code;
}
async function verify(contact) {
  return post('auth/verify', {contact, code: await codeFor(contact, 'VERIFY'), password});
}
async function active() {
  const contact = email();
  assert.equal((await register(contact)).status, 202);
  assert.equal((await verify(contact)).status, 204);
  return contact;
}
before(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]}).compile();
  app = fixture.createNestApplication();
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
});
after(async () => { if (app) await app.close(); });

test('registration stores Argon2id, waits for contact proof, and exposes only own identity', async () => {
  const contact = email();
  assert.equal((await register(contact.toUpperCase())).status, 202);
  const stored = await db.verifiedContact.findUnique({
    where: {kind_normalized: {kind: 'EMAIL', normalized: contact}}, include: {account: true},
  });
  assert.equal(stored.verifiedAt, null);
  assert.equal(stored.account.status, 'PENDING_CONTACT');
  assert.match(stored.account.passwordHash, /^\$argon2id\$/);
  assert.equal(await argon2.verify(stored.account.passwordHash, password), true);
  assert.equal((await login(contact)).status, 401);
  const code = await codeFor(contact, 'VERIFY');
  assert.equal((await post('auth/verify', {contact, code, password})).status, 204);
  assert.equal((await post('auth/verify', {contact, code, password})).status, 401);
  const signed = await login(contact);
  assert.equal(signed.status, 200);
  const claims = JSON.parse(Buffer.from(signed.body.accessToken.split('.')[1], 'base64url'));
  assert.equal(claims.sub, stored.accountId);
  assert.ok(claims.exp > claims.iat);
  assert.equal(claims.contact, undefined);
  assert.equal(claims.roles, undefined);
  const profile = await me(signed.body.accessToken);
  assert.equal(profile.status, 200);
  assert.deepEqual(profile.body.roles, ['CUSTOMER']);
  assert.equal(profile.body.id, stored.accountId);
});
test('normalized email and phone are unique even in parallel, and an existing contact cannot be attached', async () => {
  const contact = email();
  const parallel = await Promise.all([register(contact), register(contact.toUpperCase())]);
  assert.deepEqual(parallel.map(x => x.status).sort(), [202, 409]);
  assert.equal(await db.verifiedContact.count({where: {normalized: contact}}), 1);
  // The NANP 555-01xx block is fictional. Randomize the area code to keep repeat runs independent.
  const area = 200 + randomBytes(2).readUInt16BE() % 799;
  const suffix = String(randomBytes(1)[0] % 100).padStart(2, '0');
  const phone = `+1${area}55501${suffix}`;
  assert.equal((await register(phone)).status, 202);
  assert.equal((await register(`+1 (${area}) 555-01${suffix}`)).status, 409);
  assert.equal((await verify(phone)).status, 204);
  const phoneLogin = await login(phone);
  assert.equal(phoneLogin.status, 200);
  assert.equal((await post('me/contacts', {contact}, auth(phoneLogin.body.accessToken))).status, 409);
  const second = email();
  assert.equal((await post('me/contacts', {contact: second}, auth(phoneLogin.body.accessToken))).status, 202);
  assert.equal((await verify(second)).status, 204);
  const emailLogin = await login(second);
  assert.equal((await me(emailLogin.body.accessToken)).body.id, (await me(phoneLogin.body.accessToken)).body.id);
});
test('input validation rejects injected role, malformed contacts, and short passwords', async () => {
  assert.equal((await post('auth/register', {contact: email(), password, role: 'ADMIN'})).status, 400);
  assert.equal((await register('not-a-contact')).status, 400);
  assert.equal((await post('auth/register', {contact: email(), password: 'short'})).status, 400);
});
test('wrong, unknown and locked credentials receive the same public response', async () => {
  const contact = await active();
  const wrong = await login(contact, 'not the fixture password');
  const unknown = await login(email());
  const found = await db.verifiedContact.findFirstOrThrow({where: {normalized: contact}});
  await db.account.update({where: {id: found.accountId}, data: {status: 'LOCKED'}});
  const locked = await login(contact);
  for (const response of [wrong, unknown, locked]) {
    assert.equal(response.status, 401);
    assert.equal(response.body.code, 'HTTP_401');
    assert.equal(response.body.message, wrong.body.message);
  }
  assert.ok(await db.auditEvent.count({where: {correlationId: wrong.body.correlationId, action: 'AUTH_DENIED'}}));
});
test('refresh expiry and parallel reuse leave no valid session in the reused family', async () => {
  const contact = await active();
  const first = (await login(contact)).body;
  const hash = createHash('sha256').update(first.refreshToken).digest('hex');
  await db.session.update({where: {tokenHash: hash}, data: {expiresAt: new Date(0), idleExpiresAt: new Date(0)}});
  assert.equal((await post('auth/refresh', {refreshToken: first.refreshToken})).status, 401);
  const another = (await login(contact)).body;
  const rotated = await Promise.all([1, 2].map(() =>
    post('auth/refresh', {refreshToken: another.refreshToken})));
  assert.deepEqual(rotated.map(r => r.status).sort(), [200, 401]);
  const winner = rotated.find(r => r.status === 200);
  assert.equal((await me(winner.body.accessToken)).status, 401);
  assert.equal((await post('auth/refresh', {refreshToken: winner.body.refreshToken})).status, 401);
});
test('reset request is generic, reset code is single use, and password changes revoke all sessions', async () => {
  const contact = await active();
  const first = (await login(contact)).body;
  const known = await post('auth/password-reset', {contact});
  const unknown = await post('auth/password-reset', {contact: email()});
  assert.equal(known.status, 202);
  assert.deepEqual(known.body, unknown.body);
  const code = await codeFor(contact, 'RESET');
  const reset = await Promise.all([1, 2].map(() =>
    post('auth/password-reset/confirm', {contact, code, password: replacement})));
  assert.deepEqual(reset.map(r => r.status).sort(), [204, 401]);
  assert.equal((await me(first.accessToken)).status, 401);
  assert.equal((await login(contact)).status, 401);
  const signed = await login(contact, replacement);
  assert.equal(signed.status, 200);
  assert.equal((await post('auth/password/change', {currentPassword: replacement, password}, auth(signed.body.accessToken))).status, 204);
  assert.equal((await post('auth/refresh', {refreshToken: signed.body.refreshToken})).status, 401);
});
test('role grants require a current provisioner, reject self-grants and enforce contextual branch', async () => {
  const customerContact = await active(), adminContact = await active();
  const customer = (await login(customerContact)).body;
  const admin = (await login(adminContact)).body;
  const customerId = (await me(customer.accessToken)).body.id;
  const adminId = (await me(admin.accessToken)).body.id;
  const grant = (token, accountId, role) =>
    post('admin/role-grants', {accountId, role, reason: 'Synthetic test approval'}, auth(token));
  assert.equal((await grant(customer.accessToken, customerId, 'ADMIN')).status, 403);
  const adminRow = await db.roleGrant.create({data: {id: randomUUID(), accountId: adminId, role: 'ADMIN', effectiveAt: new Date()}});
  assert.equal((await grant(admin.accessToken, customerId, 'FINANCE')).status, 403);
  await db.roleGrant.create({data: {id: randomUUID(), accountId: adminId, role: 'ADMIN', profile: 'ROLE_PROVISIONER', effectiveAt: new Date()}});
  assert.equal((await grant(admin.accessToken, adminId, 'STAFF')).status, 403);
  assert.equal((await grant(admin.accessToken, customerId, 'FINANCE')).status, 201);
  assert.deepEqual((await me(customer.accessToken)).body.roles.sort(), ['CUSTOMER', 'FINANCE']);
  await db.roleGrant.update({where: {id: adminRow.id}, data: {revokedAt: new Date()}});
  assert.equal((await grant(admin.accessToken, customerId, 'STAFF')).status, 403);
  const {RolesService} = require('../dist/roles/roles.module');
  const roles = app.get(RolesService);
  const provider = randomUUID(), branch = randomUUID();
  await db.roleGrant.create({data: {id:randomUUID(), accountId:customerId, role:'BUSINESS_STAFF', scopeId:provider, branchId:branch, effectiveAt:new Date()}});
  assert.equal(await roles.hasProviderRole(customerId, 'BUSINESS_STAFF', provider, branch), true);
  assert.equal(await roles.hasProviderRole(customerId, 'BUSINESS_STAFF', randomUUID(), branch), false);
  assert.equal(await roles.hasProviderRole(customerId, 'BUSINESS_STAFF', provider, randomUUID()), false);
  assert.equal((await me(customer.accessToken)).body.roles.includes('BUSINESS_STAFF'), false);
});
test('expired verification codes and unauthorized inbox reads never activate a contact', async () => {
  const contact=email();
  assert.equal((await register(contact)).status,202);
  const denied=await post('auth/mock-inbox',{contact,purpose:'VERIFY'},{'X-BonBon-Mock-Key':'a'.repeat(64)});
  assert.equal(denied.status,404);
  const code=await codeFor(contact,'VERIFY');
  const stored=await db.verifiedContact.findFirstOrThrow({where:{normalized:contact}});
  const key={contactId_purpose:{contactId:stored.id,purpose:'VERIFY'}};
  const challenge=await db.contactChallenge.findUniqueOrThrow({where:key});
  assert.equal(challenge.codeHash,createHash('sha256').update(code).digest('hex'));
  await db.contactChallenge.update({where:key,data:{issuedAt:new Date(0),expiresAt:new Date(1)}});
  assert.equal((await post('auth/verify',{contact,code,password})).status,401);
  assert.equal((await db.verifiedContact.findUniqueOrThrow({where:{id:stored.id}})).verifiedAt,null);
});
test('logout-all revokes two independent families and idle expiry rejects access', async () => {
  const contact=await active();
  const a=(await login(contact)).body;
  const b=(await login(contact)).body;
  await db.session.update({where:{tokenHash:createHash('sha256').update(a.refreshToken).digest('hex')},
    data:{idleExpiresAt:new Date(0)}});
  assert.equal((await me(a.accessToken)).status,401);
  assert.equal((await post('auth/refresh',{refreshToken:a.refreshToken})).status,401);
  assert.equal((await post('auth/logout-all',{},auth(b.accessToken))).status,204);
  assert.equal((await me(b.accessToken)).status,401);
  assert.equal((await post('auth/refresh',{refreshToken:b.refreshToken})).status,401);
  assert.equal(await db.session.count({where:{tokenHash:{in:[a,b].map(s=>createHash('sha256').update(s.refreshToken).digest('hex'))},revokedAt:null}}),0);
});
test('normalized login identifier throttle applies before credential correctness can be inferred', async () => {
  const contact=email();
  for(let index=0;index<6;index++) assert.equal((await login(index%2?contact.toUpperCase():contact)).status,401);
  assert.equal((await login(contact)).status,429);
});
