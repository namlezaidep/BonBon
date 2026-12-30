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
process.env.MOCK_PAYMENT_WEBHOOK_SECRET = randomBytes(32).toString('hex');

require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const sharp = require('sharp');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {DisputeSlaWorker} = require('../dist/deposit-deductions/dispute-sla.worker');
const {BookingSchedule} = require('../dist/bookings/booking-schedule.module');
const {RENTAL_SCHEDULE} = require('../dist/search/availability');

let app, db, slaWorker;
const password = 'Synthetic aftercare password 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (prefix = 'aft') => `${prefix}-${randomUUID()}@example.invalid`;
const bearer = (token) => ({Authorization: 'Bearer ' + token});

const sendFile = (route, fields, headers) => request(app.getHttpServer()).post('/api/v1/' + route).set(headers).field(fields);
const post = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).post('/api/v1/' + route).set(headers).send(body);
const get = (route, headers = {}) =>
  request(app.getHttpServer()).get('/api/v1/' + route).set(headers);

async function createUser(prefix = 'u', roles = [], profile = null) {
  const contact = email(prefix);
  assert.equal((await post('auth/register', {contact, password})).status, 202);
  const inbox = await post('auth/mock-inbox', {contact, purpose: 'VERIFY'}, {'X-BonBon-Mock-Key': inboxKey});
  assert.equal(inbox.status, 200);
  assert.equal((await post('auth/verify', {contact, code: inbox.body.code, password})).status, 204);
  const login = await post('auth/login', {contact, password});
  const me = await get('me', bearer(login.body.accessToken));
  const accountId = me.body.id;
  for (const role of roles) {
    await db.roleGrant.create({
      data: {id: randomUUID(), accountId, role, profile, effectiveAt: new Date(Date.now() - 1000)},
    });
  }
  return {accountId, contact, token: login.body.accessToken};
}

