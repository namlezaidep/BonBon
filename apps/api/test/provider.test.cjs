const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, randomBytes} = require('node:crypto');
const {existsSync} = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (
  process.env.BONBON_SYNTHETIC_ONLY !== 'true' ||
  process.env.BONBON_RUN_INTEGRATION !== 'true' ||
  new URL(process.env.DATABASE_URL || 'postgresql://none/invalid').pathname !== '/bonbon_test'
) {
  throw Error('Explicit isolated bonbon_test required');
}
const inboxKey = randomBytes(32).toString('hex');
process.env.BONBON_MOCK_INBOX_KEY = inboxKey;
process.env.BONBON_SYNTHETIC_ROLE_GRANTS = 'true';
require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const sharp = require('sharp');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {BranchTransferContractService} = require('../dist/providers/ownership/ownership.service');
const {VEHICLE_OBLIGATIONS} = require('../dist/vehicles/vehicle-obligations');

let app, db, transferContract;
const syntheticObligations = new Map();
const password = 'Synthetic provider password 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (prefix = 'prov') => `${prefix}-${randomUUID()}@example.invalid`;
const bearer = (token) => ({Authorization: 'Bearer ' + token});

const post = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).post('/api/v1/' + route).set(headers).send(body);
const patch = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).patch('/api/v1/' + route).set(headers).send(body);
const get = (route, headers = {}) =>
  request(app.getHttpServer()).get('/api/v1/' + route).set(headers);

async function createUser(prefix = 'u', roles = []) {
  const contact = email(prefix);
  assert.equal((await post('auth/register', {contact, password})).status, 202);
  const inbox = await post('auth/mock-inbox', {contact, purpose: 'VERIFY'}, {'X-BonBon-Mock-Key': inboxKey});
  assert.equal(inbox.status, 200);
  assert.equal((await post('auth/verify', {contact, code: inbox.body.code, password})).status, 204);
  const login = await post('auth/login', {contact, password});
  assert.equal(login.status, 200);
  const me = await get('me', bearer(login.body.accessToken));
  assert.equal(me.status, 200);
  const accountId = me.body.id;

  for (const role of roles) {
    await db.roleGrant.create({
      data: {
        id: randomUUID(),
        accountId,
        role,
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
  }

  return {accountId, contact, token: login.body.accessToken};
}

function docPayload(kind, label) {
  return {
    kind,
    displayLabel: label,
    storageKey: `synthetic/${randomUUID()}/${kind.toLowerCase()}.pdf`,
    sha256: sha(),
    mimeType: 'application/pdf',
    sizeBytes: 12345,
  };
}

before(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]})
    .overrideProvider(VEHICLE_OBLIGATIONS)
    .useValue({resolve: async (_tx,id) => syntheticObligations.get(id) ?? 'UNKNOWN'})
    .compile();
  app = fixture.createNestApplication();
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  transferContract = app.get(BranchTransferContractService);
});
after(async () => {
  if (app) await app.close();
});

