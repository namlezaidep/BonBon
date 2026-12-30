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
const vnpaySecret = 'SYNTHETICVNPAYSECRET0123456789ABCDEF';
const vnpayTmn = 'BONBONTEST';
process.env.BONBON_MOCK_INBOX_KEY = inboxKey;
process.env.BONBON_SYNTHETIC_ROLE_GRANTS = 'true';
process.env.MOCK_PAYMENT_WEBHOOK_SECRET = randomBytes(32).toString('hex');
process.env.VNPAY_ENV = 'sandbox';
process.env.VNPAY_TMN_CODE = vnpayTmn;
process.env.VNPAY_HASH_SECRET = vnpaySecret;
process.env.VNPAY_RETURN_URL = 'http://localhost:4101/thanh-toan/ket-qua';

require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const sharp = require('sharp');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {MockGatewayAdapter} = require('../dist/payments/gateways/mock/mock-gateway.adapter');
const {signVnpayParams} = require('../dist/payments/gateways/vnpay/vnpay.adapter');
const {BookingSchedule} = require('../dist/bookings/booking-schedule.module');
const {RENTAL_SCHEDULE} = require('../dist/search/availability');

let app, db, mockAdapter, realSchedule;
const password = 'Synthetic payment password 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (prefix = 'pay') => `${prefix}-${randomUUID()}@example.invalid`;
const bearer = (token) => ({Authorization: 'Bearer ' + token});

const post = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).post('/api/v1/' + route).set(headers).send(body);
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
      data: {id: randomUUID(), accountId, role, effectiveAt: new Date(Date.now() - 1000)},
    });
  }
  return {accountId, contact, token: login.body.accessToken};
}

async function setupApprovedBookingFixture({depositAmount = '3000000', expired = false, dayOffset = 10} = {}) {
  const host = await createUser('pay-host');
  const staff = await createUser('pay-staff', ['STAFF']);
  const finance = await createUser('pay-finance', ['FINANCE']);
  const customer = await createUser('pay-customer');
  const other = await createUser('pay-other');

  const reg = await post('hosts/register', {legalFullName: 'Payment fixture host'}, bearer(host.token));
  assert.equal(reg.status, 201);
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
  const vin = 'PAY' + randomBytes(7).toString('hex').toUpperCase();
  const raw = await sharp({create: {width: 4, height: 4, channels: 3, background: 'green'}}).png().toBuffer();
  const priceVersionId = randomUUID();
  const policyId = randomUUID();
  const policyVersionId = randomUUID();
  const bookingId = randomUUID();
  const startAt = new Date(Date.UTC(2031, 4, dayOffset, 0, 0, 0));
  const endAt = new Date(Date.UTC(2031, 4, dayOffset + 2, 0, 0, 0));
  const depositPolicyVersionId = depositAmount !== null ? policyVersionId : null;

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({
      data: {
        id: vehicleId,
        providerId,
        providerType: 'C2C',
        vin,
        plate: '51P' + randomBytes(3).toString('hex').toUpperCase(),
        createdById: host.accountId,
        managerId: host.accountId,
        details: {
          brand: 'BonBon',
          model: 'Payment Fixture',
          year: 2026,
          color: 'Trắng',
          category: 'Sedan',
          seats: 5,
          transmission: 'AT',
          fuel: 'Điện',
          pickupLocation: 'Điểm nhận giả lập',
        },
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
        legalOwnerName: 'Fixture',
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
      data: {
        id: randomUUID(),
        providerId,
        vehicleRefId: vehicleId,
        normalizedVin: vin,
        evidenceId,
        relationType: 'SOLE_OWNER',
        status: 'ACTIVE',
      },
    });
    await tx.vehiclePrice.create({
      data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '500000'},
    });
    await tx.vehicleMedia.create({
      data: {id: randomUUID(), vehicleId, kind: 'PHOTO', label: 'Fixture', sha256: sha(), content: raw, isCover: true},
    });
    await tx.rentalPolicy.create({
      data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId},
    });
    await tx.rentalPolicyVersion.create({
      data: {
        id: policyVersionId,
        policyId,
        version: 1,
        content: 'Synthetic payment fixture policy',
        status: 'ACTIVE',
        authorId: host.accountId,
        updatedById: staff.accountId,
        effectiveAt: new Date(Date.now() - 1000),
      },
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
        pickupLocation: 'Điểm nhận giả lập',
        vehicleLabel: 'BonBon Payment Fixture',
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
        depositAmount,
        depositPolicyVersionId,
      },
    });
    await tx.bookingPolicySnapshot.create({
      data: {
        bookingId,
        policyVersionId,
        policyId,
        version: 1,
        category: 'RETURN',
        content: 'Synthetic payment fixture policy',
        source: 'PROVIDER',
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    if (expired) {
      await tx.$executeRaw`
        WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
        UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY',
          approved_at=instant.at-interval '31 minutes',
          payment_expires_at=instant.at-interval '1 minute',
          clock_checked_at=instant.at
        FROM instant WHERE id=${bookingId}::uuid
      `;
    } else {
      await tx.$executeRaw`
        WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
        UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY',
          approved_at=instant.at,
          payment_expires_at=instant.at+interval '30 minutes',
          clock_checked_at=instant.at
        FROM instant WHERE id=${bookingId}::uuid
      `;
    }
  });

  return {host, staff, finance, customer, other, vehicleId, bookingId, providerId, startAt, endAt};
}