async function createConfirmedPaidFixture(dayOffset = 1) {
  const host = await createUser('aft-host');
  const staff = await createUser('aft-staff', ['STAFF']);
  const finance = await createUser('aft-fin', ['FINANCE']);
  const ic = await createUser('aft-ic', ['STAFF'], 'INTERNAL_CONTROL');
  const customer = await createUser('aft-cust');
  const other = await createUser('aft-other');

  await db.verifiedContact.create({
    data: {
      id: randomUUID(),
      accountId: customer.accountId,
      kind: 'PHONE',
      normalized: '+849' + String(Math.floor(10000000 + Math.random() * 89999999)),
      verifiedAt: new Date(),
    },
  });

  const reg = await post('hosts/register', {legalFullName: 'Aftercare Host'}, bearer(host.token));
  const providerId = reg.body.providerId;
  const hostRow = await db.c2CHost.update({
    where: {providerId},
    data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'},
  });
  await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
  await db.hostVerification.create({
    data: {
      id: randomUUID(),
      hostId: hostRow.id,
      version: 1,
      status: 'APPROVED',
      reviewerId: staff.accountId,
      decidedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400_000),
    },
  });

  const vehicleId = randomUUID();
  const evidenceId = randomUUID();
  const priceVersionId = randomUUID();
  const policyId = randomUUID();
  const policyVersionId = randomUUID();
  const bookingId = randomUUID();
  const paymentId = randomUUID();
  const vin = 'AFT' + randomBytes(7).toString('hex').toUpperCase();
  const raw = await sharp({create: {width: 4, height: 4, channels: 3, background: 'teal'}}).png().toBuffer();
  const startAt = new Date(Date.UTC(2033, 1, dayOffset, 0, 0, 0));
  const endAt = new Date(Date.UTC(2033, 1, dayOffset + 2, 0, 0, 0));

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({
      data: {
        id: vehicleId,
        providerId,
        providerType: 'C2C',
        vin,
        plate: '51R' + randomBytes(3).toString('hex').toUpperCase(),
        createdById: host.accountId,
        managerId: host.accountId,
        details: {brand: 'BonBon', model: 'Aftercare', year: 2026, color: 'Bạc', category: 'Sedan', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'},
        reviewStatus: 'APPROVED',
        listingStatus: 'PUBLISHED',
        operationStatus: 'READY',
      },
    });
    await tx.vehicleOwnershipEvidence.create({
      data: {
        id: evidenceId,
        providerId,
        vehicleRefId: vehicleId,
        normalizedVin: vin,
        legalOwnerName: 'Host',
        operatorType: 'C2C',
        relationType: 'SOLE_OWNER',
        documentKind: 'REGISTRATION_CERT_REF',
        storageKey: 'fixture/' + evidenceId,
        sha256: sha(),
        mimeType: 'image/png',
        sizeBytes: raw.length,
        verificationStatus: 'APPROVED',
        submittedBy: host.accountId,
      },
    });
    await tx.vehicleOperatorRelationship.create({
      data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'},
    });
    await tx.vehiclePrice.create({
      data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '500000'},
    });
    await tx.rentalPolicy.create({
      data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId},
    });
    await tx.rentalPolicyVersion.create({
      data: {id: policyVersionId, policyId, version: 1, content: 'Fixture', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)},
    });
    await tx.booking.create({
      data: {
        id: bookingId,
        code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(),
        requestKey: randomUUID(),
        customerId: customer.accountId,
        vehicleId,
        providerId,
        startAt,
        endAt,
        pickupLocation: 'HCM',
        vehicleLabel: 'BonBon Aftercare',
        status: 'REQUESTED',
        clockStatus: 'NOT_APPLICABLE',
      },
    });
    await tx.bookingPriceSnapshot.create({
      data: {
        bookingId,
        priceVersionId,
        priceVersion: 1,
        priceEffectiveAt: new Date(Date.now() - 1000),
        snapshotAt: new Date(),
        dailyPrice: '500000',
        rentalDays: 2,
        rentAmount: '1000000',
        currency: 'VND',
        depositAmount: '3000000',
        depositPolicyVersionId: policyVersionId,
      },
    });
    await tx.bookingPolicySnapshot.create({
      data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'Fixture', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)},
    });
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    await tx.$executeRaw`
      WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
      UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY',
        approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at
      FROM instant WHERE id=${bookingId}::uuid
    `;
    await tx.payment.create({
      data: {
        id: paymentId,
        bookingId,
        paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(),
        idempotencyKey: randomUUID(),
        totalAmount: '4000000',
        paidAmount: '4000000',
        currency: 'VND',
        gateway: 'MOCK',
        depositPolicyVersionId: policyVersionId,
        status: 'SUCCEEDED',
        expiresAt: new Date(Date.now() + 1800_000),
        paidAt: new Date(),
        allocations: {
          create: [
            {id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '1000000', paidAmount: '1000000', status: 'SUCCEEDED', paidAt: new Date()},
            {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '3000000', paidAmount: '3000000', status: 'SUCCEEDED', paidAt: new Date()},
          ],
        },
      },
    });
    await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
  });

  return {host, staff, finance, ic, customer, other, bookingId, paymentId, raw};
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
  slaWorker = app.get(DisputeSlaWorker);
});

afterEach(async () => {
  if (app) await app.close();
});

test('refund ceiling, idempotency, timeout reconciliation, and RBAC prevent over-refunds', async () => {
  const fx = await createConfirmedPaidFixture(2);

  // Customer and IC cannot create/execute refunds
  assert.equal((await post('finance/refunds', {paymentId: fx.paymentId, refundType: 'DEPOSIT_REFUND', amount: '1000000', reason: 'Denied test'}, bearer(fx.customer.token))).status, 403);
  assert.equal((await post('finance/refunds', {paymentId: fx.paymentId, refundType: 'DEPOSIT_REFUND', amount: '1000000', reason: 'Denied IC test'}, bearer(fx.ic.token))).status, 403);

  // Concurrent duplicate refund creation with same idempotencyKey -> single record
  const idem = randomUUID();
  const [r1, r2] = await Promise.all([
    post('finance/refunds', {paymentId: fx.paymentId, idempotencyKey: idem, refundType: 'DEPOSIT_REFUND', amount: '2500000', reason: 'Partial deposit refund'}, bearer(fx.finance.token)),
    post('finance/refunds', {paymentId: fx.paymentId, idempotencyKey: idem, refundType: 'DEPOSIT_REFUND', amount: '2500000', reason: 'Partial deposit refund'}, bearer(fx.finance.token)),
  ]);
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  assert.equal(r1.body.id, r2.body.id);

  // Over-refund rejected (paid 4,000,000, reserved 2,500,000 -> 2,000,000 exceeds remaining 1,500,000!)
  assert.equal(
    (await post('finance/refunds', {paymentId: fx.paymentId, refundType: 'RENTAL_FEE_REFUND', amount: '2000000', reason: 'Over refund attempt'}, bearer(fx.finance.token))).status,
    409,
  );

  // Approve and simulate TIMEOUT -> REQUIRES_RECONCILIATION -> reconcile SUCCEEDED
  assert.equal((await post(`finance/refunds/${r1.body.id}/review`, {action: 'APPROVE', note: 'Approved by finance'}, bearer(fx.finance.token))).status, 201);
  const exec = await post(`finance/refunds/${r1.body.id}/execute`, {scenario: 'TIMEOUT'}, bearer(fx.finance.token));
  assert.equal(exec.status, 201);
  assert.equal(exec.body.status, 'REQUIRES_RECONCILIATION');

  const rec = await post(`finance/refunds/${r1.body.id}/reconcile`, {resolution: 'MARK_SUCCEEDED', gatewayReference: 'BANK-REF-1234', reason: 'Bank confirmed settlement manually'}, bearer(fx.finance.token));
  assert.equal(rec.status, 201);
  assert.equal(rec.body.status, 'SUCCEEDED');

  // Cannot execute already-succeeded refund again
  assert.equal((await post(`finance/refunds/${r1.body.id}/execute`, {scenario: 'SUCCEED'}, bearer(fx.finance.token))).status, 409);

  // Customer sees own refund, other gets 404
  assert.equal((await get(`refunds/${r1.body.id}`, bearer(fx.customer.token))).status, 200);
  assert.equal((await get(`refunds/${r1.body.id}`, bearer(fx.other.token))).status, 404);
});

