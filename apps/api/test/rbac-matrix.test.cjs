// Who reaches which action, for every role on one B2C booking and one C2C booking.
// Expectations come from BUSINESS_POSITION_CAPABILITIES, docs/modules/incidents/RBAC.md and B1.30, not from the code's behaviour.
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
const {Test} = require('@nestjs/testing');
const {ThrottlerStorage} = require('@nestjs/throttler');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');

let app, db, fx, internal;
before(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(ThrottlerStorage)
    .useValue({increment: async () => ({totalHits: 1, timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0})}).compile();
  app = fixture.createNestApplication({logger: false});
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  fx = require('./incident-fixture.cjs')(app, db);
  const [ST, AD, FI, IC] = await Promise.all([fx.user('rb-st', ['STAFF']), fx.user('rb-ad', ['ADMIN']), fx.user('rb-fi', ['FINANCE']), fx.user('rb-ic', ['STAFF'], 'INTERNAL_CONTROL')]);
  internal = {ST, AD, FI, IC};
});
after(() => app?.close());

const ok = async (p) => {const r = await p; assert.ok(r.status < 300, `${r.req.method} ${r.req.path} -> ${r.status}`); return r.body;};
const reason = 'Lý do kiểm thử ma trận quyền', note = reason;
const checklist = {odometerKm: 100, fuelOrBatteryPct: 90, location: 'HCM'};
const bank = {bankName: 'Synthetic Bank', bankCode: 'SYN', accountNumber: '9000000042', accountHolder: 'SYNTHETIC HOLDER', isPrimary: true};
const HOLDER = bank.accountHolder;

/** Records every action of the case, each created by a role that is allowed to. */
async function prepare(s, provider) {
  const {ST, FI} = internal;
  const png = await fx.png();
  s.payment = await db.payment.findFirstOrThrow({where: {bookingId: s.trip.id}});
  s.incident = await ok(fx.post('incidents', provider, {requestKey: randomUUID(), bookingId: s.trip.id, category: 'VEHICLE_DAMAGE', severity: 'LOW', description: 'Va quệt khi giao xe'}));
  s.photo = await ok(fx.upload(`incidents/${s.incident.id}/evidence`, provider, {kind: 'DAMAGE_PHOTO', label: 'Ảnh hư hỏng'}, png));
  s.policy = await ok(fx.post(`vehicles/${s.car.id}/insurance-policies`, provider, {insurerName: 'Synthetic Insurer', policyNumber: 'SYN-POLICY-' + fx.hex(4), insuranceType: 'OTHER', insuredParty: 'SYNTHETIC INSURED', effectiveDate: '2026-01-01', expirationDate: '2036-01-01'}));
  await ok(fx.upload(`insurance-policies/${s.policy.id}/documents`, provider, {label: 'Bản chụp'}, fx.pdf(), 'application/pdf'));
  const {version} = await db.vehicleInsurancePolicy.findUniqueOrThrow({where: {id: s.policy.id}});
  await ok(fx.post(`insurance-policies/${s.policy.id}/review`, ST, {version, status: 'VERIFIED', note}));
  await ok(fx.post(`incidents/${s.incident.id}/status`, ST, {version: 1, status: 'ACKNOWLEDGED', reason}));
  await ok(fx.post(`incidents/${s.incident.id}/triage`, ST, {version: 2, category: 'VEHICLE_DAMAGE', severity: 'LOW', reason}));
  s.claim = await ok(fx.post(`incidents/${s.incident.id}/claims`, ST, {requestKey: randomUUID(), policyId: s.policy.id}));
  s.bank = await ok(fx.post('provider/bank-accounts', provider, {...bank, providerId: s.car.providerId}));
  const deduct = async (amount) => {
    const d = await ok(fx.post('provider/deposit-deductions', provider, {bookingId: s.trip.id, proposedAmount: amount, reason}));
    await ok(fx.upload(`deposit-deductions/${d.id}/evidence`, provider, {kind: 'DAMAGE_PHOTO', label: 'Ảnh hư hỏng'}, png));
    return d;
  };
  s.draft = await deduct('1000');
  s.submitted = await deduct('1000');
  await ok(fx.post(`provider/deposit-deductions/${s.submitted.id}/submit`, provider, {}));
  const disputed = await deduct('1000');
  await ok(fx.post(`provider/deposit-deductions/${disputed.id}/submit`, provider, {}));
  await ok(fx.post(`staff/deposit-deductions/${disputed.id}/review`, ST, {decision: 'APPROVE', reviewNote: note}));
  s.disputed = disputed;
  s.dispute = await ok(fx.post(`deposit-deductions/${disputed.id}/dispute`, s.customer, {reason}));
  s.refund = await ok(fx.post('finance/refunds', FI, {paymentId: s.payment.id, refundType: 'DEPOSIT_REFUND', amount: '1000', reason}));
  s.flag = await db.vehicleSafetyFlag.findFirst({where: {vehicleId: s.car.id}});
  s.png = png;
}

