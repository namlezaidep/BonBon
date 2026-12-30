// Prompt 15: faults found where two modules meet. Synthetic data on bonbon_test only.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, randomBytes} = require('node:crypto');
const {existsSync} = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (process.env.BONBON_SYNTHETIC_ONLY !== 'true' || process.env.BONBON_RUN_INTEGRATION !== 'true' ||
  new URL(process.env.DATABASE_URL || 'postgresql://invalid/none').pathname !== '/bonbon_test') throw Error('Explicit isolated bonbon_test required');
process.env.BANK_ENCRYPTION_KEY = randomBytes(32).toString('hex');

require('reflect-metadata');
const request = require('supertest');
const {Test} = require('@nestjs/testing');
const {ThrottlerStorage} = require('@nestjs/throttler');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {PlatformFeesService} = require('../dist/platform-fees/platform-fees.service');
const {MockGatewayAdapter} = require('../dist/payments/gateways/mock/mock-gateway.adapter');

const {DEPOSIT_POLICY} = require('../dist/pricing/deposit-policy');
const {SYNTHETIC_MODEL, SyntheticDepositPolicy} = require('./synthetic-deposit.cjs');

let app, db, fx, finance, feePolicyId;
before(async () => {
  // One app for the file, so the per-minute request limit is lifted here only.
  const fixture = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(ThrottlerStorage)
    .useValue({increment: async () => ({totalHits: 1, timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0})})
    .overrideProvider(DEPOSIT_POLICY).useClass(SyntheticDepositPolicy).compile();
  app = fixture.createNestApplication({logger: false});
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  fx = require('./incident-fixture.cjs')(app, db);
  finance = await fx.user('si-fin', ['FINANCE']);
  const admin = await fx.user('si-adm', ['ADMIN']);
  // A synthetic rate: AP01 (the real one) is still the owner's decision. It is approved but never the active policy,
  // because rental-ops.test.cjs retires every active one while this file runs.
  const policy = await status(fx.post('admin/platform-fee-policies', admin, {code: 'SI_FEE_' + fx.hex(3), feeRateBps: 1000, description: 'Synthetic integration test rate'}), 201);
  feePolicyId = policy.id;
  await db.platformFeePolicyVersion.update({where: {id: feePolicyId}, data: {status: 'APPROVED', approvalStatus: 'APPROVED', approvedBy: admin.accountId, approvedAt: new Date()}});
});
after(() => app?.close());

const status = async (promise, code, label = '') => {const r = await promise; assert.equal(r.status, code, `${label} ${r.req.method} ${r.req.path} -> ${r.status}`); return r.body;};
const reading = {odometerKm: 200, fuelOrBatteryPct: 80, location: 'HCM'};

/** Return checked in by both parties, through the API. */
async function giveBack(trip, provider) {
  const back = await status(fx.put(`bookings/${trip.id}/return`, provider, reading), 200);
  await status(fx.post(`returns/${back.id}/provider-confirm`, provider, {}), 201);
  await status(fx.post(`returns/${back.id}/customer-confirm`, trip.customer, {}), 201);
}
async function complete(trip, provider) {
  await giveBack(trip, provider);
  await status(fx.post(`bookings/${trip.id}/complete`, provider, {}), 201);
  // Completion already recognised the fee if some policy was active; HTTP callers cannot pick one.
  await app.get(PlatformFeesService).recognizeForCompletion(null, {bookingId: trip.id, completionEventRef: 'SYN-DONE', policyVersionId: feePolicyId}, randomUUID());
}
async function completed() {
  const f = await fx.c2c();
  await complete(f.trip, f.host);
  return f;
}
async function verifiedBank(f) {
  const bank = await status(fx.post('provider/bank-accounts', f.host, {providerId: f.car.providerId, bankName: 'Ngân hàng mẫu', bankCode: 'SYN', accountNumber: '000000' + Math.floor(1e5 + Math.random() * 8e5), accountHolder: 'SYNTHETIC HOST', isPrimary: true}), 201);
  await status(fx.post(`finance/bank-accounts/${bank.id}/verify`, finance, {decision: 'VERIFY', note: 'Tài khoản giả lập'}), 201);
}
const prepare = (trip, extra = {}) => fx.post('finance/provider-payouts/prepare', finance, {bookingId: trip.id, ...extra});
const execute = (payout, body = {scenario: 'SUCCEED'}) => fx.post(`finance/provider-payouts/${payout.id}/execute`, finance, body);
const reconcile = (payout, resolution) => fx.post(`finance/provider-payouts/${payout.id}/reconcile`, finance,
  {resolution, reason: 'Đối chiếu sao kê giả lập', evidenceRef: 'SYN-STATEMENT', ...(resolution === 'MARK_SUCCEEDED' ? {externalReference: 'SYN-' + fx.hex(4)} : {})});

