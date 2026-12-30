// Prompt 14: evidence files, contextual authorization and cross-module invariants. Synthetic data on bonbon_test only.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {createHash, randomUUID, randomBytes} = require('node:crypto');
const {existsSync} = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (process.env.BONBON_SYNTHETIC_ONLY !== 'true' || process.env.BONBON_RUN_INTEGRATION !== 'true' ||
  new URL(process.env.DATABASE_URL || 'postgresql://invalid/none').pathname !== '/bonbon_test') throw Error('Explicit isolated bonbon_test required');
process.env.BANK_ENCRYPTION_KEY = randomBytes(32).toString('hex');

require('reflect-metadata');
const sharp = require('sharp');
const request = require('supertest');
const {Test} = require('@nestjs/testing');
const {ThrottlerStorage} = require('@nestjs/throttler');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');

let app, db, fx;
before(async () => {
  // One app for the file, so the per-minute request limit is lifted here only.
  const fixture = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(ThrottlerStorage)
    .useValue({increment: async () => ({totalHits: 1, timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0})}).compile();
  app = fixture.createNestApplication({logger: false});
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  fx = require('./incident-fixture.cjs')(app, db);
});
after(() => app?.close());

const status = async (promise, code, label = '') => {const r = await promise; assert.equal(r.status, code, `${label} ${r.req.method} ${r.req.path} -> ${r.status}`); return r.body;};
/** Writes the multipart body by hand: test clients strip paths from file names, attackers do not. */
function rawUpload(url, user, fields, buffer, filename) {
  const parts = Object.entries(fields).map(([k, v]) => `--syn\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('');
  const quoted = filename.replaceAll('\\', '\\\\');
  const body = Buffer.concat([Buffer.from(`${parts}--syn\r\nContent-Disposition: form-data; name="file"; filename="${quoted}"\r\nContent-Type: image/png\r\n\r\n`), buffer, Buffer.from('\r\n--syn--\r\n')]);
  return request(app.getHttpServer()).post('/api/v1/' + url).set('Authorization', 'Bearer ' + user.token).set('Content-Type', 'multipart/form-data; boundary=syn').send(body);
}
const handoverInput = {odometerKm: 100, fuelOrBatteryPct: 90, location: 'HCM'};
const startReturn = (f) => status(fx.put(`bookings/${f.trip.id}/return`, f.host, {...handoverInput, odometerKm: 200}), 200);
const propose = (f, proposedAmount) => fx.post('provider/deposit-deductions', f.host, {bookingId: f.trip.id, proposedAmount, reason: 'Trầy xước cản trước'});
async function decided(f, amount, decision = {decision: 'APPROVE'}) {
  const d = await status(propose(f, amount), 201);
  await status(fx.upload(`deposit-deductions/${d.id}/evidence`, f.host, {kind: 'DAMAGE_PHOTO', label: 'Ảnh hư hỏng'}, await fx.png()), 201);
  await status(fx.post(`provider/deposit-deductions/${d.id}/submit`, f.host, {}), 201);
  await status(fx.post(`staff/deposit-deductions/${d.id}/review`, f.staff, {...decision, reviewNote: 'Đã đối chiếu ảnh'}), 201);
  return d.id;
}
const dispute = (f, id) => status(fx.post(`deposit-deductions/${id}/dispute`, f.customer, {reason: 'Vết trầy có từ trước'}), 201);

test('SEC01: every P10 and P12 evidence endpoint checks content, declared type, name and size', async () => {
  const f = await fx.c2c({start: false}), g = await fx.c2c();
  const back = await startReturn(g);
  const draft = await status(propose(g, '1000000'), 201);
  const disputed = await fx.c2c();
  const disputedId = await decided(disputed, '1000000');
  const disputeId = (await dispute(disputed, disputedId)).id;
  const targets = [
    {name: 'handover', url: `handovers/${f.handover.id}/evidence`, user: f.host, fields: {kind: 'OVERVIEW_PHOTO'}, table: 'vehicleHandoverEvidence', audit: 'HANDOVER_EVIDENCE_UPLOADED'},
    {name: 'return', url: `returns/${back.id}/evidence`, user: g.host, fields: {kind: 'NEW_DAMAGE_PHOTO'}, table: 'vehicleReturnEvidence', audit: 'RETURN_EVIDENCE_UPLOADED'},
    {name: 'deduction', url: `deposit-deductions/${draft.id}/evidence`, user: g.host, fields: {kind: 'DAMAGE_PHOTO'}, table: 'depositDeductionEvidence', audit: 'DEDUCTION_EVIDENCE_UPLOADED'},
    {name: 'dispute', url: `deposit-deductions/${disputedId}/evidence`, user: disputed.customer, fields: {kind: 'BEFORE_HANDOVER_PHOTO', disputeId}, table: 'depositDeductionEvidence', audit: 'DEDUCTION_EVIDENCE_UPLOADED'},
  ];
  const image = sharp({create: {width: 8, height: 8, channels: 3, background: 'teal'}});
  const [png, jpeg, webp] = await Promise.all([image.clone().png().toBuffer(), image.clone().jpeg().toBuffer(), image.clone().webp().toBuffer()]);
  const html = Buffer.from('<html><script>alert(1)</script></html>'), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const zipEnd = Buffer.concat([Buffer.from('504b0506', 'hex'), Buffer.alloc(18)]);
  const good = [[png, 'image/png', 'a.png'], [jpeg, 'image/jpeg', 'a.JPG'], [webp, 'image/webp', 'a.webp'], [fx.pdf(), 'application/pdf', 'a.pdf']];
  const bad = [
    ['HTML as PNG', html, 'image/png', 'a.png'], ['HTML', html, 'text/html', 'a.html'], ['SVG', svg, 'image/svg+xml', 'a.svg'], ['SVG as PNG', svg, 'image/png', 'a.png'],
    ['executable as PDF', Buffer.from('MZ fake'), 'application/pdf', 'a.pdf'], ['plain text', Buffer.from('note'), 'text/plain', 'a.txt'], ['video', Buffer.from('....ftypmp42'), 'video/mp4', 'a.mp4'],
    ['PNG declared JPEG', png, 'image/jpeg', 'a.jpg'], ['JPEG declared PNG', jpeg, 'image/png', 'a.png'], ['PNG declared PDF', png, 'application/pdf', 'a.pdf'],
    ['wrong extension', png, 'image/png', 'a.pdf'], ['executable extension', png, 'image/png', 'a.exe'], ['double extension', png, 'image/png', 'a.php.png'], ['no extension', png, 'image/png', 'a'],
    ['PNG + HTML', Buffer.concat([png, html]), 'image/png', 'a.png'], ['PNG + ZIP', Buffer.concat([png, zipEnd]), 'image/png', 'a.png'],
    ['JPEG + HTML', Buffer.concat([jpeg, html]), 'image/jpeg', 'a.jpg'], ['JPEG + ZIP', Buffer.concat([jpeg, zipEnd]), 'image/jpeg', 'a.jpg'],
    ['truncated PNG', png.subarray(0, png.length - 20), 'image/png', 'a.png'], ['PNG signature only', png.subarray(0, 8), 'image/png', 'a.png'],
    ['PDF without end', Buffer.from('%PDF-1.4 1 0 obj'), 'application/pdf', 'a.pdf'], ['PDF with script', fx.pdf('/S/JavaScript/JS(1)'), 'application/pdf', 'a.pdf'],
    ['PDF with escaped script', fx.pdf('/S/J#61vaScript'), 'application/pdf', 'a.pdf'], ['empty', Buffer.alloc(0), 'image/png', 'a.png'],
  ];
  for (const t of targets) {
    const fields = {...t.fields, label: 'Bằng chứng'};
    const count = () => db[t.table].count({where: {uploadedBy: t.user.accountId}});
    const initial = await count();
    for (const [name, buffer, type, filename] of bad) await status(fx.upload(t.url, t.user, fields, buffer, type, filename), 400, `${t.name}: ${name}`);
    for (const name of ['../../etc/a.png', '..\\..\\a.png', '/var/www/a.png', 'C:\\a.png']) await status(rawUpload(t.url, t.user, fields, png, name), 400, `${t.name}: ${name}`);
    await status(fx.upload(t.url, t.user, fields, Buffer.alloc(4 * 1024 * 1024 + 1), 'image/png'), 413, `${t.name}: oversize`);
    await status(fx.post(t.url, t.user, fields), 400, `${t.name}: no file`);
    await status(fx.post(t.url, t.user, {...fields, mimeType: 'image/png', contentBase64: png.toString('base64')}), 400, `${t.name}: old JSON contract`);
    for (const extra of ['uploadedBy', 'bookingId', 'sha256', 'mimeType']) await status(fx.upload(t.url, t.user, {...fields, [extra]: randomUUID()}, png), 400, `${t.name}: ${extra}`);
    assert.equal(await count(), initial, 'nothing stored for refused files');

    for (const [buffer, type, filename] of good) {
      const saved = await status(fx.upload(t.url, t.user, fields, buffer, type, filename), 201, `${t.name}: ${type}`);
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const row = await db[t.table].findUniqueOrThrow({where: {id: saved.id}});
      assert.deepEqual([saved.mimeType, saved.sizeBytes, saved.sha256, saved.content], [type, buffer.length, sha256, undefined]);
      assert.deepEqual([row.mimeType, row.sizeBytes, row.sha256, row.uploadedBy, row.kind], [type, buffer.length, sha256, t.user.accountId, t.fields.kind]);
      assert.ok(Buffer.from(row.content).equals(buffer) && row.createdAt instanceof Date);
      const [event, ...more] = await db.auditEvent.findMany({where: {resourceId: saved.id}});
      assert.equal(more.length, 0);
      assert.deepEqual([event.action, event.actorId, event.detail.sha256], [t.audit, t.user.accountId, sha256]);
      assert.ok(!JSON.stringify(event.detail).includes(filename));
    }
  }
  assert.equal((await db.depositDeductionEvidence.findFirst({where: {uploadedBy: disputed.customer.accountId}})).disputeId, disputeId);

  // A photo well above the old 100 kB JSON limit is accepted: random pixels do not compress.
  const large = await sharp(randomBytes(500 * 500 * 3), {raw: {width: 500, height: 500, channels: 3}}).png().toBuffer();
  assert.ok(large.length > 500_000);
  await status(fx.upload(targets[0].url, f.host, {kind: 'KEY_AREA_PHOTO', label: 'Ảnh lớn'}, large), 201);
  // Kinds that belong to the other record are a client error, not a database failure.
  await status(fx.upload(targets[0].url, f.host, {kind: 'NEW_DAMAGE_PHOTO', label: 'Sai loại'}, png), 400);
  await status(fx.upload(targets[1].url, g.host, {kind: 'EXISTING_DAMAGE_PHOTO', label: 'Sai loại'}, png), 400);
});

test('SEC01: evidence access follows the booking, and accepted evidence cannot change', async () => {
  const f = await fx.c2c({start: false}), other = await fx.c2c();
  const [finance, ic] = await Promise.all([fx.user('se-fin', ['FINANCE']), fx.user('se-ic', ['STAFF'], 'INTERNAL_CONTROL')]);
  const png = await fx.png('olive');
  const send = (url, user, kind, extra = {}) => fx.upload(url, user, {kind, label: 'Bằng chứng', ...extra}, png);
  const handover = `handovers/${f.handover.id}/evidence`;

  await status(request(app.getHttpServer()).post('/api/v1/' + handover).attach('file', png, {filename: 'a.png', contentType: 'image/png'}), 401);
  for (const [user, code] of [[f.outsider, 404], [other.host, 404], [other.customer, 404], [f.customer, 403], [f.staff, 403], [finance, 403], [ic, 403]]) {
    await status(send(handover, user, 'OVERVIEW_PHOTO'), code, 'handover');
  }
  await status(send(`handovers/${randomUUID()}/evidence`, f.host, 'OVERVIEW_PHOTO'), 404);
  const h = await status(send(handover, f.host, 'OVERVIEW_PHOTO'), 201);
  await status(fx.post(`handovers/${f.handover.id}/customer-confirm`, f.customer, {}), 201);
  await status(send(handover, f.host, 'OVERVIEW_PHOTO'), 409, 'completed handover');

  const back = await startReturn(f), returned = `returns/${back.id}/evidence`;
  for (const [user, code] of [[f.outsider, 404], [other.host, 404], [f.customer, 403], [ic, 403]]) await status(send(returned, user, 'NEW_DAMAGE_PHOTO'), code, 'return');
  const r = await status(send(returned, f.host, 'NEW_DAMAGE_PHOTO'), 201);
  await status(fx.post(`returns/${back.id}/provider-confirm`, f.host, {}), 201);
  await status(fx.post(`returns/${back.id}/customer-confirm`, f.customer, {}), 201);
  await status(send(returned, f.host, 'NEW_DAMAGE_PHOTO'), 409, 'completed return');

  const id = await decided(f, '1000000'), deduction = `deposit-deductions/${id}/evidence`;
  for (const [user, code] of [[f.outsider, 404], [other.host, 404], [other.customer, 404], [f.staff, 403], [finance, 403], [ic, 403]]) {
    await status(send(deduction, user, 'DAMAGE_PHOTO'), code, 'deduction');
  }
  await status(send(deduction, f.host, 'DAMAGE_PHOTO'), 409, 'the decision was made on the evidence as it was');
  await status(send(deduction, f.customer, 'DAMAGE_PHOTO'), 403, 'customer without a dispute');

  // Only the dispute of this very deduction is accepted, for both sides.
  const mine = await dispute(f, id), theirs = await dispute(other, await decided(other, '1000000'));
  for (const user of [f.customer, f.host]) await status(send(deduction, user, 'DAMAGE_PHOTO', {disputeId: theirs.id}), 404, 'foreign dispute');
  await status(send(deduction, other.customer, 'DAMAGE_PHOTO', {disputeId: theirs.id}), 404);
  const d = await status(send(deduction, f.customer, 'DAMAGE_PHOTO', {disputeId: mine.id}), 201);
  await status(send(deduction, f.host, 'DAMAGE_PHOTO', {disputeId: mine.id}), 201);
  await status(fx.post(`staff/disputes/${mine.id}/resolve`, f.staff, {resolutionAmount: '0', resolutionNote: 'Không đủ căn cứ'}), 201);
  for (const user of [f.customer, f.host]) await status(send(deduction, user, 'DAMAGE_PHOTO', {disputeId: mine.id}), 409, 'finalized');

  // There is no route that changes evidence, and PostgreSQL refuses it too.
  for (const [model, row, url] of [['vehicleHandoverEvidence', h, handover], ['vehicleReturnEvidence', r, returned], ['depositDeductionEvidence', d, deduction]]) {
    for (const method of ['put', 'patch', 'delete']) {
      await status(request(app.getHttpServer())[method](`/api/v1/${url}/${row.id}`).set('Authorization', 'Bearer ' + f.host.token), 404);
    }
    await assert.rejects(() => db[model].update({where: {id: row.id}, data: {sha256: '0'.repeat(64)}}));
    await assert.rejects(() => db[model].delete({where: {id: row.id}}));
  }
});

test('SEC01: B2C evidence needs the right position at the right branch', async () => {
  const b = await fx.b2c({handA: ['HANDOVER_STAFF', 'A'], bookA: ['BOOKING_STAFF', 'A'], handB: ['HANDOVER_STAFF', 'B'], bookB: ['BOOKING_STAFF', 'B'], carA: ['VEHICLE_MANAGER', 'A']});
  const {handover} = await fx.prepareHandover(b.trip, b.owner);
  const png = await fx.png('plum');
  const send = (url, user, kind) => fx.upload(url, user, {kind, label: 'Bằng chứng'}, png);
  const handoverUrl = `handovers/${handover.id}/evidence`;
  await status(send(handoverUrl, b.handA, 'OVERVIEW_PHOTO'), 201);
  for (const user of [b.handB, b.bookB]) await status(send(handoverUrl, user, 'OVERVIEW_PHOTO'), 404, 'branch B');
  assert.ok([403, 404].includes((await send(handoverUrl, b.carA, 'OVERVIEW_PHOTO')).status));

  const d = await status(fx.post('provider/deposit-deductions', b.bookA, {bookingId: b.trip.id, proposedAmount: '1000', reason: 'Thiếu phụ kiện'}), 201);
  const deductionUrl = `deposit-deductions/${d.id}/evidence`;
  await status(send(deductionUrl, b.bookA, 'DAMAGE_PHOTO'), 201);
  for (const user of [b.handB, b.bookB]) await status(send(deductionUrl, user, 'DAMAGE_PHOTO'), 404, 'branch B');
  assert.ok([403, 404].includes((await send(deductionUrl, b.handA, 'DAMAGE_PHOTO')).status), 'handover staff do not argue deductions');
  await status(fx.post('provider/deposit-deductions', b.handA, {bookingId: b.trip.id, proposedAmount: '1000', reason: 'Không có quyền'}), 403);

  // A revoked employee loses access at once, with the same token.
  await db.businessEmployee.updateMany({where: {accountId: b.handA.accountId}, data: {status: 'REVOKED', revokedAt: new Date()}});
  await status(send(handoverUrl, b.handA, 'OVERVIEW_PHOTO'), 404, 'revoked');
});

test('deductions on one booking never exceed the deposit held, also in parallel', async () => {
  const f = await fx.c2c(); // deposit 5,000,000
  const race = await Promise.all(Array.from({length: 4}, () => propose(f, '3000000')));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409, 409, 409]);
  await status(propose(f, '2000001'), 409);
  const second = await decided(f, '2000000');
  await status(propose(f, '1'), 409);

  const opened = await dispute(f, second);
  const resolve = (resolutionAmount) => fx.post(`staff/disputes/${opened.id}/resolve`, f.staff, {resolutionAmount, resolutionNote: 'Đã xem lại bằng chứng'});
  await status(resolve('2000001'), 409, 'above the proposal');
  const resolved = await status(resolve('500000'), 201);
  // 5,000,000 held - 500,000 resolved - 3,000,000 still claimed by the first proposal.
  assert.equal(resolved.refundRequest.amount, '1500000');
  assert.equal(resolved.refundRequest.status, 'PENDING_REVIEW');
  await status(propose(f, '1500000'), 201, 'the finalized one now counts with its final amount');
});

test('a resolved dispute asks for the rest of the deposit once, minus what is already being refunded', async () => {
  const f = await fx.c2c(), finance = await fx.user('sd-fin', ['FINANCE']);
  const payment = await db.payment.findFirstOrThrow({where: {bookingId: f.trip.id}});
  await status(fx.post('finance/refunds', finance, {paymentId: payment.id, refundType: 'DEPOSIT_REFUND', amount: '1000000', reason: 'Hoàn một phần cọc'}), 201);
  const opened = await dispute(f, await decided(f, '1000000'));
  const {refundRequest} = await status(fx.post(`staff/disputes/${opened.id}/resolve`, f.staff, {resolutionAmount: '0', resolutionNote: 'Không đủ căn cứ'}), 201);
  assert.equal(refundRequest.amount, '4000000');
  const rows = await db.refund.findMany({where: {paymentId: payment.id, refundType: 'DEPOSIT_REFUND'}});
  assert.equal(rows.reduce((sum, r) => sum + Number(r.amount), 0), 5_000_000);

  // The same refund decided and executed several times at once is paid once.
  const all = (url, body) => Promise.all([1, 2, 3].map(() => fx.post(url, finance, body))).then((r) => r.map((x) => x.status).sort());
  assert.deepEqual(await all(`finance/refunds/${refundRequest.id}/review`, {action: 'APPROVE', note: 'Đồng ý hoàn'}), [201, 409, 409]);
  assert.deepEqual(await all(`finance/refunds/${refundRequest.id}/execute`, {scenario: 'SUCCEED'}), [201, 409, 409]);
  assert.equal(await db.refundAttempt.count({where: {refundId: refundRequest.id}}), 1);
});

test('sign-in abuse: one audit row per blocked identifier, nothing about the identifier, same answer for unknown accounts', async () => {
  const known = await fx.user('sl-known'), unknown = `sl-none-${randomUUID()}@example.invalid`;
  const count = () => db.auditEvent.count({where: {action: 'LOGIN_THROTTLED'}});
  const start = await count();
  const answers = {};
  for (const contact of [known.contact, unknown]) {
    const seen = [];
    for (let i = 0; i < 9; i++) {
      const r = await request(app.getHttpServer()).post('/api/v1/auth/login').send({contact, password: 'Wrong password 12345'});
      seen.push([r.status, r.body.code, r.body.message]);
    }
    answers[contact] = seen;
  }
  assert.deepEqual(answers[known.contact], answers[unknown]);
  assert.deepEqual(answers[unknown].map(([code]) => code), [401, 401, 401, 401, 401, 401, 429, 429, 429]);
  assert.equal(await count() - start, 2);
  const last = await db.auditEvent.findFirstOrThrow({where: {action: 'LOGIN_THROTTLED'}, orderBy: {at: 'desc'}});
  assert.deepEqual([last.actorId, last.resourceId, last.detail], [null, null, {}]);
  // Reset and verification requests answer alike whether or not the account exists.
  for (const route of ['auth/password-reset', 'auth/verification/request']) {
    const [a, b] = await Promise.all([known.contact, unknown].map((contact) => request(app.getHttpServer()).post('/api/v1/' + route).send({contact})));
    assert.deepEqual([a.status, a.body], [b.status, b.body], route);
  }
});

test('finance: roles on every route, and links stay within one payment', async () => {
  const f = await fx.c2c(), g = await fx.c2c();
  const [finance, icFinance] = await Promise.all([fx.user('sf-fin', ['FINANCE']), fx.user('sf-ic', ['FINANCE'])]);
  await db.roleGrant.create({data: {id: randomUUID(), accountId: icFinance.accountId, role: 'STAFF', profile: 'INTERNAL_CONTROL', effectiveAt: fx.ago()}});
  const recognize = {bookingId: f.trip.id, completionEventRef: 'FORGED'};
  for (const user of [f.customer, f.outsider, f.host, f.staff, icFinance]) await status(fx.post('finance/platform-fees/recognize', user, recognize), 403);
  await status(fx.post('finance/platform-fees/recognize', finance, recognize), 409, 'trip not completed');

  const pay = (x) => db.payment.findFirstOrThrow({where: {bookingId: x.trip.id}, include: {allocations: true}});
  const [mine, theirs] = await Promise.all([pay(f), pay(g)]);
  const exception = (p) => db.paymentException.create({data: {id: randomUUID(), paymentId: p.id, bookingId: p.bookingId, exceptionType: 'OVERPAYMENT', status: 'OPEN', summary: 'Synthetic'}});
  const [own, foreign] = await Promise.all([exception(mine), exception(theirs)]);
  const refund = (extra) => fx.post('finance/refunds', finance, {paymentId: mine.id, refundType: 'DEPOSIT_REFUND', amount: '1000', reason: 'Kiểm tra liên kết', ...extra});
  await status(refund({paymentExceptionId: foreign.id}), 404);
  await status(refund({paymentAllocationId: theirs.allocations[0].id}), 404);
  await status(refund({paymentExceptionId: own.id, paymentAllocationId: mine.allocations[0].id}), 201);

  const resolution = (exceptionId) => ({resolution: 'RESOLVE_EXCEPTION', reason: 'Đã đối soát xong', evidenceRef: 'REF-1', exceptionId});
  await status(fx.post(`staff/payment-reconciliation/${mine.id}/resolve`, finance, resolution(foreign.id)), 404);
  await status(fx.post(`staff/payment-reconciliation/${mine.id}/resolve`, icFinance, resolution(own.id)), 403, 'Internal Control never writes');
  await status(fx.post(`staff/payment-reconciliation/${mine.id}/resolve`, finance, resolution(own.id)), 201);
  assert.equal((await db.paymentException.findUniqueOrThrow({where: {id: foreign.id}})).status, 'OPEN');

  // The same holds for a provider who was later given the Internal Control profile.
  await db.roleGrant.create({data: {id: randomUUID(), accountId: g.host.accountId, role: 'STAFF', profile: 'INTERNAL_CONTROL', effectiveAt: fx.ago()}});
  await status(fx.post(`contracts/${g.contract.id}/revise`, g.host, {changeReason: 'Đổi nội dung hợp đồng'}), 403);

  // Amounts and states are never client fields.
  for (const [route, user, body] of [
    [`bookings/${f.trip.id}/checkout`, f.customer, {amount: '1'}], [`bookings/${f.trip.id}/checkout`, f.customer, {status: 'SUCCEEDED'}],
    ['finance/refunds', finance, {paymentId: mine.id, refundType: 'DEPOSIT_REFUND', amount: '1', reason: 'Gán trạng thái', status: 'SUCCEEDED'}],
    ['finance/provider-payouts/prepare', finance, {bookingId: f.trip.id, netAmount: '9'}], ['finance/platform-fees/recognize', finance, {...recognize, feeAmount: '0'}],
    ['provider/deposit-deductions', f.host, {bookingId: f.trip.id, proposedAmount: '1', reason: 'Gán trạng thái', status: 'APPROVED'}],
  ]) await status(fx.post(route, user, body), 400, route);
});

test('handover and return: an edit after the provider confirmed needs a new confirmation and leaves a trail', async () => {
  const f = await fx.c2c({start: false});
  await status(fx.put(`bookings/${f.trip.id}/handover`, f.host, {...handoverInput, odometerKm: 555}), 200);
  await status(fx.post(`handovers/${f.handover.id}/customer-confirm`, f.customer, {}), 409, 'customer cannot confirm the edited draft');
  const edits = await db.auditEvent.findMany({where: {resourceId: f.handover.id, action: 'HANDOVER_DRAFT_UPDATED'}});
  assert.deepEqual(edits.map((e) => [e.actorId, e.detail.fromStatus, e.detail.odometerKm]), [[f.host.accountId, 'PROVIDER_CONFIRMED', [100, 555]]]);
  await status(fx.post(`handovers/${f.handover.id}/provider-confirm`, f.host, {}), 201);
  await status(fx.post(`handovers/${f.handover.id}/customer-confirm`, f.customer, {}), 201);
  await status(fx.put(`bookings/${f.trip.id}/handover`, f.host, handoverInput), 409);

  const revised = await fx.c2c({start: false});
  await status(fx.post(`contracts/${revised.contract.id}/revise`, revised.host, {changeReason: 'Đổi nội dung hợp đồng'}), 201);
  await status(fx.post(`handovers/${revised.handover.id}/customer-confirm`, revised.customer, {}), 409, 'the new contract is not accepted yet');

  const back = await startReturn(f);
  await status(fx.post(`returns/${back.id}/provider-confirm`, f.host, {}), 201);
  await status(fx.put(`bookings/${f.trip.id}/return`, f.host, {...handoverInput, odometerKm: 700}), 200);
  await status(fx.post(`returns/${back.id}/customer-confirm`, f.customer, {}), 409);
  assert.equal(await db.auditEvent.count({where: {resourceId: back.id, action: 'RETURN_DRAFT_UPDATED'}}), 1);

  // The customer's address and device are evidence for BonBon, not information for the provider.
  const acceptance = async (user) => (await status(fx.get(`bookings/${f.trip.id}/lifecycle`, user), 200)).contracts[0].acceptance;
  const ic = await fx.user('sh-ic', ['STAFF'], 'INTERNAL_CONTROL');
  for (const user of [f.host, ic]) {
    const seen = await acceptance(user);
    assert.ok(seen.snapshotHash && !('ipAddress' in seen) && !('userAgent' in seen));
  }
  assert.ok('ipAddress' in await acceptance(f.staff));
});

test('every route: anonymous callers get 401 and customers cannot reach internal routes', async () => {
  const customer = await fx.user('sr-cu');
  const routes = app.getHttpAdapter().getInstance().router.stack.filter((l) => l.route)
    .map((l) => [Object.keys(l.route.methods)[0], l.route.path]).filter(([m, p]) => p.startsWith('/api/v1/') && ['get', 'post', 'put', 'patch', 'delete'].includes(m));
  assert.ok(routes.length > 200);
  const url = (p) => p.replace(/:\w+/g, () => randomUUID());

  // Anything added here is a decision to open a route to everyone.
  const open = new Set(['get health/live', 'get health/ready', 'post auth/register', 'post auth/verification/request', 'post auth/verify', 'post auth/login', 'post auth/refresh',
    'post auth/password-reset', 'post auth/password-reset/confirm', 'post auth/mock-inbox', 'get payments/vnpay/return', 'get payments/vnpay/ipn', 'post payments/mock/ipn', 'post pricing/quote',
    'get vehicles/:vehicleId/policies', 'get vehicles/search', 'get vehicles/availability', 'get vehicles/:id/pricing', 'get vehicles/public/:id', 'get vehicles/public/:id/cover',
    'get vehicles/public/:id/catalog', 'get vehicles/public/:id/photos/:photoId']);
  const anonymous = [];
  for (const [method, p] of routes) {
    const name = `${method} ${p.slice('/api/v1/'.length)}`;
    if (open.has(name)) continue;
    const r = await request(app.getHttpServer())[method](url(p));
    if (r.status !== 401) anonymous.push(`${name} -> ${r.status}`);
  }
  assert.deepEqual(anonymous, []);

  const id = randomUUID(), reason = 'Lý do kiểm thử đủ dài', note = reason;
  const bodies = {
    'admin/role-grants': {accountId: id, role: 'STAFF', reason}, 'staff/host-verifications/:verificationId/reject': {reason}, 'staff/host-verifications/:verificationId/request-resubmission': {reason},
    'staff/business-verifications/:verificationId/reject': {reason}, 'staff/business-verifications/:verificationId/request-resubmission': {reason},
    'staff/vehicles/:id/review': {decision: 'APPROVE', reason, version: 1}, 'staff/rental-policies/platform': {category: 'RETURN', content: 'Nội dung chính sách'},
    'staff/rental-policies/:id/review': {action: 'APPROVE', reason, version: 1},
    'staff/payment-reconciliation/:paymentId/resolve': {resolution: 'MARK_FAILED', reason, evidenceRef: 'REF-1'},
    'finance/refunds': {paymentId: id, refundType: 'DEPOSIT_REFUND', amount: '1', reason}, 'finance/refunds/:id/review': {action: 'APPROVE', note},
    'finance/refunds/:id/reconcile': {resolution: 'MARK_FAILED', reason}, 'finance/refund-policies': {code: 'SYN-1', refundType: 'DEPOSIT_REFUND', description: reason},
    'staff/deposit-deductions/:id/review': {decision: 'APPROVE', reviewNote: note}, 'staff/disputes/:id/resolve': {resolutionAmount: '0', resolutionNote: note},
    'staff/disputes/:id/phone-attempts': {outcome: 'REACHED'}, 'internal-control/disputes/:id/notes': {noteType: 'RECOMMENDATION', content: note},
    'admin/platform-fee-policies': {code: 'SYN-1', feeRateBps: 1, description: reason}, 'finance/platform-fees/recognize': {bookingId: id, completionEventRef: 'REF-1'},
    'finance/platform-fees/:snapshotId/adjust': {refundId: id, refundedRentalAmount: '1', reason}, 'finance/bank-accounts/:id/verify': {decision: 'VERIFY', note},
    'finance/provider-payouts/prepare': {bookingId: id}, 'finance/provider-payouts/:id/reconcile': {resolution: 'MARK_FAILED', reason, evidenceRef: 'REF-1'},
    'finance/reconciliation/import': {kind: 'PAYMENT', items: [{referenceCode: 'REF-1', externalAmount: '1'}]},
  };
  const reached = [];
  for (const [method, p] of routes) {
    const name = p.slice('/api/v1/'.length);
    if (!/^(?:staff|finance|admin|internal-control)\//.test(name)) continue;
    const r = await request(app.getHttpServer())[method](url(p)).set('Authorization', 'Bearer ' + customer.token).send(method === 'get' ? undefined : bodies[name] ?? {});
    if (![403, 404].includes(r.status)) reached.push(`${method} ${name} -> ${r.status}`);
  }
  assert.deepEqual(reached, []);
});

test('IDOR: another customer, host or branch cannot use an id they learned', async () => {
  const f = await fx.c2c(), other = await fx.c2c();
  const id = await decided(f, '1000000'), opened = await dispute(f, id);
  const payment = await db.payment.findFirstOrThrow({where: {bookingId: f.trip.id}});
  const finance = await fx.user('si-fin', ['FINANCE']);
  const refund = await status(fx.post('finance/refunds', finance, {paymentId: payment.id, refundType: 'DEPOSIT_REFUND', amount: '1000', reason: 'Hoàn tiền thử'}), 201);
  const bank = {bankName: 'Synthetic Bank', bankCode: 'SYN', accountNumber: '0000000001', accountHolder: 'SYNTHETIC HOST', isPrimary: true};
  const account = await status(fx.post('provider/bank-accounts', f.host, {...bank, providerId: f.car.providerId}), 201);
  assert.ok(!JSON.stringify(account).includes(bank.accountNumber));
  const incident = await status(fx.post('incidents', f.customer, {requestKey: randomUUID(), bookingId: f.trip.id, category: 'VEHICLE_DAMAGE', severity: 'LOW'}), 201);

  const refused = async (r, name) => {const {status: code} = await r; assert.ok([403, 404].includes(code), `${name} -> ${code}`);};
  for (const user of [other.customer, other.host, f.outsider]) {
    for (const route of [`bookings/${f.trip.id}`, `provider/bookings/${f.trip.id}`, `bookings/${f.trip.id}/payments`, `bookings/${f.trip.id}/lifecycle`, `bookings/${f.trip.id}/completion-check`,
      `payments/${payment.id}`, `payments/${payment.id}/status`, `refunds/${refund.id}`, `disputes/${opened.id}`, `incidents/${incident.id}`, `incidents/${incident.id}/financials`,
      `vehicles/${f.car.id}`, `vehicles/${f.car.id}/pricing/history`, `vehicles/${f.car.id}/policies/manage`, `vehicles/${f.car.id}/insurance-policies`, `vehicles/${f.car.id}/incidents`]) {
      await refused(fx.get(route, user), route);
    }
    for (const [route, body] of [[`bookings/${f.trip.id}/checkout`, {}], [`bookings/${f.trip.id}/cancel`, {}], ['contracts', {bookingId: f.trip.id}], [`contracts/${f.contract.id}/accept`, {}],
      [`contracts/${f.contract.id}/revise`, {changeReason: 'Đổi nội dung hợp đồng'}], [`handovers/${f.handover.id}/provider-confirm`, {}], [`handovers/${f.handover.id}/customer-confirm`, {}],
      [`bookings/${f.trip.id}/complete`, {}], [`bookings/${f.trip.id}/completion-sync`, {}], ['provider/deposit-deductions', {bookingId: f.trip.id, proposedAmount: '1', reason: 'Không phải xe của tôi'}],
      [`provider/deposit-deductions/${id}/submit`, {}], [`deposit-deductions/${id}/accept`, {}], [`deposit-deductions/${id}/dispute`, {reason: 'Không phải đơn của tôi'}],
      ['provider/bank-accounts', {...bank, providerId: f.car.providerId}]]) await refused(fx.post(route, user, body), route);
    for (const [route, body] of [[`bookings/${f.trip.id}/handover`, handoverInput], [`bookings/${f.trip.id}/return`, handoverInput], [`provider/bank-accounts/${account.id}`, {...bank, providerId: f.car.providerId}]]) {
      await refused(fx.put(route, user, body), route);
    }
    assert.equal((await status(fx.get('provider/bank-accounts?providerId=' + f.car.providerId, user), 200)).items.length, 0);
    for (const route of ['bookings/my', 'refunds/my', 'deposit-deductions/my', 'provider/deposit-deductions', 'provider/finance', 'provider/operations', 'incidents/my']) {
      const text = JSON.stringify(await status(fx.get(route, user), 200));
      for (const secret of [f.trip.id, refund.id, id, f.car.providerId, incident.id]) assert.ok(!text.includes(secret), `${route} leaks ${secret}`);
    }
  }
  // Moving an own bank account to a foreign provider is ignored: the stored provider decides.
  const moved = await status(fx.put(`provider/bank-accounts/${account.id}`, f.host, {...bank, providerId: other.car.providerId}), 200);
  assert.equal(moved.providerId, f.car.providerId);
});

test('PostgreSQL protects history even from the application itself', async () => {
  const f = await fx.c2c(), other = await fx.c2c();
  const event = await db.auditEvent.findFirstOrThrow({where: {resourceId: f.handover.id}});
  await assert.rejects(() => db.auditEvent.update({where: {id: event.id}, data: {action: 'EDITED'}}));
  await assert.rejects(() => db.auditEvent.delete({where: {id: event.id}}));
  await assert.rejects(() => db.booking.update({where: {id: f.trip.id}, data: {vehicleId: other.car.id}}), 'vehicle of a booking is fixed');
  await assert.rejects(() => db.booking.update({where: {id: f.trip.id}, data: {customerId: other.customer.accountId}}));
  await assert.rejects(() => db.bookingReservation.create({data: {bookingId: other.trip.id, vehicleId: f.car.id, startAt: new Date(Date.UTC(2035, 5, 2)), endAt: new Date(Date.UTC(2035, 5, 3))}}));
});

test('malformed input is a 4xx and errors reveal nothing', async () => {
  const f = await fx.c2c(), finance = await fx.user('sm-fin', ['FINANCE']);
  await status(fx.get('finance/ledger?bookingId=abc', finance), 400);
  await status(fx.get('finance/ledger?bookingId=' + f.trip.id, finance), 200);
  await status(fx.get('finance/ledger', finance), 200);
  await status(fx.get("provider/bank-accounts?providerId='%20OR%201=1--", f.host), 400);
  await status(fx.get('provider/bank-accounts', f.host), 200);
  const raw = (body) => request(app.getHttpServer()).post('/api/v1/auth/login').set('Content-Type', 'application/json').send(body);
  await status(raw('{"contact":'), 400);
  const big = await raw(JSON.stringify({contact: 'x'.repeat(120_000), password: 'x'}));
  assert.equal(big.status, 413);
  assert.deepEqual(Object.keys(big.body).sort(), ['code', 'correlationId', 'message']);
  await status(raw('{"__proto__":{"admin":true},"contact":"a@example.invalid","password":"wrong password 1"}'), 401);
  assert.equal({}.admin, undefined);
  assert.ok([200, 400].includes((await fx.get('vehicles/search?q=%27%3B%20DROP%20TABLE%20booking%3B--', f.host)).status));
  assert.ok(await db.booking.count() > 0);
  const headers = (await fx.get('me', f.host)).headers;
  assert.deepEqual([headers['cache-control'], headers['x-content-type-options'], headers['x-powered-by'], headers['access-control-allow-credentials']], ['no-store', 'nosniff', undefined, undefined]);
});