beforeEach(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]})
    .overrideProvider(RENTAL_SCHEDULE)
    .useFactory({
      factory: (schedule) => ({read: (ids, range) => schedule.read(ids, range)}),
      inject: [BookingSchedule],
    })
    .compile();
  app = fixture.createNestApplication();
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  mockAdapter = app.get(MockGatewayAdapter);
  realSchedule = app.get(BookingSchedule);
});

afterEach(async () => {
  if (app) await app.close();
});

test('checkout blocks missing deposit snapshot, rejects tampered amounts, enforces IDOR and idempotency', async () => {
  const noDep = await setupApprovedBookingFixture({depositAmount: null, dayOffset: 1});
  const previewNoDep = await get(`bookings/${noDep.bookingId}/payments`, bearer(noDep.customer.token));
  assert.equal(previewNoDep.status, 200);
  assert.equal(previewNoDep.body.depositStatus, 'OWNER_APPROVAL_REQUIRED');
  assert.equal(previewNoDep.body.checkoutAllowed, false);
  assert.equal(
    (await post(`bookings/${noDep.bookingId}/checkout`, {gateway: 'MOCK'}, bearer(noDep.customer.token))).status,
    409,
  );

  const fx = await setupApprovedBookingFixture({depositAmount: '3000000', dayOffset: 4});
  // Frontend cannot inject amount / depositAmount / status
  assert.equal(
    (await post(`bookings/${fx.bookingId}/checkout`, {amount: 1}, bearer(fx.customer.token))).status,
    400,
  );
  // Other customer denied (IDOR)
  assert.equal(
    (await get(`bookings/${fx.bookingId}/payments`, bearer(fx.other.token))).status,
    404,
  );
  assert.equal(
    (await post(`bookings/${fx.bookingId}/checkout`, {gateway: 'MOCK'}, bearer(fx.other.token))).status,
    404,
  );

  // Concurrent double checkout returns same single payment & allocations
  const idemKey = randomUUID();
  const [c1, c2] = await Promise.all([
    post(`bookings/${fx.bookingId}/checkout`, {gateway: 'MOCK', idempotencyKey: idemKey}, bearer(fx.customer.token)),
    post(`bookings/${fx.bookingId}/checkout`, {gateway: 'MOCK', idempotencyKey: idemKey}, bearer(fx.customer.token)),
  ]);
  assert.equal(c1.status, 201);
  assert.equal(c2.status, 201);
  assert.equal(c1.body.paymentId, c2.body.paymentId);
  assert.equal(c1.body.totalAmount, '4000000');
  assert.equal(c1.body.rentAmount, '1000000');
  assert.equal(c1.body.depositAmount, '3000000');
  assert.equal(await db.payment.count({where: {bookingId: fx.bookingId}}), 1);

  // Refresh/new idempotency key while PENDING still returns existing open payment (never duplicates)
  const c3 = await post(`bookings/${fx.bookingId}/checkout`, {gateway: 'MOCK'}, bearer(fx.customer.token));
  assert.equal(c3.status, 201);
  assert.equal(c3.body.paymentId, c1.body.paymentId);
  assert.equal(c3.body.reused, true);

  // IDOR on payment detail/status
  assert.equal((await get(`payments/${c1.body.paymentId}`, bearer(fx.other.token))).status, 404);
  assert.equal((await get(`payments/${c1.body.paymentId}/status`, bearer(fx.other.token))).status, 404);
  assert.equal((await get(`payments/${c1.body.paymentId}/status`, bearer(fx.customer.token))).status, 200);

  // Cannot directly update booking to CONFIRMED without paid allocations (DB trigger!)
  await assert.rejects(() =>
    db.booking.update({where: {id: fx.bookingId}, data: {status: 'CONFIRMED'}}),
    /inconsistent|23514/i,
  );
});

