const {test, beforeEach, afterEach} = require('node:test');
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
process.env.BANK_ENCRYPTION_KEY = randomBytes(32).toString('hex');

require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const sharp = require('sharp');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {BookingSchedule} = require('../dist/bookings/booking-schedule.module');
const {RENTAL_SCHEDULE} = require('../dist/search/availability');

let app, db;
const password = 'Synthetic rental ops 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (p = 'rop') => `${p}-${randomUUID()}@example.invalid`;
const bearer = (t) => ({Authorization: 'Bearer ' + t});
const sendFile = (r, fields, h) => request(app.getHttpServer()).post('/api/v1/' + r).set(h).field(fields);
const post = (r, b = {}, h = {}) => request(app.getHttpServer()).post('/api/v1/' + r).set(h).send(b);
const put = (r, b = {}, h = {}) => request(app.getHttpServer()).put('/api/v1/' + r).set(h).send(b);
const get = (r, h = {}) => request(app.getHttpServer()).get('/api/v1/' + r).set(h);

async function createUser(prefix, roles = [], profile = null) {
  const contact = email(prefix);
  assert.equal((await post('auth/register', {contact, password})).status, 202);
  const inbox = await post('auth/mock-inbox', {contact, purpose: 'VERIFY'}, {'X-BonBon-Mock-Key': inboxKey});
  assert.equal((await post('auth/verify', {contact, code: inbox.body.code, password})).status, 204);
  const login = await post('auth/login', {contact, password});
  const me = await get('me', bearer(login.body.accessToken));
  for (const role of roles) {
    await db.roleGrant.create({data: {id: randomUUID(), accountId: me.body.id, role, profile, effectiveAt: new Date(Date.now() - 1000)}});
  }
  return {accountId: me.body.id, contact, token: login.body.accessToken};
}

async function createC2CBookingFixture({confirmed = true, paid = true, dayOffset = 1} = {}) {
  const host = await createUser('ro-host');
  const staff = await createUser('ro-staff', ['STAFF']);
  const admin = await createUser('ro-admin', ['ADMIN']);
  const finance = await createUser('ro-fin', ['FINANCE']);
  const ic = await createUser('ro-ic', ['STAFF'], 'INTERNAL_CONTROL');
  const customer = await createUser('ro-cust');
  const outsider = await createUser('ro-out');

  const reg = await post('hosts/register', {legalFullName: 'Rental Ops Host'}, bearer(host.token));
  const providerId = reg.body.providerId;
  const hostRow = await db.c2CHost.update({where: {providerId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
  await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
  await db.hostVerification.create({data: {id: randomUUID(), hostId: hostRow.id, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: new Date(Date.now() + 86400_000)}});

  const vehicleId = randomUUID();
  const evidenceId = randomUUID();
  const priceVersionId = randomUUID();
  const policyId = randomUUID();
  const policyVersionId = randomUUID();
  const bookingId = randomUUID();
  const paymentId = randomUUID();
  const vin = 'RPB' + randomBytes(7).toString('hex').toUpperCase();
  const rawPng = await sharp({create: {width: 4, height: 4, channels: 3, background: 'teal'}}).png().toBuffer();
  const startAt = new Date(Date.UTC(2035, 2, dayOffset, 0, 0, 0));
  const endAt = new Date(Date.UTC(2035, 2, dayOffset + 2, 0, 0, 0));

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({data: {id: vehicleId, providerId, providerType: 'C2C', vin, plate: '51H' + randomBytes(3).toString('hex').toUpperCase(), createdById: host.accountId, managerId: host.accountId, details: {brand: 'BonBon', model: 'OpsCar', year: 2026, color: 'Xanh', category: 'SUV', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
    await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'Host', operatorType: 'C2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: sha(), mimeType: 'image/png', sizeBytes: rawPng.length, verificationStatus: 'APPROVED', submittedBy: host.accountId}});
    await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
    await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '1000000'}});
    await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId}});
    await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'Ops fixture policy', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
    await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon OpsCar', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
    await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '1000000', rentalDays: 2, rentAmount: '2000000', currency: 'VND', depositAmount: '5000000', depositPolicyVersionId: policyVersionId}});
    await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'Ops fixture policy', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
    if (paid) {
      await tx.payment.create({data: {id: paymentId, bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '7000000', paidAmount: '7000000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '2000000', paidAmount: '2000000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '5000000', paidAmount: '5000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
    }
    if (confirmed) {
      await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
    }
  });

  return {host, staff, admin, finance, ic, customer, outsider, providerId, vehicleId, bookingId, paymentId, rawPng};
}

