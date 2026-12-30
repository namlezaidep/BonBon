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
const password = 'Synthetic finance password 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (p = 'fin') => `${p}-${randomUUID()}@example.invalid`;
const bearer = (t) => ({Authorization: 'Bearer ' + t});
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

async function createPaidBookingFixture({completed = true, dayOffset = 1} = {}) {
  const host = await createUser('fp-host');
  const staff = await createUser('fp-staff', ['STAFF']);
  const admin = await createUser('fp-admin', ['ADMIN']);
  const finance = await createUser('fp-fin', ['FINANCE']);
  const ic = await createUser('fp-ic', ['STAFF'], 'INTERNAL_CONTROL');
  const customer = await createUser('fp-cust');

  const reg = await post('hosts/register', {legalFullName: 'Finance Test Host'}, bearer(host.token));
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
  const vin = 'FPB' + randomBytes(7).toString('hex').toUpperCase();
  const raw = await sharp({create: {width: 4, height: 4, channels: 3, background: 'olive'}}).png().toBuffer();
  const startAt = new Date(Date.UTC(2034, 3, dayOffset, 0, 0, 0));
  const endAt = new Date(Date.UTC(2034, 3, dayOffset + 2, 0, 0, 0));

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({data: {id: vehicleId, providerId, providerType: 'C2C', vin, plate: '51F' + randomBytes(3).toString('hex').toUpperCase(), createdById: host.accountId, managerId: host.accountId, details: {brand: 'BonBon', model: 'FinanceCar', year: 2026, color: 'Xám', category: 'Sedan', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
    await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'Host', operatorType: 'C2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: sha(), mimeType: 'image/png', sizeBytes: raw.length, verificationStatus: 'APPROVED', submittedBy: host.accountId}});
    await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
    await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '1000000'}});
    await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId}});
    await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'Fixture', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
    await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon FinanceCar', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
    await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '1000000', rentalDays: 2, rentAmount: '2000000', currency: 'VND', depositAmount: '5000000', depositPolicyVersionId: policyVersionId}});
    await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'Fixture', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
    await tx.payment.create({data: {id: paymentId, bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '7000000', paidAmount: '7000000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '2000000', paidAmount: '2000000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '5000000', paidAmount: '5000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
    await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
  });
  if (completed) {
    // Drive real Prompt 12 contract/handover/return/completion rows so DB triggers pass legitimately!
    await db.$transaction(async (tx) => {
      const contractId = randomUUID();
      const handoverId = randomUUID();
      const returnId = randomUUID();
      const now = new Date();
      await tx.rentalContract.create({data: {id: contractId, contractCode: 'CTR-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, version: 1, status: 'PENDING_CUSTOMER_ACCEPTANCE', snapshotJson: {bookingId}, snapshotHash: sha(), legalReviewStatus: 'LEGAL_REVIEW_REQUIRED', createdBy: host.accountId, issuedAt: now}});
      await tx.rentalContractAcceptance.create({data: {id: randomUUID(), contractId, acceptedBy: customer.accountId, snapshotHash: sha(), method: 'IN_APP_CONFIRMATION', legalStatus: 'LEGAL_REVIEW_REQUIRED', acceptedAt: now}});
      await tx.rentalContract.update({where: {id: contractId}, data: {status: 'ACTIVE'}});
      await tx.vehicleHandover.create({data: {id: handoverId, handoverCode: 'HND-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, contractId, status: 'HANDOVER_COMPLETED', actualAt: now, location: 'HCM', handedOverBy: host.accountId, receivedBy: customer.accountId, odometerKm: 1000, fuelOrBatteryPct: 90, checklistJson: {}, providerConfirmedAt: now, customerConfirmedAt: now, completedAt: now}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'IN_PROGRESS'}});
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await tx.vehicleReturn.create({data: {id: returnId, returnCode: 'RET-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, handoverId, status: 'RETURN_COMPLETED', actualAt: now, location: 'HCM', returnedBy: customer.accountId, receivedBy: host.accountId, odometerKm: 1100, fuelOrBatteryPct: 85, checklistJson: {}, comparisonJson: {hasIssues: false}, providerConfirmedAt: now, customerConfirmedAt: now, completedAt: now}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'RETURN_PENDING_INSPECTION'}});
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await tx.rentalCompletionEvent.create({data: {id: randomUUID(), completionCode: 'CMP-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, handoverId, returnId, confirmedBy: host.accountId, completedAt: now, feeSyncStatus: 'PENDING', payoutSyncStatus: 'PENDING'}});
      await tx.rentalContract.update({where: {id: contractId}, data: {status: 'COMPLETED'}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'COMPLETED'}});
    });
  }

  return {host, staff, admin, finance, ic, customer, providerId, bookingId, paymentId};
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

test('fee policy, recognition excluding deposit, fee adjustment, bank encryption, strict B1.30 payout RBAC, retry/UNKNOWN, ledger & recon', async () => {
  const notDone = await createPaidBookingFixture({completed: false, dayOffset: 1});
  const fx = await createPaidBookingFixture({completed: true, dayOffset: 5});

  // 1. Draft policy (test-only rate 800 bps = 8.00%) -> blocked until Admin approves/activates!
  const policyDraft = await post(
    'admin/platform-fee-policies',
    {code: 'TEST_FEE_' + randomBytes(3).toString('hex').toUpperCase(), feeRateBps: 800, description: 'Synthetic test fee policy only'},
    bearer(fx.admin.token),
  );
  assert.equal(policyDraft.status, 201);
  assert.equal(policyDraft.body.approvalStatus, 'OWNER_APPROVAL_REQUIRED');

  // Cannot recognize fee on CONFIRMED (uncompleted) booking!
  assert.equal((await post('admin/platform-fee-policies/' + policyDraft.body.id + '/activate', {}, bearer(fx.admin.token))).status, 201);
  assert.equal((await post('finance/platform-fees/recognize', {bookingId: notDone.bookingId, completionEventRef: 'TRIP-ND'}, bearer(fx.finance.token))).status, 409);

  // Payout preview on uncompleted booking returns WAITING_FOR_COMPLETION & blocks execute
  const waitPo = await post('finance/provider-payouts/prepare', {bookingId: notDone.bookingId}, bearer(fx.finance.token));
  assert.equal(waitPo.status, 201);
  assert.equal(waitPo.body.status, 'WAITING_FOR_COMPLETION');
  assert.equal((await post(`finance/provider-payouts/${waitPo.body.id}/execute`, {scenario: 'SUCCEED'}, bearer(fx.finance.token))).status, 409);

  // 2. Recognize fee on COMPLETED booking -> excludes 5,000,000 deposit! 8% of 2,000,000 = 160,000 VND
  const snap = await post('finance/platform-fees/recognize', {bookingId: fx.bookingId, completionEventRef: 'TRIP-DONE-01'}, bearer(fx.finance.token));
  assert.equal(snap.status, 201);
  assert.equal(snap.body.grossEligibleRentalAmount, '2000000');
  assert.equal(snap.body.feeAmount, '160000');

  // Snapshot is immutable (DB trigger!)
  await assert.rejects(() => db.platformFeeSnapshot.update({where: {id: snap.body.id}, data: {feeAmount: '1'}}));

  // 3. Post-completion partial refund creates separate fee adjustment (8% of 500,000 = 40,000 VND)
  const rfd = await post('finance/refunds', {paymentId: fx.paymentId, refundType: 'POST_COMPLETION_REFUND', amount: '500000', reason: 'Goodwill post-trip refund'}, bearer(fx.finance.token));
  assert.equal(rfd.status, 201);
  assert.equal((await post(`finance/platform-fees/${snap.body.id}/adjust`, {refundId: rfd.body.id, refundedRentalAmount: '500001', reason: 'More than was refunded'}, bearer(fx.finance.token))).status, 409);
  const adj = await post(`finance/platform-fees/${snap.body.id}/adjust`, {refundId: rfd.body.id, refundedRentalAmount: '500000', reason: 'Proportional fee reversal'}, bearer(fx.finance.token));
  assert.equal(adj.status, 201);
  assert.equal(adj.body.adjustmentFeeAmount, '40000');

  // 4. Bank account encrypted at rest, masked in response, edit resets verification!
  const bank = await post('provider/bank-accounts', {providerId: fx.providerId, bankName: 'Vietcombank', bankCode: 'VCB', accountNumber: '012345678901', accountHolder: 'NGUYEN TEST', isPrimary: true}, bearer(fx.host.token));
  assert.equal(bank.status, 201);
  assert.equal(bank.body.accountNumberMasked, '**** **** 8901');
  const dbBank = await db.providerBankAccount.findUniqueOrThrow({where: {id: bank.body.id}});
  assert.ok(!dbBank.accountNumberEncrypted.includes('012345678901'));

  // ADMIN CANNOT verify bank or execute payout (B1.30: Finance only!)
  assert.equal((await post(`finance/bank-accounts/${bank.body.id}/verify`, {decision: 'VERIFY', note: 'Admin forbidden'}, bearer(fx.admin.token))).status, 403);
  assert.equal((await post(`finance/bank-accounts/${bank.body.id}/verify`, {decision: 'VERIFY', note: 'IC forbidden'}, bearer(fx.ic.token))).status, 403);
  assert.equal((await post(`finance/bank-accounts/${bank.body.id}/verify`, {decision: 'VERIFY', note: 'Finance verified OK'}, bearer(fx.finance.token))).status, 201);

  // Updating bank resets status to PENDING
  const updBank = await put(`provider/bank-accounts/${bank.body.id}`, {providerId: fx.providerId, bankName: 'Vietcombank', bankCode: 'VCB', accountNumber: '999988887777', accountHolder: 'NGUYEN TEST', isPrimary: true}, bearer(fx.host.token));
  assert.equal(updBank.body.verificationStatus, 'PENDING');
  assert.equal((await post(`finance/bank-accounts/${bank.body.id}/verify`, {decision: 'VERIFY', note: 'Re-verified'}, bearer(fx.finance.token))).status, 201);

  // 5. Prepare payout -> READY (2,000,000 - (160,000 - 40,000) = 1,880,000 VND)
  const po = await post('finance/provider-payouts/prepare', {bookingId: fx.bookingId}, bearer(fx.finance.token));
  assert.equal(po.status, 201);
  assert.equal(po.body.status, 'READY');
  assert.equal(po.body.netAmount, '1880000');

  // Duplicate payout prevented
  assert.equal((await post('finance/provider-payouts/prepare', {bookingId: fx.bookingId}, bearer(fx.finance.token))).status, 409);

  // ADMIN & IC CANNOT execute payout (B1.30!)
  assert.equal((await post(`finance/provider-payouts/${po.body.id}/execute`, {scenario: 'SUCCEED'}, bearer(fx.admin.token))).status, 403);
  assert.equal((await post(`finance/provider-payouts/${po.body.id}/execute`, {scenario: 'SUCCEED'}, bearer(fx.ic.token))).status, 403);

  // FAIL -> RETRY -> TIMEOUT (UNKNOWN) -> RETRY BLOCKED -> RECONCILE SUCCEEDED (with BonBon transfer fee)
  const failed = await post(`finance/provider-payouts/${po.body.id}/execute`, {scenario: 'FAIL', bankTransferFeeVnd: '3300'}, bearer(fx.finance.token));
  assert.equal(failed.body.status, 'FAILED');
  const timeout = await post(`finance/provider-payouts/${po.body.id}/retry`, {scenario: 'TIMEOUT'}, bearer(fx.finance.token));
  assert.equal(timeout.body.status, 'UNKNOWN');
  // NEVER retry while UNKNOWN!
  assert.equal((await post(`finance/provider-payouts/${po.body.id}/retry`, {scenario: 'SUCCEED'}, bearer(fx.finance.token))).status, 409);
  // Reconcile UNKNOWN -> SUCCEEDED
  const settled = await post(`finance/provider-payouts/${po.body.id}/reconcile`, {resolution: 'MARK_SUCCEEDED', externalReference: 'BANK-PO-777', reason: 'Bank statement confirmed payout settled', evidenceRef: 'STMT-2026-01'}, bearer(fx.finance.token));
  assert.equal(settled.body.status, 'SUCCEEDED');

  // 6. Ledger balances & immutability + Reconciliation import
  const ledger = await get('finance/ledger?bookingId=' + fx.bookingId, bearer(fx.ic.token));
  assert.equal(ledger.status, 200);
  assert.ok(ledger.body.transactions.length >= 3);
  await assert.rejects(() => db.financeLedgerEntry.deleteMany({}));

  const recon = await post('finance/reconciliation/import', {
    kind: 'PAYOUT',
    notes: 'Test statement',
    items: [
      {referenceCode: po.body.payoutCode, externalAmount: '1880000'},
      {referenceCode: 'PO-MISSING', externalAmount: '100000'},
    ],
  }, bearer(fx.finance.token));
  assert.equal(recon.status, 201);
  assert.equal(recon.body.matchedItems, 1);
  assert.equal(recon.body.mismatchedItems, 1);
});