/** Debits minus credits per account for one booking; the whole ledger of a booking must net to zero. */
async function ledgerOf(bookingId) {
  const entries = await db.financeLedgerEntry.findMany({where: {transaction: {bookingId}}});
  const net = {};
  for (const e of entries) net[e.accountCode] = (net[e.accountCode] ?? 0n) + (e.direction === 'DEBIT' ? 1n : -1n) * BigInt(e.amount.toString());
  assert.equal(Object.values(net).reduce((a, b) => a + b, 0n), 0n, 'ledger must balance');
  return net;
}

test('a returned car that still waits for inspection keeps its branch', async () => {
  const f = await fx.b2c({});
  const {handover} = await fx.prepareHandover(f.trip, f.owner);
  await status(fx.post(`handovers/${handover.id}/customer-confirm`, f.customer, {}), 201);
  const move = async (car) => fx.post(`vehicles/${car.id}/transfer`, f.owner, {
    version: (await db.vehicle.findUniqueOrThrow({where: {id: car.id}})).version, toBranchId: f.branches.B, reason: 'Điều chuyển đội xe'});
  await status(move(f.car), 409, 'in progress');
  await giveBack(f.trip, f.owner);
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: f.trip.id}})).status, 'RETURN_PENDING_INSPECTION');
  await status(move(f.car), 409, 'waiting for inspection');
  await status(fx.post(`bookings/${f.trip.id}/complete`, f.owner, {}), 201);
  await status(move(f.car), 201, 'completed');
});