beforeEach(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]})
    .overrideProvider(RENTAL_SCHEDULE)
    .useFactory({factory: (s) => ({read: (ids, range) => s.read(ids, range)}), inject: [BookingSchedule]})
    .compile();
  app = fixture.createNestApplication();
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
});

afterEach(async () => {
  if (app) await app.close();
});

test('full lifecycle: contract version/accept, handover, return comparison, clean completion & Prompt 11 outbox sync', async () => {
  const f = await createC2CBookingFixture({dayOffset: 1});

  // Unrelated customer cannot view completion-check (IDOR guard)
  assert.equal((await get(`bookings/${f.bookingId}/completion-check`, bearer(f.outsider.token))).status, 404);

  // Handover blocked before contract is ACTIVE
  assert.equal((await put(`bookings/${f.bookingId}/handover`, {odometerKm: 1000, fuelOrBatteryPct: 90, location: 'HCM'}, bearer(f.host.token))).status, 409);

  // Internal Control cannot issue contract
  assert.equal((await post('contracts', {bookingId: f.bookingId}, bearer(f.ic.token))).status, 403);

  // Issue contract v1
  const c1 = await post('contracts', {bookingId: f.bookingId}, bearer(f.host.token));
  assert.equal(c1.status, 201);
  assert.equal(c1.body.status, 'PENDING_CUSTOMER_ACCEPTANCE');
  assert.equal(c1.body.legalReviewStatus, 'LEGAL_REVIEW_REQUIRED');

  // Snapshot immutability trigger rejects direct SQL overwrite
  await assert.rejects(() => db.$executeRaw`UPDATE rental_contract SET snapshot_json='{}'::jsonb WHERE id=${c1.body.id}::uuid`);

  // Provider cannot accept on behalf of customer
  assert.equal((await post(`contracts/${c1.body.id}/accept`, {}, bearer(f.host.token))).status, 404);

  // Revise v1 -> v2 supersedes v1
  const c2 = await post(`contracts/${c1.body.id}/revise`, {changeReason: 'Update pickup note'}, bearer(f.host.token));
  assert.equal(c2.status, 201);
  assert.equal(c2.body.version, 2);
  assert.equal(c2.body.previousVersionId, c1.body.id);
  assert.equal((await db.rentalContract.findUnique({where: {id: c1.body.id}})).status, 'SUPERSEDED');

  // Customer accepts v2 -> ACTIVE
  const acc = await post(`contracts/${c2.body.id}/accept`, {}, bearer(f.customer.token));
  assert.equal(acc.status, 201);
  assert.equal(acc.body.status, 'ACTIVE');
  assert.equal(acc.body.acceptance.legalStatus, 'LEGAL_REVIEW_REQUIRED');

  // Handover draft + evidence upload + reject executable MIME
  const h = await put(`bookings/${f.bookingId}/handover`, {
    odometerKm: 10000,
    fuelOrBatteryPct: 90,
    location: 'HCM District 1',
    damages: ['Minor bumper scratch'],
    accessories: ['Spare key', 'Registration copy'],
  }, bearer(f.host.token));
  assert.equal(h.status, 200);
  assert.equal((await sendFile(`handovers/${h.body.id}/evidence`, {
    kind: 'OVERVIEW_PHOTO',
    label: 'Bad exe',
  }, bearer(f.host.token)).attach('file', Buffer.from('MZ'), {filename: 'x.exe', contentType: 'application/x-msdownload'})).status, 400);
  const hEv = await sendFile(`handovers/${h.body.id}/evidence`, {
    kind: 'OVERVIEW_PHOTO',
    label: 'Front photo',
  }, bearer(f.host.token)).attach('file', f.rawPng, {filename: 'x.png', contentType: 'image/png'});
  assert.equal(hEv.status, 201);

  // Evidence delete denied by DB trigger
  await assert.rejects(() => db.$executeRaw`DELETE FROM vehicle_handover_evidence WHERE id=${hEv.body.id}::uuid`);

  // Handover two-party confirmation -> booking IN_PROGRESS
  assert.equal((await post(`handovers/${h.body.id}/provider-confirm`, {}, bearer(f.host.token))).status, 201);
  const hDone = await post(`handovers/${h.body.id}/customer-confirm`, {}, bearer(f.customer.token));
  assert.equal(hDone.status, 201);
  assert.equal(hDone.body.bookingStatus, 'IN_PROGRESS');

  // Double handover rejected
  assert.equal((await put(`bookings/${f.bookingId}/handover`, {odometerKm: 10001, fuelOrBatteryPct: 90, location: 'HCM'}, bearer(f.host.token))).status, 409);

  // Cannot complete before return
  assert.equal((await post(`bookings/${f.bookingId}/complete`, {}, bearer(f.host.token))).status, 409);

  // Return checklist compares against handover snapshot
  const ret = await put(`bookings/${f.bookingId}/return`, {
    odometerKm: 10250,
    fuelOrBatteryPct: 80,
    location: 'HCM District 1',
    damages: ['Minor bumper scratch'],
    accessories: ['Spare key', 'Registration copy'],
  }, bearer(f.host.token));
  assert.equal(ret.status, 200);
  assert.equal(ret.body.comparisonJson.odometerDeltaKm, 250);
  assert.equal(ret.body.comparisonJson.fuelDeltaPct, -10);
  assert.equal(ret.body.comparisonJson.hasIssues, false);

  // Return two-party confirmation -> RETURN_PENDING_INSPECTION (NOT COMPLETED yet)
  assert.equal((await post(`returns/${ret.body.id}/provider-confirm`, {}, bearer(f.host.token))).status, 201);
  const rDone = await post(`returns/${ret.body.id}/customer-confirm`, {}, bearer(f.customer.token));
  assert.equal(rDone.status, 201);
  assert.equal(rDone.body.bookingStatus, 'RETURN_PENDING_INSPECTION');

  // Ensure no leftover ACTIVE approved fee policy from earlier test runs in persistent bonbon_test
  await db.platformFeePolicyVersion.updateMany({
    where: {status: 'ACTIVE'},
    data: {status: 'RETIRED', retiredAt: new Date()},
  });

  // Complete trip with NO active approved fee policy -> booking STILL completes safely (BLOCKED_POLICY)
  const cmp1 = await post(`bookings/${f.bookingId}/complete`, {}, bearer(f.host.token));
  assert.equal(cmp1.status, 201);
  assert.equal((await db.booking.findUnique({where: {id: f.bookingId}})).status, 'COMPLETED');
  assert.equal((await db.rentalContract.findUnique({where: {id: c2.body.id}})).status, 'COMPLETED');
  assert.equal(cmp1.body.feeSyncStatus, 'BLOCKED_POLICY');
  assert.equal(cmp1.body.payoutSyncStatus, 'PENDING');

  // Idempotent duplicate completion returns exact same completionCode
  const cmp2 = await post(`bookings/${f.bookingId}/complete`, {}, bearer(f.host.token));
  assert.equal(cmp2.body.completionCode, cmp1.body.completionCode);

  // Activate a test-only uniform platform fee policy (10% = 1000 bps) and sync via FINANCE
  const pDraft = await post('admin/platform-fee-policies', {code: 'OPS_FEE_' + randomBytes(3).toString('hex').toUpperCase(), feeRateBps: 1000, description: 'Synthetic test-only uniform platform fee policy'}, bearer(f.admin.token));
  assert.equal(pDraft.status, 201);
  assert.equal((await post(`admin/platform-fee-policies/${pDraft.body.id}/activate`, {}, bearer(f.admin.token))).status, 201);

  const synced = await post(`bookings/${f.bookingId}/completion-sync`, {}, bearer(f.finance.token));
  assert.equal(synced.status, 201);
  assert.equal(synced.body.feeSyncStatus, 'SYNCED');
  // Payout requires verified bank account so eligibility may block cleanly without crashing
  assert.ok(['SYNCED', 'BLOCKED_ELIGIBILITY'].includes(synced.body.payoutSyncStatus));

  const feeSnap = await db.platformFeeSnapshot.findUnique({where: {bookingId: f.bookingId}});
  assert.ok(feeSnap);
  assert.equal(feeSnap.grossEligibleRentalAmount.toString(), '2000000'); // Excludes 5M deposit!
  assert.equal(feeSnap.feeAmount.toString(), '200000');

  // Retrying sync does NOT create duplicate snapshots
  await post(`bookings/${f.bookingId}/completion-sync`, {}, bearer(f.finance.token));
  assert.equal(await db.platformFeeSnapshot.count({where: {bookingId: f.bookingId}}), 1);
});