// CU customer · CX other customer · HX other C2C host · OW business owner · MA manager · VM vehicle manager · BS booking staff · HS handover staff
// MB/BB/HB manager, booking and handover staff of another branch · ST staff · AD admin · FI finance · IC Internal Control
// C2C booking: HO its host. "PV" stands for OW, MA (B2C) or HO (C2C).
const any = randomUUID();
const read = [
  // booking, contract, handover, return
  ['bookings/:trip', 'CU'], ['provider/bookings/:trip', 'PV BS'], ['staff/bookings/:trip', 'ST AD'],
  // Handover staff hold handover:read but these two views ask for booking:read: an open question, not widened here.
  ['bookings/:trip/lifecycle', 'CU PV BS ST AD FI IC'], ['bookings/:trip/completion-check', 'CU PV BS ST AD FI IC'], ['staff/operations', 'ST AD IC'],
  // payment, refund, deduction, dispute
  ['bookings/:trip/payments', 'CU'], ['payments/:payment', 'CU'], ['payments/:payment/status', 'CU'], ['staff/payments/:payment', 'ST AD FI'], ['staff/payment-reconciliation', 'ST AD FI'],
  ['refunds/:refund', 'CU'], ['staff/refunds/:refund', 'ST AD FI IC'], ['finance/refunds/reconciliation', 'ST AD FI IC'], ['staff/refund-policies', 'ST AD FI IC'],
  ['staff/deposit-deductions', 'ST AD FI IC'], ['staff/disputes', 'ST AD FI IC'], ['disputes/:dispute', 'CU ST AD FI IC'], ['internal-control/sla', 'ST AD FI IC'],
  // fee, payout, ledger
  ['finance/platform-fees', 'ST AD FI IC'], ['admin/platform-fee-policies', 'ST AD FI IC'], ['finance/bank-accounts', 'ST AD FI IC'], ['finance/provider-payouts', 'ST AD FI IC'],
  ['finance/ledger', 'ST AD FI IC'], ['finance/reconciliation', 'ST AD FI IC'], ['admin/financial-overview', 'ST AD FI IC'],
  // incident, evidence, insurance
  ['incidents/:incident', 'CU PV VM ST AD FI IC'], ['incidents/:incident/financials', 'PV VM ST AD FI IC'], ['staff/incidents', 'ST AD IC'], ['finance/incidents', 'FI IC'],
  ['case-evidence/:photo/content', 'CU PV VM ST AD'], ['vehicles/:car/incidents', 'PV VM ST AD IC'],
  ['vehicles/:car/insurance-policies', 'PV VM ST AD IC'], ['insurance-policies', 'ST AD IC'], ['insurance-claims/:claim', 'CU PV VM ST AD FI IC'], ['insurance-claims', 'ST AD FI IC'],
];
const write = [
  ['post', 'contracts', {bookingId: ':trip'}, 'PV BS ST AD'],
  ['post', 'contracts/:contract/revise', {changeReason: reason}, 'PV BS ST AD'],
  ['post', 'contracts/:contract/accept', {}, 'CU'],
  ['upload', 'handovers/:handover/evidence', {kind: 'OVERVIEW_PHOTO', label: 'Ảnh'}, 'PV HS'],
  ['post', 'handovers/:handover/provider-confirm', {}, 'PV HS'],
  ['put', 'bookings/:trip/handover', checklist, 'PV HS'],
  ['post', 'handovers/:handover/customer-confirm', {}, 'CU'],
  ['put', 'bookings/:trip/return', checklist, 'PV HS'],
  ['post', 'bookings/:trip/complete', {}, 'PV HS ST AD'],
  ['post', 'bookings/:trip/cancel', {}, 'CU'],
  ['post', 'bookings/:trip/checkout', {}, 'CU'],
  ['post', 'provider/bookings/:trip/approve', {}, 'PV BS'],
  ['post', 'provider/bookings/:trip/reject', {reason}, 'PV BS'],
  ['post', 'provider/deposit-deductions', {bookingId: ':trip', proposedAmount: '1000', reason}, 'PV BS'],
  ['upload', 'deposit-deductions/:draft/evidence', {kind: 'DAMAGE_PHOTO', label: 'Ảnh'}, 'PV BS'],
  ['post', 'provider/deposit-deductions/:draft/submit', {}, 'PV BS'],
  ['post', 'staff/deposit-deductions/:submitted/review', {decision: 'APPROVE', reviewNote: note}, 'ST AD'],
  ['post', 'deposit-deductions/:submitted/accept', {}, 'CU'],
  ['post', 'deposit-deductions/:submitted/dispute', {reason}, 'CU'],
  ['post', 'internal-control/disputes/:dispute/notes', {noteType: 'RECOMMENDATION', content: note}, 'AD IC'],
  ['post', 'staff/disputes/:dispute/resolve', {resolutionAmount: '0', resolutionNote: note}, 'ST AD'],
  ['post', 'finance/refunds', {paymentId: ':payment', refundType: 'DEPOSIT_REFUND', amount: '1000', reason}, 'ST AD FI'],
  ['post', 'finance/refunds/:refund/review', {action: 'APPROVE', note}, 'AD FI'],
  ['post', 'finance/refunds/:refund/execute', {scenario: 'FAIL'}, 'AD FI'],
  ['post', 'finance/refunds/:refund/reconcile', {resolution: 'MARK_FAILED', reason}, 'AD FI'],
  ['post', 'finance/refund-policies', {code: 'SYN-RBAC', refundType: 'DEPOSIT_REFUND', description: reason}, 'AD FI'],
  ['post', 'staff/payment-reconciliation/:payment/resolve', {resolution: 'RESOLVE_EXCEPTION', reason, evidenceRef: 'REF-1', exceptionId: any}, 'AD FI'],
  ['post', 'finance/platform-fees/recognize', {bookingId: ':trip', completionEventRef: 'REF-1'}, 'AD FI'],
  ['post', `finance/platform-fees/${any}/adjust`, {refundId: any, refundedRentalAmount: '1', reason}, 'AD FI'],
  ['post', 'finance/bank-accounts/:bank/verify', {decision: 'VERIFY', note}, 'FI'],
  ['put', 'provider/bank-accounts/:bank', {...bank, providerId: ':provider'}, 'OW HO'],
  ['post', 'finance/provider-payouts/prepare', {bookingId: ':trip'}, 'FI'],
  ['post', `finance/provider-payouts/${any}/execute`, {}, 'FI'],
  ['post', `finance/provider-payouts/${any}/retry`, {}, 'FI'],
  ['post', `finance/provider-payouts/${any}/reconcile`, {resolution: 'MARK_FAILED', reason, evidenceRef: 'REF-1'}, 'FI'],
  ['post', 'finance/reconciliation/import', {kind: 'PAYMENT', items: [{referenceCode: 'RBAC-NONE', externalAmount: '1'}]}, 'FI'],
  ['post', 'incidents', {requestKey: 'new', bookingId: ':trip', category: 'OTHER', severity: 'LOW', description: reason}, 'CU PV VM HS ST AD'],
  ['upload', 'incidents/:incident/evidence', {kind: 'DAMAGE_PHOTO', label: 'Ảnh'}, 'CU PV VM ST AD'],
  ['post', 'incidents/:incident/triage', {version: 99, category: 'OTHER', severity: 'LOW', reason}, 'ST AD'],
  ['post', 'incidents/:incident/status', {version: 99, status: 'INVESTIGATING', reason}, 'ST AD'],
  ['post', 'incidents/:incident/severity', {version: 99, severity: 'LOW', reason}, 'ST AD'],
  ['post', 'incidents/:incident/evidence-requests', {version: 99, party: 'CUSTOMER', message: reason}, 'ST AD'],
  ['post', 'incidents/:incident/resolutions', {version: 99, summary: reason, decisionSource: 'PARTY_AGREEMENT', decidedBy: 'Synthetic', decidedAt: '2026-01-01T00:00:00Z', basis: reason, evidenceId: ':photo', responsibilityStatus: 'NOT_ASSESSED'}, 'ST AD'],
  ['post', 'incidents/:incident/costs', {kind: 'TOWING', amount: '1000', description: reason, evidenceId: ':photo'}, 'PV ST AD FI'],
  ['post', 'incidents/:incident/deduction-proposals', {proposedAmount: '1', reason, evidenceIds: [':photo']}, 'PV'],
  ['post', 'incidents/:incident/safety-flags', {operationalState: 'UNDER_INSPECTION', reason}, 'PV VM ST AD'],
  ['post', 'vehicles/:car/insurance-policies', {insurerName: 'Synthetic Insurer', policyNumber: 'SYN-RBAC-2', insuranceType: 'OTHER', insuredParty: 'SYNTHETIC INSURED', effectiveDate: '2026-01-01', expirationDate: '2036-01-01'}, 'PV'],
  ['post', 'insurance-policies/:policy/review', {version: 99, status: 'VERIFIED', note}, 'ST AD'],
  ['post', 'incidents/:incident/claims', {requestKey: 'new', policyId: ':policy'}, 'ST AD'],
  ['post', 'insurance-claims/:claim/status', {version: 99, status: 'CANCELLED', reason}, 'ST AD'],
];