test('VNPay v2.1.0 IPN validates signature, amount, order, deduplicates, and confirms booking once', async () => {
  const fx = await setupApprovedBookingFixture({depositAmount: '2500000', dayOffset: 8});
  const checkout = await post(
    `bookings/${fx.bookingId}/checkout`,
    {gateway: 'VNPAY'},
    bearer(fx.customer.token),
  );
  assert.equal(checkout.status, 201);
  assert.ok(checkout.body.paymentUrl.startsWith('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?'));
  assert.equal(checkout.body.totalAmount, '3500000');

  const txnRef = checkout.body.gatewayOrderId;
  const baseParams = {
    vnp_TmnCode: vnpayTmn,
    vnp_TxnRef: txnRef,
    vnp_TransactionNo: '14' + String(Date.now()).slice(-8) + Math.floor(10 + Math.random() * 89),
    vnp_Amount: String(3500000 * 100),
    vnp_ResponseCode: '00',
    vnp_TransactionStatus: '00',
    vnp_PayDate: '20310508101500',
  };
  const validHash = signVnpayParams(baseParams, vnpaySecret);

  // Browser return URL NEVER confirms payment or booking!
  const ret = await get(
    `payments/vnpay/return?${new URLSearchParams({...baseParams, vnp_SecureHash: validHash}).toString()}`,
  );
  assert.equal(ret.status, 200);
  assert.equal(ret.body.observationOnly, true);
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: fx.bookingId}})).status, 'APPROVED_AWAITING_PAYMENT');

  // Invalid signature -> 97
  const badSig = await get(
    `payments/vnpay/ipn?${new URLSearchParams({...baseParams, vnp_SecureHash: '0'.repeat(128)}).toString()}`,
  );
  assert.deepEqual(badSig.body, {RspCode: '97', Message: 'Invalid signature'});

  // Unknown order -> 01
  const unknownParams = {...baseParams, vnp_TxnRef: 'UNKNOWNORDER123'};
  const unknownHash = signVnpayParams(unknownParams, vnpaySecret);
  const notFound = await get(
    `payments/vnpay/ipn?${new URLSearchParams({...unknownParams, vnp_SecureHash: unknownHash}).toString()}`,
  );
  assert.deepEqual(notFound.body, {RspCode: '01', Message: 'Order not found'});

  // Wrong amount -> 04
  const badAmtParams = {...baseParams, vnp_Amount: '100000'};
  const badAmtHash = signVnpayParams(badAmtParams, vnpaySecret);
  const badAmt = await get(
    `payments/vnpay/ipn?${new URLSearchParams({...badAmtParams, vnp_SecureHash: badAmtHash}).toString()}`,
  );
  assert.deepEqual(badAmt.body, {RspCode: '04', Message: 'Invalid amount'});
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: fx.bookingId}})).status, 'APPROVED_AWAITING_PAYMENT');

  // Reset payment back to PENDING after amount mismatch exception test using a fresh booking for clean confirm test
  const fx2 = await setupApprovedBookingFixture({depositAmount: '2500000', dayOffset: 12});
  const ch2 = await post(`bookings/${fx2.bookingId}/checkout`, {gateway: 'VNPAY'}, bearer(fx2.customer.token));
  const okParams = {
    ...baseParams,
    vnp_TxnRef: ch2.body.gatewayOrderId,
    vnp_TransactionNo: '99' + String(Date.now()).slice(-8) + Math.floor(10 + Math.random() * 89),
  };
  const okHash = signVnpayParams(okParams, vnpaySecret);
  const qs = new URLSearchParams({...okParams, vnp_SecureHash: okHash}).toString();

  // Two concurrent identical IPNs -> one 00, one 02, single confirmation!
  const [r1, r2] = await Promise.all([get(`payments/vnpay/ipn?${qs}`), get(`payments/vnpay/ipn?${qs}`)]);
  assert.deepEqual([r1.body.RspCode, r2.body.RspCode].sort(), ['00', '02']);
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: fx2.bookingId}})).status, 'CONFIRMED');
  assert.equal((await db.payment.findUniqueOrThrow({where: {id: ch2.body.paymentId}})).status, 'SUCCEEDED');
  assert.equal(await db.bookingEvent.count({where: {bookingId: fx2.bookingId, action: 'CONFIRMED'}}), 1);

  // Repeat IPN -> 02
  const dup = await get(`payments/vnpay/ipn?${qs}`);
  assert.deepEqual(dup.body, {RspCode: '02', Message: 'Order already confirmed'});
});