test('a payout prepared too early becomes payable once the trip and the bank account are ready', async () => {
  const f = await fx.c2c();
  const early = await status(prepare(f.trip), 201);
  assert.equal(early.status, 'WAITING_FOR_COMPLETION');
  await complete(f.trip, f.host);
  const noBank = await status(prepare(f.trip), 201, 'completed, no bank');
  assert.equal(noBank.status, 'PENDING_RECONCILIATION');
  await verifiedBank(f);
  const both = await Promise.all([prepare(f.trip), prepare(f.trip)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const ready = both.find((r) => r.status === 201).body;
  assert.equal(ready.status, 'READY');
  assert.equal(ready.recipientSnapshot.bankCode, 'SYN');
  await status(prepare(f.trip), 409, 'already ready');
  assert.equal((await status(execute(ready), 201)).status, 'SUCCEEDED');
  await status(prepare(f.trip), 409, 'already paid');
  assert.equal(await db.providerPayout.count({where: {bookingId: f.trip.id, status: {not: 'CANCELLED'}}}), 1);
  assert.equal((await ledgerOf(f.trip.id)).PROVIDER_PAYABLE, 0n);
});

test('one payout idempotency key never answers for another booking', async () => {
  const [a, b] = await Promise.all([fx.c2c(), fx.c2c()]);
  const idempotencyKey = randomUUID();
  const first = await status(prepare(a.trip, {idempotencyKey}), 201);
  assert.equal((await status(prepare(a.trip, {idempotencyKey}), 201)).id, first.id);
  await status(prepare(b.trip, {idempotencyKey}), 409);
});

test('a payout settled by reconciliation books the same transfer fee as a direct one', async () => {
  const f = await completed();
  await verifiedBank(f);
  const payout = await status(prepare(f.trip), 201);
  assert.equal((await status(execute(payout, {scenario: 'TIMEOUT', bankTransferFeeVnd: '3300'}), 201)).status, 'UNKNOWN');
  await status(reconcile(payout, 'MARK_SUCCEEDED'), 201);
  const net = await ledgerOf(f.trip.id);
  assert.equal(net.BANK_TRANSFER_FEE_EXPENSE, 3300n);
  assert.equal(net.PROVIDER_PAYABLE, 0n);
});

test('an unknown payout is not sent again until Finance states that it failed', async () => {
  const f = await completed();
  await verifiedBank(f);
  const payout = await status(prepare(f.trip), 201);
  await status(execute(payout, {scenario: 'TIMEOUT'}), 201);
  await status(reconcile(payout, 'MANUAL_REVIEW'), 201);
  await status(execute(payout), 409, 'under review');
  assert.equal(await db.providerPayoutAttempt.count({where: {payoutId: payout.id}}), 1);
  await status(reconcile(payout, 'MARK_FAILED'), 201);
  const paid = await Promise.all([1, 2].map(() => fx.post(`finance/provider-payouts/${payout.id}/retry`, finance, {scenario: 'SUCCEED'})));
  assert.deepEqual(paid.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await db.providerPayoutAttempt.count({where: {payoutId: payout.id, status: 'SUCCEEDED'}}), 1);
});

test('a dispute opened after the payout became ready stops the transfer', async () => {
  const f = await completed();
  await verifiedBank(f);
  const payout = await status(prepare(f.trip), 201);
  const d = await status(fx.post('provider/deposit-deductions', f.host, {bookingId: f.trip.id, proposedAmount: '1000000', reason: 'Trầy xước cản trước'}), 201);
  await status(fx.upload(`deposit-deductions/${d.id}/evidence`, f.host, {kind: 'DAMAGE_PHOTO', label: 'Ảnh hư hỏng'}, await fx.png()), 201);
  await status(fx.post(`provider/deposit-deductions/${d.id}/submit`, f.host, {}), 201);
  await status(fx.post(`staff/deposit-deductions/${d.id}/review`, f.staff, {decision: 'APPROVE', reviewNote: 'Đã đối chiếu ảnh'}), 201);
  const dispute = await status(fx.post(`deposit-deductions/${d.id}/dispute`, f.customer, {reason: 'Vết trầy có từ trước'}), 201);
  await status(execute(payout), 409, 'disputed');
  assert.equal(await db.providerPayoutAttempt.count({where: {payoutId: payout.id}}), 0);
  assert.equal((await db.providerPayout.findUniqueOrThrow({where: {id: payout.id}})).status, 'ON_HOLD');
  await status(fx.post(`staff/disputes/${dispute.id}/resolve`, f.staff, {resolutionAmount: '0', resolutionNote: 'Không khấu trừ'}), 201);
  const again = await status(prepare(f.trip), 201);
  assert.equal(again.status, 'READY');
  assert.equal((await status(execute(again), 201)).status, 'SUCCEEDED');
});

const ipn = (order, outcome, amountVnd = '7000000') => {
  const body = {eventId: randomUUID(), gatewayOrderId: order, gatewayTransactionId: 'SYN' + fx.hex(5), amountVnd, currency: 'VND', merchantCode: 'BONBON_MOCK', outcome, responseCode: outcome === 'SUCCEEDED' ? '00' : '24'};
  return request(app.getHttpServer()).post('/api/v1/payments/mock/ipn').set('X-BonBon-Mock-Signature', app.get(MockGatewayAdapter).signPayload(body)).send(body);
};
const checkout = async (trip) => (await status(fx.post(`bookings/${trip.id}/checkout`, trip.customer, {gateway: 'MOCK', idempotencyKey: randomUUID()}), 201));

test('money that arrives for a payment already closed as failed is recorded and can be refunded', async () => {
  const f = await fx.c2c();
  const trip = await fx.booking(f.car, f.customer, {day: 10, status: 'APPROVED_AWAITING_PAYMENT'});
  const first = await checkout(trip);
  await status(ipn(first.gatewayOrderId, 'FAILED'), 200);
  await status(ipn(first.gatewayOrderId, 'SUCCEEDED'), 200, 'success after failure');
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: trip.id}})).status, 'APPROVED_AWAITING_PAYMENT', 'a contradicted result never confirms');
  assert.equal((await db.payment.findUniqueOrThrow({where: {id: first.paymentId}})).status, 'FAILED');
  const seen = await db.paymentException.findMany({where: {paymentId: first.paymentId}});
  assert.deepEqual(seen.map((e) => [e.status, e.receivedAmount?.toString()]), [['REFUND_REQUIRED', '7000000']]);
  // The customer can still pay properly, and the stray amount goes back once.
  const second = await checkout(trip);
  await status(ipn(second.gatewayOrderId, 'SUCCEEDED'), 200);
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: trip.id}})).status, 'CONFIRMED');
  const back = {paymentId: first.paymentId, paymentExceptionId: seen[0].id, refundType: 'LATE_PAYMENT_REFUND', amount: '7000000', reason: 'Tiền về sau khi giao dịch đã đóng'};
  await status(fx.post('finance/refunds', finance, back), 201);
  await status(fx.post('finance/refunds', finance, back), 409, 'second refund');
});

test('any later answer for a partly paid payment is accepted without losing what was paid', async () => {
  const f = await fx.c2c();
  const trip = await fx.booking(f.car, f.customer, {day: 14, status: 'APPROVED_AWAITING_PAYMENT'});
  const pay = await checkout(trip);
  await status(fx.post(`payments/mock/${pay.attemptId}/simulate`, f.customer, {scenario: 'PARTIAL_RENT_ONLY'}), 200);
  await status(ipn(pay.gatewayOrderId, 'FAILED'), 200, 'failure after part payment');
  const row = await db.payment.findUniqueOrThrow({where: {id: pay.paymentId}});
  assert.deepEqual([row.status, row.paidAmount.toString()], ['PARTIALLY_PAID', '2000000']);
});