test('unpaid booking cannot issue contract; open deposit deduction blocks completion; return flags new damage', async () => {
  const unpaid = await createC2CBookingFixture({confirmed: false, paid: false, dayOffset: 6});
  assert.equal((await post('contracts', {bookingId: unpaid.bookingId}, bearer(unpaid.host.token))).status, 409);

  const f = await createC2CBookingFixture({dayOffset: 10});
  const c = await post('contracts', {bookingId: f.bookingId}, bearer(f.host.token));
  await post(`contracts/${c.body.id}/accept`, {}, bearer(f.customer.token));
  const h = await put(`bookings/${f.bookingId}/handover`, {odometerKm: 5000, fuelOrBatteryPct: 100, location: 'HCM', accessories: ['Key']}, bearer(f.host.token));
  await post(`handovers/${h.body.id}/provider-confirm`, {}, bearer(f.host.token));
  await post(`handovers/${h.body.id}/customer-confirm`, {}, bearer(f.customer.token));
  const ret = await put(`bookings/${f.bookingId}/return`, {odometerKm: 5100, fuelOrBatteryPct: 60, location: 'HCM', damages: ['Rear dent'], accessories: []}, bearer(f.host.token));
  assert.equal(ret.body.comparisonJson.hasIssues, true);
  assert.deepEqual(ret.body.comparisonJson.newDamages, ['Rear dent']);
  assert.deepEqual(ret.body.comparisonJson.missingAccessories, ['Key']);
  await post(`returns/${ret.body.id}/provider-confirm`, {}, bearer(f.host.token));
  await post(`returns/${ret.body.id}/customer-confirm`, {}, bearer(f.customer.token));

  // Create open deposit deduction -> blocks completion
  const ded = await post('provider/deposit-deductions', {
    bookingId: f.bookingId,
    proposedAmount: '500000',
    reason: 'Rear dent observed at return',
  }, bearer(f.host.token));
  assert.equal(ded.status, 201);

  const check = await get(`bookings/${f.bookingId}/completion-check`, bearer(f.host.token));
  assert.equal(check.status, 200);
  assert.equal(check.body.eligible, false);
  assert.ok(check.body.blockers.includes('OPEN_DEPOSIT_DEDUCTION'));
  assert.equal((await post(`bookings/${f.bookingId}/complete`, {}, bearer(f.host.token))).status, 409);
});