test('Vehicle drafts require a verified provider and a canonical VIN remains unique under concurrent writes', async () => {
  const user = await createUser('vehicle-c2c', ['STAFF']);
  const reviewer = await createUser('vehicle-reviewer', ['STAFF']);
  const outsider = await createUser('vehicle-outsider');
  const registered = await post('hosts/register', {legalFullName: 'Synthetic vehicle owner'}, bearer(user.token));
  assert.equal(registered.status, 201);
  const providerId = registered.body.providerId;
  const vin = 'SYN' + randomBytes(7).toString('hex').toUpperCase();
  const body = {providerId, vin, brand:'BonBon', model:'Fixture', year:2023, plate:'51A'+randomBytes(4).toString('hex'),
    color:'Trắng', seats:5, category:'Sedan', fuel:'Xăng', transmission:'AT',
    pickupLocation:'Điểm nhận xe giả lập', dailyPrice:'450000'};
  assert.equal((await post('vehicles', body, bearer(user.token))).status, 403);
  await db.c2CHost.update({where:{providerId},data:{registrationStatus:'APPROVED',verificationStatus:'APPROVED'}});
  await db.provider.update({where:{id:providerId},data:{status:'APPROVED'}});
  const drafts = await Promise.all([post('vehicles', body, bearer(user.token)),
    post('vehicles', {...body,vin:vin.toLowerCase()}, bearer(user.token))]);
  assert.deepEqual(drafts.map(r=>r.status).sort(), [201,409]);
  const draft = drafts.find(r=>r.status===201).body;
  assert.equal(draft.reviewStatus,'DRAFT');
  assert.equal(draft.depositVnd,null);
  assert.equal((await get('vehicles/public/'+draft.id)).status,404);

  const url = 'vehicles/'+draft.id;
  const reviewUrl = 'staff/vehicles/'+draft.id+'/review';
  const owner = bearer(user.token);
  const staff = bearer(reviewer.token);
  const customer = bearer(outsider.token);
  let version = draft.version;
  const submit = () => post(url+'/submit', {version}, owner);
  const review = (action, headers = staff, resolveDuplicates = false) =>
    post(reviewUrl, {version, action, reason:'Đối chiếu hồ sơ giả lập', resolveDuplicates}, headers);
  const updateVersion = (result) => {
    assert.equal(result.status, 201, JSON.stringify(result.body));
    version = result.body.version;
    return result.body;
  };
  assert.equal((await submit()).status,409);
  assert.equal((await post(url+'/listing',{version,action:'PUBLISH'},owner)).status,409);
  assert.equal((await post(url+'/price',{version,dailyPrice:'500000'},customer)).status,403);
  assert.equal((await patch(url,{...body,version,reviewStatus:'APPROVED'},owner)).status,400);

  const png = (background) => sharp({create:{width:4,height:4,channels:3,background}}).png().toBuffer();
  const upload = (kind, file, label, metadata={}) => {
    const call = request(app.getHttpServer()).post('/api/v1/'+url+'/media').set(owner)
      .field('version',String(version)).field('kind',kind).field('label',label);
    for (const [key, value] of Object.entries(metadata)) call.field(key,value);
    return call.attach('file',file,{filename:'synthetic.png',contentType:'image/png'});
  };
  assert.equal((await upload('PHOTO',Buffer.from('invalid fixture'),'Ảnh lỗi')).status,400);
  const front = updateVersion(await upload('PHOTO',await png('blue'),'Ảnh trước')).media[0].id;
  const rear = updateVersion(await upload('PHOTO',await png('red'),'Ảnh sau')).media.find(x=>x.id!==front).id;
  updateVersion(await post(url+'/photos/order',{version,photoIds:[rear,front],coverId:rear},owner));
  const doc = updateVersion(await upload('DOCUMENT',await png('#'+randomBytes(3).toString('hex')),'Đăng ký giả lập',{
    ownerName:'Chủ xe giả lập',relationType:'SOLE_OWNER',documentKind:'REGISTRATION_CERT_REF',
  })).media.find(x=>x.kind==='DOCUMENT').id;
  assert.equal((await get(url+'/media/'+doc)).status,401);
  assert.equal((await get(url+'/media/'+doc,customer)).status,403);
  assert.match((await get(url+'/media/'+doc,owner)).headers['content-disposition'],/^attachment/);
  assert.equal((await get('staff/vehicles/'+draft.id+'/media/'+doc,staff)).status,200);
  updateVersion(await submit());
  assert.equal((await review('START', customer)).status,403);
  assert.equal((await review('START', owner)).status,403);
  updateVersion(await review('START'));
  assert.equal((await post(url+'/price',{version,dailyPrice:'500000'},owner)).status,409);
  updateVersion(await review('REQUEST_CHANGES'));
  updateVersion(await upload('DOCUMENT',await png('yellow'),'Bản bổ sung',{
    ownerName:'Chủ xe giả lập',relationType:'SOLE_OWNER',documentKind:'OTHER_EVIDENCE_REF',
  }));
  updateVersion(await submit());
  updateVersion(await review('START'));
  updateVersion(await review('REJECT'));
  assert.equal((await get('vehicles/public/'+draft.id)).status,404);
  updateVersion(await submit());
  updateVersion(await review('START'));
  updateVersion(await review('NOTE'));
  updateVersion(await review('APPROVE'));
  updateVersion(await post(url+'/listing',{version,action:'PUBLISH'},owner));

  const publicRoute = 'vehicles/public/'+draft.id;
  const published = await get(publicRoute);
  assert.equal(published.status,200);
  assert.deepEqual(Object.keys(published.body).sort(),['coverId','depositStatus','depositVnd','details','id','price']);
  assert.equal(published.body.coverId,rear);
  assert.equal((await get(publicRoute+'/cover')).headers['content-type'],'image/png');
  const historicalPriceId = published.body.price.id;
  updateVersion(await post(url+'/price',{version,dailyPrice:'510000'},owner));
  assert.equal((await get(publicRoute)).body.price.dailyPrice,'510000');
  assert.equal((await db.vehiclePrice.findUnique({where:{id:historicalPriceId}})).dailyPrice.toString(),'450000');
  await assert.rejects(() => db.vehiclePrice.update({where:{id:historicalPriceId},data:{dailyPrice:'1'}}));
  const mine = await get(url,owner);
  assert.equal(mine.body.history.some(x=>x.action==='NOTE'),false);
  assert.equal((await get('staff/vehicles/'+draft.id,staff)).body.history.some(x=>x.action==='NOTE'),true);
  assert.ok(await db.auditEvent.findFirst({where:{resourceId:draft.id,action:'VEHICLE_APPROVE'}}));
  updateVersion(await post(url+'/listing',{version,action:'PAUSE'},owner));
  assert.equal((await get(publicRoute)).status,404);

  const otherHost = await post('hosts/register',{legalFullName:'Chủ xe giả lập khác'},customer);
  const otherId = otherHost.body.providerId;
  await db.c2CHost.update({where:{providerId:otherId},data:{registrationStatus:'APPROVED',verificationStatus:'APPROVED'}});
  await db.provider.update({where:{id:otherId},data:{status:'APPROVED'}});
  assert.equal((await post('vehicles',{...body,providerId:otherId},customer)).status,409);
});