test('deduction, dispute 24h deadline, SLA escalation 48h->24h->24h->OVERDUE, phone B1.65, and IC read-only', async () => {
  const fx = await createConfirmedPaidFixture(8);

  // Exceeding held deposit rejected
  assert.equal(
    (await post('provider/deposit-deductions', {bookingId: fx.bookingId, proposedAmount: '3500000', reason: 'Too high claim'}, bearer(fx.host.token))).status,
    409,
  );

  // Create draft, reject bad MIME, upload valid PNG evidence, submit
  const draft = await post('provider/deposit-deductions', {bookingId: fx.bookingId, proposedAmount: '800000', reason: 'Trầy xước cản trước'}, bearer(fx.host.token));
  assert.equal(draft.status, 201);
  assert.equal(
    (await sendFile(`deposit-deductions/${draft.body.id}/evidence`, {kind: 'DAMAGE_PHOTO', label: 'Bad'}, bearer(fx.host.token)).attach('file', fx.raw, {filename: 'x.exe', contentType: 'application/x-msdownload'})).status,
    400,
  );
  const ev = await sendFile(`deposit-deductions/${draft.body.id}/evidence`, {kind: 'DAMAGE_PHOTO', label: 'Ảnh cản trước'}, bearer(fx.host.token)).attach('file', fx.raw, {filename: 'x.png', contentType: 'image/png'});
  assert.equal(ev.status, 201);
  assert.equal((await post(`provider/deposit-deductions/${draft.body.id}/submit`, {}, bearer(fx.host.token))).status, 201);

  // Evidence is immutable (DB trigger blocks delete!)
  await assert.rejects(() => db.depositDeductionEvidence.delete({where: {id: ev.body.id}}));

  // IC cannot review deductions
  assert.equal(
    (await post(`staff/deposit-deductions/${draft.body.id}/review`, {decision: 'APPROVE', reviewNote: 'IC forbidden'}, bearer(fx.ic.token))).status,
    403,
  );

  // Staff partially approves 500,000 -> starts confirmed 24h dispute window
  const reviewed = await post(`staff/deposit-deductions/${draft.body.id}/review`, {decision: 'PARTIALLY_APPROVE', approvedAmount: '500000', reviewNote: 'Chỉ duyệt mức sửa thực tế'}, bearer(fx.staff.token));
  assert.equal(reviewed.status, 201);
  assert.equal(reviewed.body.status, 'PARTIALLY_APPROVED');
  assert.ok(reviewed.body.notifiedAt && reviewed.body.notificationDeliveryId && reviewed.body.disputeDeadlineAt);

  // Customer disputes within 24h -> SLA Level 1 (48h)
  const opened = await post(`deposit-deductions/${draft.body.id}/dispute`, {reason: 'Vết trầy có sẵn trước khi nhận xe'}, bearer(fx.customer.token));
  assert.equal(opened.status, 201);
  assert.equal(opened.body.escalationLevel, 1);

  // Phone fallback B1.65: first call allowed, immediate second call blocked (< 2h gap!)
  const p1 = await post(`staff/disputes/${opened.body.id}/phone-attempts`, {outcome: 'NO_ANSWER', note: 'Call 1'}, bearer(fx.staff.token));
  assert.equal(p1.status, 201);
  assert.equal((await post(`staff/disputes/${opened.body.id}/phone-attempts`, {outcome: 'NO_ANSWER', note: 'Too soon'}, bearer(fx.staff.token))).status, 409);

  // IC reads SLA + adds recommendation note, CANNOT resolve dispute
  assert.equal((await get('internal-control/sla', bearer(fx.ic.token))).status, 200);
  assert.equal((await post(`internal-control/disputes/${opened.body.id}/notes`, {noteType: 'RECOMMENDATION', content: 'Cần đối chiếu ảnh bàn giao'}, bearer(fx.ic.token))).status, 201);
  assert.equal((await post(`staff/disputes/${opened.body.id}/resolve`, {resolutionAmount: '0', resolutionNote: 'IC forbidden resolve'}, bearer(fx.ic.token))).status, 403);

  // Simulate SLA expiry: Level 1 -> Level 2 -> Level 3 -> SERIOUSLY_OVERDUE (never auto-refunds!)
  await db.customerDispute.update({where: {id: opened.body.id}, data: {currentSlaDueAt: new Date(Date.now() - 1000)}});
  await slaWorker.runSweep();
  assert.equal((await db.customerDispute.findUniqueOrThrow({where: {id: opened.body.id}})).escalationLevel, 2);

  await db.customerDispute.update({where: {id: opened.body.id}, data: {currentSlaDueAt: new Date(Date.now() - 1000)}});
  await slaWorker.runSweep();
  assert.equal((await db.customerDispute.findUniqueOrThrow({where: {id: opened.body.id}})).escalationLevel, 3);

  await db.customerDispute.update({where: {id: opened.body.id}, data: {currentSlaDueAt: new Date(Date.now() - 1000)}});
  await slaWorker.runSweep();
  assert.equal((await db.customerDispute.findUniqueOrThrow({where: {id: opened.body.id}})).status, 'SERIOUSLY_OVERDUE');
  assert.equal(await db.refund.count({where: {bookingId: fx.bookingId}}), 0);

  // Staff resolves dispute to 200,000 -> auto-queues DEPOSIT_REFUND request for 2,800,000 (PENDING_REVIEW)
  const res = await post(`staff/disputes/${opened.body.id}/resolve`, {resolutionAmount: '200000', resolutionNote: 'Giảm trừ sau khi xem ảnh gốc'}, bearer(fx.staff.token));
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'RESOLVED');
  assert.ok(res.body.refundRequest);
  assert.equal(res.body.refundRequest.amount, '2800000');
  assert.equal(res.body.refundRequest.status, 'PENDING_REVIEW');

  // Auto-finalize check: deduction WITHOUT delivery proof cannot finalize
  const fx2 = await createConfirmedPaidFixture(14);
  const d2 = await post('provider/deposit-deductions', {bookingId: fx2.bookingId, proposedAmount: '400000', reason: 'Mất thẻ từ'}, bearer(fx2.host.token));
  await sendFile(`deposit-deductions/${d2.body.id}/evidence`, {kind: 'INSPECTION_NOTE', label: 'Note'}, bearer(fx2.host.token)).attach('file', fx2.raw, {filename: 'x.png', contentType: 'image/png'});
  await post(`provider/deposit-deductions/${d2.body.id}/submit`, {}, bearer(fx2.host.token));
  await post(`staff/deposit-deductions/${d2.body.id}/review`, {decision: 'APPROVE', reviewNote: 'Approved'}, bearer(fx2.staff.token));
  await db.depositDeduction.update({where: {id: d2.body.id}, data: {disputeDeadlineAt: new Date(Date.now() - 1000)}});
  await slaWorker.runSweep();
  assert.equal((await db.depositDeduction.findUniqueOrThrow({where: {id: d2.body.id}})).status, 'FINALIZED');
  assert.equal((await db.depositDeduction.findUniqueOrThrow({where: {id: d2.body.id}})).finalizedReason, 'DEADLINE_EXPIRED_NO_DISPUTE');
});