test('a booking made through the API freezes its deposit, and one overlapping approval wins', async () => {
  const f = await fx.c2c({start: false});
  const car = await fx.vehicle({providerId: f.car.providerId, ownerId: f.host.accountId, staffId: f.staff.accountId, model: SYNTHETIC_MODEL});
  const renters = [f.customer, f.outsider];
  for (const r of renters) await fx.eligible(r, f.staff);
  const asked = await Promise.all(renters.map((r) => status(fx.requestBooking(car, r, 1), 201)));
  assert.deepEqual(asked.map((b) => b.depositStatus), ['APPROVED', 'APPROVED']);
  const decided = await Promise.all(asked.map((b) => fx.post(`provider/bookings/${b.id}/approve`, f.host, {})));
  assert.deepEqual(decided.map((r) => r.status).sort(), [201, 409]);
  const won = decided.findIndex((r) => r.status === 201);
  assert.equal(await db.bookingReservation.count({where: {vehicleId: car.id, releasedAt: null}}), 1);
  const trip = {id: asked[won].id, customer: renters[won]};
  const key = randomUUID();
  const body = {gateway: 'MOCK', idempotencyKey: key};
  await status(fx.post(`bookings/${trip.id}/checkout`, trip.customer, {...body, amount: '1'}), 400, 'client amount');
  const pays = await Promise.all([1, 2].map(() => fx.post(`bookings/${trip.id}/checkout`, trip.customer, body)));
  assert.equal(await db.payment.count({where: {bookingId: trip.id}}), 1);
  const paid = pays.find((r) => r.status === 201).body;
  const row = await db.payment.findUniqueOrThrow({where: {id: paid.paymentId}, include: {allocations: true}});
  const price = await db.bookingPriceSnapshot.findUniqueOrThrow({where: {bookingId: trip.id}});
  assert.equal(price.depositAmount.toString(), '5000000');
  assert.equal(row.totalAmount.toString(), String(BigInt(price.rentAmount.toString()) + 5000000n));
  await status(ipn(paid.gatewayOrderId, 'SUCCEEDED', row.totalAmount.toString()), 200);
  assert.equal((await db.booking.findUniqueOrThrow({where: {id: trip.id}})).status, 'CONFIRMED');
});

test('without an approved deposit (AP02) the product still refuses checkout', async () => {
  const f = await fx.c2c({start: false});
  await fx.eligible(f.outsider, f.staff);
  const b = await status(fx.requestBooking(f.car, f.outsider, 3), 201);
  assert.equal(b.depositStatus, 'OWNER_APPROVAL_REQUIRED');
  await status(fx.post(`provider/bookings/${b.id}/approve`, f.host, {}), 201);
  await status(fx.post(`bookings/${b.id}/checkout`, f.outsider, {gateway: 'MOCK', idempotencyKey: randomUUID()}), 409);
  assert.equal(await db.payment.count({where: {bookingId: b.id}}), 0);
});

test('a rejected identity document blocks booking until a newer version is approved', async () => {
  const f = await fx.c2c({start: false});
  const renter = await fx.user('si-id');
  const review = (kind, version, state) => db.identityDocumentReview.create({data: {id: randomUUID(), accountId: renter.accountId, kind, version, status: state,
    reviewerId: f.staff.accountId, reason: 'Fixture', decidedAt: new Date(), validUntil: state === 'APPROVED' ? fx.later() : null}});
  const able = async () => (await status(fx.get('bookings/eligibility', renter), 200)).eligible;
  await review('CCCD', 1, 'APPROVED');
  assert.equal(await able(), false);
  await review('GPLX', 1, 'REJECTED');
  assert.equal(await able(), false);
  await status(fx.requestBooking(f.car, renter, 5), 403);
  await review('GPLX', 2, 'APPROVED');
  assert.equal(await able(), true);
  await status(fx.requestBooking(f.car, renter, 5), 201);
});

test('a completed trip counts as handed to payout only once the payout can really be paid', async () => {
  const f = await completed();
  const sync = async () => (await status(fx.post(`bookings/${f.trip.id}/completion-sync`, finance, {}), 201)).payoutSyncStatus;
  assert.equal(await sync(), 'BLOCKED_ELIGIBILITY', 'no bank account yet');
  await verifiedBank(f);
  assert.equal(await sync(), 'SYNCED');
  assert.equal(await db.providerPayout.count({where: {bookingId: f.trip.id, status: 'READY'}}), 1);
});