test('C2C host full lifecycle: register, submit docs, prevent self-approval, resubmit, STAFF approve', async () => {
  const hostUser = await createUser('host', ['STAFF']); // even with STAFF role, CANNOT self-approve!
  const reviewer = await createUser('staff-host', ['STAFF']);
  const customer = await createUser('cust');

  // Register C2C host using existing account (no duplicate account)
  const reg = await post('hosts/register', {legalFullName: 'Nguyễn Văn Chủ Xe', city: 'TP.HCM'}, bearer(hostUser.token));
  assert.equal(reg.status, 201);
  assert.equal(reg.body.accountId, hostUser.accountId);
  assert.equal(reg.body.verificationStatus, 'DRAFT');

  // Duplicate host registration rejected
  assert.equal((await post('hosts/register', {legalFullName: 'Trùng lặp'}, bearer(hostUser.token))).status, 409);

  // Create verification v1
  const v1 = await post('hosts/me/verifications', {applicantNote: 'Lần 1'}, bearer(hostUser.token));
  assert.equal(v1.status, 201);

  // Submitting without required documents fails 400
  assert.equal((await post(`hosts/me/verifications/${v1.body.id}/submit`, {}, bearer(hostUser.token))).status, 400);

  // Attach all 3 required evidence kinds (never auto-approved!)
  for (const kind of ['IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF']) {
    const added = await post(
      `hosts/me/verifications/${v1.body.id}/documents`,
      docPayload(kind, `Tài liệu ${kind}`),
      bearer(hostUser.token),
    );
    assert.equal(added.status, 201);
  }

  const submitted = await post(`hosts/me/verifications/${v1.body.id}/submit`, {}, bearer(hostUser.token));
  assert.equal(submitted.status, 201);
  assert.equal(submitted.body.status, 'PENDING');

  // Non-STAFF cannot access staff review endpoints
  assert.equal((await get('staff/host-verifications', bearer(customer.token))).status, 403);

  // Self-approval denied even for STAFF who owns the host profile
  assert.equal(
    (await post(`staff/host-verifications/${v1.body.id}/approve`, {reason: 'Tự duyệt'}, bearer(hostUser.token))).status,
    403,
  );

  // DB-layer trigger also forbids self-review
  await assert.rejects(() =>
    db.$executeRaw`UPDATE host_verification SET reviewer_id = ${hostUser.accountId}::uuid WHERE id = ${v1.body.id}::uuid`,
  );

  // STAFF requests resubmission with reason
  const needMore = await post(
    `staff/host-verifications/${v1.body.id}/request-resubmission`,
    {reason: 'Thiếu trang sau giấy đăng ký xe giả lập'},
    bearer(reviewer.token),
  );
  assert.equal(needMore.status, 201);
  assert.equal(needMore.body.status, 'NEEDS_RESUBMISSION');

  // Host creates v2, attaches docs, submits
  const v2 = await post('hosts/me/verifications', {applicantNote: 'Gửi lại bổ sung'}, bearer(hostUser.token));
  assert.equal(v2.status, 201);
  assert.equal(v2.body.version, 2);
  for (const kind of ['IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF']) {
    assert.equal(
      (await post(`hosts/me/verifications/${v2.body.id}/documents`, docPayload(kind, `Bổ sung ${kind}`), bearer(hostUser.token))).status,
      201,
    );
  }
  assert.equal((await post(`hosts/me/verifications/${v2.body.id}/submit`, {}, bearer(hostUser.token))).status, 201);

  // STAFF starts review then approves v2
  assert.equal((await post(`staff/host-verifications/${v2.body.id}/review`, {}, bearer(reviewer.token))).status, 201);
  const approved = await post(
    `staff/host-verifications/${v2.body.id}/approve`,
    {reason: 'Đủ điều kiện C2C Host'},
    bearer(reviewer.token),
  );
  assert.equal(approved.status, 201);
  assert.equal(approved.body.status, 'APPROVED');

  // INDIVIDUAL_HOST role grant synced in DB
  const grant = await db.roleGrant.findFirst({
    where: {accountId: hostUser.accountId, role: 'INDIVIDUAL_HOST', scopeId: reg.body.providerId, revokedAt: null},
  });
  assert.ok(grant);

  // Audit events recorded
  const audits = await db.auditEvent.count({where: {resourceId: v2.body.id}});
  assert.ok(audits >= 3);
});