test('partial payment, timeout, late payment after expiry, and finance reconciliation RBAC', async () => {
  // 1. Partial payment: RENTAL_FEE only -> NEVER CONFIRMED
  const partialRent = await setupApprovedBookingFixture({depositAmount: '2000000', dayOffset: 15});
  const chP = await post(
    `bookings/${partialRent.bookingId}/checkout`,
    {gateway: 'MOCK'},
    bearer(partialRent.customer.token),
  );
  const simP = await post(
    `payments/mock/${chP.body.attemptId}/simulate`,
    {scenario: 'PARTIAL_RENT_ONLY'},
    bearer(partialRent.customer.token),
  );
  assert.equal(simP.status, 200);
  assert.equal(simP.body.paymentStatus, 'PARTIALLY_PAID');
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: partialRent.bookingId}})).status, 'APPROVED_AWAITING_PAYMENT');
  assert.equal(
    await db.paymentException.count({where: {paymentId: chP.body.paymentId, exceptionType: 'PARTIAL_PAYMENT'}}),
    1,
  );

  // 2. Partial payment: DEPOSIT only -> NEVER CONFIRMED
  const partialDep = await setupApprovedBookingFixture({depositAmount: '2000000', dayOffset: 18});
  const chD = await post(
    `bookings/${partialDep.bookingId}/checkout`,
    {gateway: 'MOCK'},
    bearer(partialDep.customer.token),
  );
  const simD = await post(
    `payments/mock/${chD.body.attemptId}/simulate`,
    {scenario: 'PARTIAL_DEPOSIT_ONLY'},
    bearer(partialDep.customer.token),
  );
  assert.equal(simD.status, 200);
  assert.equal(simD.body.paymentStatus, 'PARTIALLY_PAID');
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: partialDep.bookingId}})).status, 'APPROVED_AWAITING_PAYMENT');

  // 3. Timeout -> REQUIRES_RECONCILIATION
  const timeoutFx = await setupApprovedBookingFixture({depositAmount: '2000000', dayOffset: 21});
  const chT = await post(
    `bookings/${timeoutFx.bookingId}/checkout`,
    {gateway: 'MOCK'},
    bearer(timeoutFx.customer.token),
  );
  const simT = await post(
    `payments/mock/${chT.body.attemptId}/simulate`,
    {scenario: 'TIMEOUT'},
    bearer(timeoutFx.customer.token),
  );
  assert.equal(simT.body.paymentStatus, 'REQUIRES_RECONCILIATION');

  // 4. Late callback after booking deadline expired -> booking stays EXPIRED, payment REFUND_REQUIRED
  const lateFx = await setupApprovedBookingFixture({depositAmount: '2000000', dayOffset: 24});
  const chLate = await post(
    `bookings/${lateFx.bookingId}/checkout`,
    {gateway: 'MOCK'},
    bearer(lateFx.customer.token),
  );
  assert.equal(chLate.status, 201);
  // Expire booking deadline cleanly in fixture DB (never changing OS clock)
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`
      WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
      UPDATE booking SET status='EXPIRED', updated_at=instant.at
      FROM instant WHERE id=${lateFx.bookingId}::uuid
    `;
    await tx.$executeRaw`
      UPDATE booking_reservation SET released_at=clock_timestamp()
      WHERE booking_id=${lateFx.bookingId}::uuid AND released_at IS NULL
    `;
  });
  const latePayload = {
    eventId: 'late-evt-' + randomUUID(),
    gatewayOrderId: chLate.body.gatewayOrderId,
    gatewayTransactionId: 'LATE-TXN-' + randomUUID().slice(0, 8),
    merchantCode: 'BONBON_MOCK',
    currency: 'VND',
    amountVnd: chLate.body.totalAmount,
    outcome: 'SUCCEEDED',
    responseCode: '00',
    paidAt: new Date().toISOString(),
  };
  const lateRes = await post('payments/mock/ipn', latePayload, {
    'x-bonbon-mock-signature': mockAdapter.signPayload(latePayload),
  });
  assert.equal(lateRes.status, 200);
  assert.equal(lateRes.body.paymentStatus, 'REFUND_REQUIRED');
  assert.equal(lateRes.body.exceptionType, 'LATE_PAYMENT_AFTER_EXPIRY');
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: lateFx.bookingId}})).status, 'EXPIRED');
  assert.ok((await db.bookingReservation.findUniqueOrThrow({where: {bookingId: lateFx.bookingId}})).releasedAt);

  // Checkout blocked on expired booking
  assert.equal(
    (await post(`bookings/${lateFx.bookingId}/checkout`, {gateway: 'MOCK'}, bearer(lateFx.customer.token))).status,
    409,
  );

  // 5. Reconciliation RBAC & audit trail
  assert.equal((await get('staff/payments', bearer(lateFx.customer.token))).status, 403);
  assert.equal((await get('staff/payment-reconciliation', bearer(lateFx.staff.token))).status, 200);
  const excList = await get('staff/payment-exceptions', bearer(lateFx.finance.token));
  assert.equal(excList.status, 200);
  const timeoutExc = excList.body.items.find((e) => e.paymentId === chT.body.paymentId);
  assert.ok(timeoutExc);

  // STAFF cannot resolve finance reconciliation
  assert.equal(
    (
      await post(
        `staff/payment-reconciliation/${chT.body.paymentId}/resolve`,
        {
          exceptionId: timeoutExc.id,
          resolution: 'MARK_FAILED',
          reason: 'Synthetic staff denied test',
          evidenceRef: 'REF-001',
        },
        bearer(lateFx.staff.token),
      )
    ).status,
    403,
  );

  // FINANCE resolves cleanly with immutable reconciliation log + audit event
  const resolved = await post(
    `staff/payment-reconciliation/${chT.body.paymentId}/resolve`,
    {
      exceptionId: timeoutExc.id,
      resolution: 'MARK_FAILED',
      reason: 'Gateway confirmed transaction did not settle',
      evidenceRef: 'RECON-2026-001',
    },
    bearer(lateFx.finance.token),
  );
  assert.equal(resolved.status, 201);
  assert.equal(resolved.body.paymentStatus, 'FAILED');
  assert.equal(await db.paymentReconciliationLog.count({where: {paymentId: chT.body.paymentId}}), 1);
  assert.equal(
    await db.auditEvent.count({
      where: {resourceId: chT.body.paymentId, action: 'PAYMENT_RECONCILIATION_MARK_FAILED'},
    }),
    1,
  );
});