const ids = (s) => ({trip: s.trip.id, car: s.car.id, provider: s.car.providerId, contract: s.contract.id, handover: s.handover.id, payment: s.payment.id, refund: s.refund.id,
  draft: s.draft.id, submitted: s.submitted.id, dispute: s.dispute.id, incident: s.incident.id, photo: s.photo.id, policy: s.policy.id, claim: s.claim.id, bank: s.bank.id});
const fill = (value, map) => JSON.parse(JSON.stringify(value).replace(/:([a-z]+)(?=["/])/g, (all, key) => map[key] ?? all).replaceAll('"new"', () => `"${randomUUID()}"`));

async function sweep(s, users, provider) {
  const map = ids(s), wrong = [];
  const allowedSet = (list) => new Set(list.split(' ').flatMap((r) => (r === 'PV' ? provider : [r])));
  const roleOnly = (url) => /^(?:staff|finance|admin|internal-control)\//.test(url);
  const judge = async (label, url, allowed, name, call) => {
    const {status} = await call();
    // On role-gated routes 403 is the refusal and 404 only means "no such record"; elsewhere a stranger may get either.
    const refused = status === 403 || (status === 404 && !roleOnly(url));
    const reached = !refused && status !== 400 && status !== 401 && status < 500;
    if (allowed.has(name) ? !reached : !refused) wrong.push(`${label} ${name}: expected ${allowed.has(name) ? 'access' : 'refusal'}, got ${status}`);
  };
  let checks = 0;
  for (const [route, list] of read) {
    const url = fill(route + '/', map).slice(0, -1), allowed = allowedSet(list);
    for (const [name, user] of Object.entries(users)) {await judge('GET ' + route, url, allowed, name, () => fx.get(url, user)); checks++;}
  }
  for (const [method, route, body, list] of write) {
    const url = fill(route + '/', map).slice(0, -1), allowed = allowedSet(list);
    // Refusals first: they must leave the state as it was.
    for (const [name, user] of Object.entries(users).sort(([x], [y]) => allowed.has(x) - allowed.has(y))) {
      const data = fill(body, map);
      await judge(`${method.toUpperCase()} ${route}`, url, allowed, name, async () => (method === 'upload' ? fx.upload(url, user, data, await fx.png('#' + randomBytes(3).toString('hex'))) : fx[method](url, user, data)));
      checks++;
    }
  }
  return {wrong, checks};
}

test('B2C booking: every position, branch, customer and internal role', async (t) => {
  const b = await fx.b2c({MA: ['MANAGER', 'A'], VM: ['VEHICLE_MANAGER', 'A'], BS: ['BOOKING_STAFF', 'A'], HS: ['HANDOVER_STAFF', 'A'], MB: ['MANAGER', 'B'], BB: ['BOOKING_STAFF', 'B'], HB: ['HANDOVER_STAFF', 'B']});
  Object.assign(b, await fx.prepareHandover(b.trip, b.owner));
  await prepare(b, b.owner);
  const other = await fx.c2c({start: false});
  const users = {CU: b.customer, CX: other.customer, HX: other.host, OW: b.owner, MA: b.MA, VM: b.VM, BS: b.BS, HS: b.HS, MB: b.MB, BB: b.BB, HB: b.HB, ...internal};
  const {wrong, checks} = await sweep(b, users, ['OW', 'MA']);
  t.diagnostic(`${checks} role checks`);
  assert.deepEqual(wrong, []);
});

test('C2C booking: its host, its customer, strangers and internal roles', async (t) => {
  const f = await fx.c2c({start: false}), other = await fx.c2c({start: false});
  await prepare(f, f.host);
  const {wrong, checks} = await sweep(f, {CU: f.customer, CX: other.customer, HX: other.host, HO: f.host, ...internal}, ['HO']);
  t.diagnostic(`${checks} role checks`);
  assert.deepEqual(wrong, []);
});

test('Internal Control: no identity, bank or insurance detail in anything it can read, and no write anywhere', async () => {
  const f = await fx.c2c({start: false}), {IC, FI} = internal;
  await prepare(f, f.host);
  await ok(fx.post(`finance/bank-accounts/${f.bank.id}/verify`, FI, {decision: 'VERIFY', note}));
  const payout = await ok(fx.post('finance/provider-payouts/prepare', FI, {bookingId: f.trip.id}));
  assert.ok(JSON.stringify(await ok(fx.get('finance/provider-payouts/' + payout.id, FI))).includes(HOLDER), 'Finance still needs the holder');

  const car = await db.vehicle.findUniqueOrThrow({where: {id: f.car.id}});
  const policy = await db.vehicleInsurancePolicy.findUniqueOrThrow({where: {id: f.policy.id}});
  const secrets = {contact: f.customer.contact, 'host contact': f.host.contact, 'customer id': f.customer.accountId, 'host name': 'Incident Host', vin: car.vin, 'bank holder': HOLDER,
    'bank number': bank.accountNumber, 'policy number': policy.policyNumber, insured: 'SYNTHETIC INSURED'};
  const map = ids(f), leaks = [];
  const routes = [...read.filter(([, list]) => list.split(' ').includes('IC')).map(([route]) => fill(route + '/', map).slice(0, -1)), 'finance/provider-payouts/' + payout.id, 'insurance-policies'];
  for (const url of routes) {
    const text = JSON.stringify(await ok(fx.get(url, IC)));
    for (const [name, value] of Object.entries(secrets)) if (text.includes(value)) leaks.push(`${url}: ${name}`);
  }
  assert.deepEqual(leaks, []);

  // Every write route of the application, not only the ones above. The only one that is theirs adds a note.
  const layers = app.getHttpAdapter().getInstance().router.stack.filter((l) => l.route && !l.route.methods.get && l.route.path.startsWith('/api/v1/'));
  const own = /^(?:auth|me|invitations)\/|^me$|^(?:hosts\/register|businesses|payments\/mock\/ipn|pricing\/quote|bookings|incidents)$/; // personal actions of any account
  const written = [];
  for (const layer of layers) {
    const route = layer.route.path.slice('/api/v1/'.length), method = Object.keys(layer.route.methods)[0];
    if (own.test(route) || route === 'internal-control/disputes/:id/notes' || !['post', 'put', 'patch'].includes(method)) continue;
    const {status} = await fx[method](route.replace(/:\w+/g, () => randomUUID()), IC, {});
    if (status < 400) written.push(`${method} ${route} -> ${status}`);
  }
  assert.deepEqual(written, []);
});