test('B2C business verification gate, branches, contextual employee roles, revocation, last-OWNER, and transfer contract', async () => {
  const owner = await createUser('owner', ['STAFF']); // still cannot self-review own business!
  const staff = await createUser('staff-biz', ['STAFF']);
  const emp = await createUser('emp');
  const outsider = await createUser('outsider');

  const taxCode = `03${Math.floor(10000000 + Math.random() * 89999999)}`;
  const bizRes = await post(
    'businesses',
    {
      legalName: 'Công ty TNHH Thuê Xe Test',
      taxCode,
      registeredAddress: '123 Đường Kiểm Thử, Quận 1, TP.HCM',
      representativeName: 'Lê Đại Diện',
      contactEmail: email('bizcontact'),
    },
    bearer(owner.token),
  );
  assert.equal(bizRes.status, 201);
  const businessId = bizRes.body.id;
  const vehicleBody = {providerId:bizRes.body.providerId,vin:'SYN'+randomBytes(7).toString('hex'),brand:'BonBon',
    model:'Fleet',year:2024,plate:'51B'+randomBytes(4).toString('hex'),color:'Xanh',seats:5,
    category:'Sedan',fuel:'Điện',transmission:'AT',pickupLocation:'Điểm nhận xe thử',dailyPrice:'530000'};
  assert.equal((await post('vehicles',{...vehicleBody,branchId:randomUUID()},bearer(owner.token))).status,403);

  // Pending / unverified business CANNOT create branches
  assert.equal(
    (
      await post(
        `businesses/${businessId}/branches`,
        {code: 'CN-Q1', name: 'Chi nhánh Q1', address: '123 Đường Q1, TP.HCM'},
        bearer(owner.token),
      )
    ).status,
    403,
  );

  // Submit business verification with 4 required docs
  const bv = await post(`businesses/${businessId}/verifications`, {applicantNote: 'Hồ sơ B2C'}, bearer(owner.token));
  assert.equal(bv.status, 201);
  for (const kind of [
    'BUSINESS_REGISTRATION_REF',
    'LEGAL_REPRESENTATIVE_REF',
    'BUSINESS_RIGHT_TO_OPERATE_REF',
    'VEHICLE_EXPLOITATION_RIGHT_REF',
  ]) {
    assert.equal(
      (await post(`businesses/${businessId}/verifications/${bv.body.id}/documents`, docPayload(kind, `Hồ sơ ${kind}`), bearer(owner.token))).status,
      201,
    );
  }
  assert.equal((await post(`businesses/${businessId}/verifications/${bv.body.id}/submit`, {}, bearer(owner.token))).status, 201);

  // Owner cannot self-approve even with STAFF role
  assert.equal(
    (await post(`staff/business-verifications/${bv.body.id}/approve`, {reason: 'Tự duyệt DN'}, bearer(owner.token))).status,
    403,
  );

  // Independent STAFF approves business
  const approved = await post(
    `staff/business-verifications/${bv.body.id}/approve`,
    {reason: 'Hồ sơ pháp lý hợp lệ'},
    bearer(staff.token),
  );
  assert.equal(approved.status, 201);
  assert.equal(approved.body.status, 'APPROVED');

  // Cross-business IDOR blocked for outsider
  assert.equal((await get(`businesses/${businessId}`, bearer(outsider.token))).status, 403);
  assert.equal((await get(`businesses/${businessId}/branches`, bearer(outsider.token))).status, 403);

  // Now OWNER can create multiple branches
  const b1 = await post(
    `businesses/${businessId}/branches`,
    {code: 'cn-q1', name: 'Chi nhánh Quận 1', address: '123 Đường Quận 1'},
    bearer(owner.token),
  );
  const b2 = await post(
    `businesses/${businessId}/branches`,
    {code: 'cn-q3', name: 'Chi nhánh Quận 3', address: '456 Đường Quận 3'},
    bearer(owner.token),
  );
  assert.equal(b1.status, 201);
  assert.equal(b2.status, 201);
  assert.equal(b1.body.code, 'CN-Q1');
  // Duplicate code rejected
  assert.equal(
    (await post(`businesses/${businessId}/branches`, {code: 'CN-Q1', name: 'Trùng', address: '789 Đường Trùng'}, bearer(owner.token))).status,
    409,
  );

  // Cannot propose OWNER in invitation
  assert.equal(
    (
      await post(
        `businesses/${businessId}/invitations`,
        {contact: emp.contact, assignments: [{branchId: b1.body.id, position: 'OWNER'}]},
        bearer(owner.token),
      )
    ).status,
    400,
  );

  // Invite employee as MANAGER at branch 1 AND VEHICLE_MANAGER at branch 2
  const inv = await post(
    `businesses/${businessId}/invitations`,
    {
      contact: emp.contact,
      assignments: [
        {branchId: b1.body.id, position: 'MANAGER'},
        {branchId: b2.body.id, position: 'VEHICLE_MANAGER'},
      ],
    },
    bearer(owner.token),
  );
  assert.equal(inv.status, 201);
  assert.ok(inv.body.devInviteToken);

  // Forged acceptance by outsider fails 403
  assert.equal(
    (await post(`invitations/${inv.body.id}/accept`, {token: inv.body.devInviteToken}, bearer(outsider.token))).status,
    403,
  );

  // Real invitee accepts
  const accepted = await post(`invitations/${inv.body.id}/accept`, {token: inv.body.devInviteToken}, bearer(emp.token));
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.status, 'ACCEPTED');

  // Contextual permissions check (B1.11 & B1.12):
  const b1Create = await get(
    `businesses/${businessId}/branches/${b1.body.id}/permissions/check?capability=vehicle:create_or_submit`,
    bearer(emp.token),
  );
  const b2Create = await get(
    `businesses/${businessId}/branches/${b2.body.id}/permissions/check?capability=vehicle:create_or_submit`,
    bearer(emp.token),
  );
  const b2Update = await get(
    `businesses/${businessId}/branches/${b2.body.id}/permissions/check?capability=vehicle:update_existing`,
    bearer(emp.token),
  );
  assert.equal(b1Create.body.allowed, true);
  assert.equal(b2Create.body.allowed, false); // VEHICLE_MANAGER CANNOT create/submit new vehicle!
  assert.equal(b2Update.body.allowed, true);
  const ownerCar = await post('vehicles',{...vehicleBody,branchId:b2.body.id},bearer(owner.token));
  assert.equal(ownerCar.status,201);
  const managerCar = await post('vehicles',{...vehicleBody,vin:'SYN'+randomBytes(7).toString('hex'),branchId:b1.body.id},bearer(emp.token));
  assert.equal(managerCar.status,201);
  assert.equal((await post('vehicles',{...vehicleBody,branchId:b2.body.id},bearer(emp.token))).status,403);
  const {providerId: _provider, vin: _vin, dailyPrice: _price, ...editDetails} = vehicleBody;
  const edit = await patch('vehicles/'+ownerCar.body.id,{...editDetails,version:ownerCar.body.version,color:'Trắng'},bearer(emp.token));
  assert.equal(edit.status,200);
  assert.equal((await post('vehicles/'+ownerCar.body.id+'/submit',{version:edit.body.version},bearer(emp.token))).status,403);
  assert.equal((await get('vehicles/'+ownerCar.body.id,bearer(outsider.token))).status,403);
  assert.equal((await post('vehicles/'+ownerCar.body.id+'/transfer',{
    version:edit.body.version,toBranchId:b1.body.id,reason:'Kiểm tra nghĩa vụ chưa xác định',
  },bearer(owner.token))).status,409);
  assert.equal((await db.vehicle.findUnique({where:{id:ownerCar.body.id}})).branchId,b2.body.id);
  syntheticObligations.set(ownerCar.body.id,'ACTIVE');
  const transferBody = {version:edit.body.version,toBranchId:b1.body.id,reason:'Điều chuyển xe thử nghiệm'};
  const transferRoute = 'vehicles/'+ownerCar.body.id+'/transfer';
  assert.equal((await post(transferRoute,transferBody,bearer(owner.token))).status,409);
  syntheticObligations.set(ownerCar.body.id,'CLEAR');
  assert.equal((await post(transferRoute,transferBody,bearer(emp.token))).status,403);
  const moved = await post(transferRoute,transferBody,bearer(owner.token));
  assert.equal(moved.status,201);
  assert.equal(moved.body.id,ownerCar.body.id);
  assert.equal(moved.body.vin,ownerCar.body.vin);
  assert.equal(moved.body.branchId,b1.body.id);
  const movement = await db.branchTransferHistory.findFirst({where:{vehicleRefId:ownerCar.body.id}});
  assert.equal(movement.fromBranchId,b2.body.id);
  assert.equal(movement.toBranchId,b1.body.id);
  assert.equal(movement.performedBy,owner.accountId);

  const readOnlyInvite = await post(`businesses/${businessId}/invitations`,{
    contact:outsider.contact,assignments:[
      {branchId:b1.body.id,position:'BOOKING_STAFF'},{branchId:b2.body.id,position:'HANDOVER_STAFF'},
    ],
  },bearer(owner.token));
  assert.equal(readOnlyInvite.status,201);
  assert.equal((await post(`invitations/${readOnlyInvite.body.id}/accept`,{
    token:readOnlyInvite.body.devInviteToken,
  },bearer(outsider.token))).status,201);
  assert.equal((await get('vehicles/'+ownerCar.body.id,bearer(outsider.token))).status,200);
  assert.equal((await patch('vehicles/'+ownerCar.body.id,{
    ...editDetails,version:moved.body.version,color:'Đen',
  },bearer(outsider.token))).status,403);
  assert.equal((await post('vehicles',{
    ...vehicleBody,vin:'SYN'+randomBytes(7).toString('hex'),branchId:b2.body.id,
  },bearer(outsider.token))).status,403);

  // MANAGER at branch 1 CANNOT invite MANAGER or grant OWNER
  assert.equal(
    (
      await post(
        `businesses/${businessId}/invitations`,
        {contact: outsider.contact, assignments: [{branchId: b1.body.id, position: 'MANAGER'}]},
        bearer(emp.token),
      )
    ).status,
    403,
  );

  // Employee cannot self-promote
  const empRow = await db.businessEmployee.findFirst({where: {businessId, accountId: emp.accountId}});
  assert.equal(
    (
      await post(
        `businesses/${businessId}/employees/${empRow.id}/assignments`,
        {branchId: b2.body.id, position: 'MANAGER'},
        bearer(emp.token),
      )
    ).status,
    403,
  );

  // Last-OWNER protection: OWNER cannot revoke or demote self when last owner
  const ownerRow = await db.businessEmployee.findFirst({where: {businessId, accountId: owner.accountId}});
  assert.equal(
    (await post(`businesses/${businessId}/employees/${ownerRow.id}/revoke`, {reason: 'Xóa nhầm'}, bearer(owner.token))).status,
    409,
  );
  assert.equal(
    (await patch(`businesses/${businessId}/employees/${ownerRow.id}/owner`, {isOwner: false, reason: 'Hạ nhầm'}, bearer(owner.token))).status,
    409,
  );

  // Branch transfer contract: blocks active commitment, records immutable history for OWNER
  const vehicleRefId = randomUUID();
  await assert.rejects(() =>
    db.$transaction((tx) =>
      transferContract.recordTransfer(
        tx,
        {accountId: owner.accountId, sessionId: randomUUID()},
        {
          businessId,
          vehicleRefId,
          fromBranchId: b1.body.id,
          toBranchId: b2.body.id,
          reason: 'Chuyển thử có cam kết',
          hasActiveCustomerCommitment: true,
        },
        randomUUID(),
      ),
    ),
  );
  const transferred = await db.$transaction((tx) =>
    transferContract.recordTransfer(
      tx,
      {accountId: owner.accountId, sessionId: randomUUID()},
      {
        businessId,
        vehicleRefId,
        fromBranchId: b1.body.id,
        toBranchId: b2.body.id,
        reason: 'Điều chuyển xe cân đối nhu cầu',
        hasActiveCustomerCommitment: false,
      },
      randomUUID(),
    ),
  );
  assert.ok(transferred.id);
  // History table is append-only
  await assert.rejects(() =>
    db.$executeRaw`DELETE FROM branch_transfer_history WHERE id = ${transferred.id}::uuid`,
  );

  // Immediate revocation takes effect right away
  const b1Assign = await db.branchEmployeeAssignment.findFirst({
    where: {employeeId: empRow.id, branchId: b1.body.id, position: 'MANAGER', status: 'ACTIVE'},
  });
  assert.equal(
    (
      await post(
        `businesses/${businessId}/employees/${empRow.id}/assignments/${b1Assign.id}/revoke`,
        {reason: 'Kết thúc nhiệm vụ quản lý CN1'},
        bearer(owner.token),
      )
    ).status,
    201,
  );
  const afterRevoke = await get(
    `businesses/${businessId}/branches/${b1.body.id}/permissions/check?capability=branch:manage`,
    bearer(emp.token),
  );
  assert.equal(afterRevoke.body.allowed, false);

  // Soft-deactivate branch preserves history
  const deactivated = await post(
    `businesses/${businessId}/branches/${b2.body.id}/deactivate`,
    {reason: 'Ngừng khai thác mặt bằng'},
    bearer(owner.token),
  );
  assert.equal(deactivated.status, 201);
  assert.equal(deactivated.body.status, 'INACTIVE');
});