test('B2C branch isolation blocks Branch B handover staff from handing over Branch A vehicle', async () => {
  const owner = await createUser('b2c-own');
  const staffA = await createUser('b2c-sa');
  const staffB = await createUser('b2c-sb');
  const opsStaff = await createUser('b2c-ops', ['STAFF']);
  const customer = await createUser('b2c-cust');

  const taxCode = '03' + String(Math.floor(10000000 + Math.random() * 89999999));
  const reg = await post('businesses', {
    legalName: 'Rental Ops B2C Co',
    taxCode,
    registeredAddress: '123 Duong Mau, Quan 1, TP. Ho Chi Minh',
    representativeName: 'Tran Dai Dien',
  }, bearer(owner.token));
  assert.equal(reg.status, 201);
  const {id: businessId, providerId} = reg.body;
  await db.business.update({where: {id: businessId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
  await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
  await db.businessVerification.create({data: {id: randomUUID(), businessId, version: 1, status: 'APPROVED', reviewerId: opsStaff.accountId, decidedAt: new Date(), expiresAt: new Date(Date.now() + 86400_000)}});

  const brA = await post(`businesses/${businessId}/branches`, {code: 'CN-A-' + randomBytes(2).toString('hex').toUpperCase(), name: 'Branch A', address: '123 Q1 HCM'}, bearer(owner.token));
  assert.equal(brA.status, 201);
  const brB = await post(`businesses/${businessId}/branches`, {code: 'CN-B-' + randomBytes(2).toString('hex').toUpperCase(), name: 'Branch B', address: '456 Q7 HCM'}, bearer(owner.token));
  assert.equal(brB.status, 201);
  const empA = await db.businessEmployee.create({data: {id: randomUUID(), businessId, accountId: staffA.accountId, status: 'ACTIVE', isOwner: false}});
  const empB = await db.businessEmployee.create({data: {id: randomUUID(), businessId, accountId: staffB.accountId, status: 'ACTIVE', isOwner: false}});
  await db.branchEmployeeAssignment.create({data: {id: randomUUID(), businessId, branchId: brA.body.id, employeeId: empA.id, position: 'HANDOVER_STAFF', status: 'ACTIVE'}});
  await db.branchEmployeeAssignment.create({data: {id: randomUUID(), businessId, branchId: brB.body.id, employeeId: empB.id, position: 'HANDOVER_STAFF', status: 'ACTIVE'}});

  const vehicleId = randomUUID();
  const evidenceId = randomUUID();
  const priceVersionId = randomUUID();
  const policyId = randomUUID();
  const policyVersionId = randomUUID();
  const bookingId = randomUUID();
  const vin = 'BRB' + randomBytes(7).toString('hex').toUpperCase();
  const startAt = new Date(Date.UTC(2035, 4, 1, 0, 0, 0));
  const endAt = new Date(Date.UTC(2035, 4, 3, 0, 0, 0));

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({data: {id: vehicleId, providerId, businessId, branchId: brA.body.id, providerType: 'B2C', vin, plate: '51K' + randomBytes(3).toString('hex').toUpperCase(), createdById: owner.accountId, managerId: owner.accountId, details: {brand: 'BonBon', model: 'BranchA', year: 2026, color: 'Đen', category: 'Sedan', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'Q1 HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
    await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'B2C Co', operatorType: 'B2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: sha(), mimeType: 'image/png', sizeBytes: 12, verificationStatus: 'APPROVED', submittedBy: owner.accountId}});
    await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
    await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: owner.accountId, version: 1, dailyPrice: '900000'}});
    await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: owner.accountId}});
    await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'B2C policy', status: 'ACTIVE', authorId: owner.accountId, updatedById: opsStaff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
    await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, businessId, branchId: brA.body.id, startAt, endAt, pickupLocation: 'Q1 HCM', vehicleLabel: 'BonBon BranchA', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
    await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '900000', rentalDays: 2, rentAmount: '1800000', currency: 'VND', depositAmount: '3000000', depositPolicyVersionId: policyVersionId}});
    await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'B2C policy', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: owner.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
    await tx.payment.create({data: {id: randomUUID(), bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '4800000', paidAmount: '4800000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '1800000', paidAmount: '1800000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '3000000', paidAmount: '3000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
    await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
  });

  const c = await post('contracts', {bookingId}, bearer(owner.token));
  assert.equal(c.status, 201);
  assert.equal((await post(`contracts/${c.body.id}/accept`, {}, bearer(customer.token))).status, 201);

  // Branch B staff DENIED on Branch A vehicle!
  const denied = await put(`bookings/${bookingId}/handover`, {odometerKm: 100, fuelOrBatteryPct: 90, location: 'Q1 HCM'}, bearer(staffB.token));
  assert.ok([403, 404].includes(denied.status));

  // Branch A staff ALLOWED on Branch A vehicle!
  const allowed = await put(`bookings/${bookingId}/handover`, {odometerKm: 100, fuelOrBatteryPct: 90, location: 'Q1 HCM'}, bearer(staffA.token));
  assert.equal(allowed.status, 200);
});