test('ownership evidence normalizes VIN and enforces single active operator by VIN (not plate alone)', async () => {
  const user1 = await createUser('own1');
  const user2 = await createUser('own2');
  const h1 = await post('hosts/register', {legalFullName: 'Chủ Xe Một'}, bearer(user1.token));
  const h2 = await post('hosts/register', {legalFullName: 'Chủ Xe Hai'}, bearer(user2.token));
  assert.equal(h1.status, 201);
  assert.equal(h2.status, 201);

  const vin = 'RLHFE15' + String(Math.floor(1000000000 + Math.random() * 8999999999)).slice(0, 10);
  const plate = '51A-' + String(Math.floor(10000 + Math.random() * 89999));

  const ownDoc = (documentKind, label) => {
    const {kind: _ignored, ...rest} = docPayload(documentKind, label);
    return {...rest, documentKind};
  };

  const ev1 = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('REGISTRATION_CERT_REF', 'Cavet giả lập'),
      providerId: h1.body.providerId,
      vin,
      plate,
      legalOwnerName: 'Chủ Xe Một',
      relationType: 'SOLE_OWNER',
    },
    bearer(user1.token),
  );
  assert.equal(ev1.status, 201);
  assert.equal(ev1.body.normalizedVin, vin);

  // Activate operator relationship for provider 1
  await db.vehicleOperatorRelationship.create({
    data: {
      id: randomUUID(),
      providerId: h1.body.providerId,
      normalizedVin: vin,
      normalizedPlate: plate.replace('-', ''),
      relationType: 'SOLE_OWNER',
      evidenceId: ev1.body.id,
      status: 'ACTIVE',
    },
  });

  // Another provider submitting exact same VIN is blocked (409)
  const dupVin = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('AUTHORIZATION_LETTER_REF', 'Ủy quyền trùng VIN'),
      providerId: h2.body.providerId,
      vin,
      legalOwnerName: 'Chủ Xe Hai',
      relationType: 'AUTHORIZED_OPERATOR',
    },
    bearer(user2.token),
  );
  assert.equal(dupVin.status, 409);

  // Another provider submitting same plate ONLY (different VIN) is flagged for manual review, NOT auto-blocked!
  const otherVin = 'RLHFE99' + String(Math.floor(1000000000 + Math.random() * 8999999999)).slice(0, 10);
  const plateOnly = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('AUTHORIZATION_LETTER_REF', 'Xe trùng biển số giả định'),
      providerId: h2.body.providerId,
      vin: otherVin,
      plate,
      legalOwnerName: 'Chủ Xe Hai',
      relationType: 'LEASED_FROM_THIRD_PARTY',
    },
    bearer(user2.token),
  );
  assert.equal(plateOnly.status, 201);
  assert.equal(plateOnly.body.matchAdvisory, 'PLATE_ONLY_NEEDS_MANUAL_REVIEW');
});
