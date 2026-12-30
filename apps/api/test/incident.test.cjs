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
const {Test} = require('@nestjs/testing');
const {ThrottlerStorage} = require('@nestjs/throttler');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {IncidentEscalationWorker} = require('../dist/incidents/incident-escalation.worker');

let app, db, fx;
before(async () => {
  // One app for the file, so the per-minute request limit is lifted here only.
  const fixture = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(ThrottlerStorage)
    .useValue({increment: async () => ({totalHits: 1, timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0})}).compile();
  app = fixture.createNestApplication({logger: ['error']});
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  fx = require('./incident-fixture.cjs')(app, db);
});
after(() => app?.close());

const status = async (promise, code, label = '') => {const r = await promise; assert.equal(r.status, code, `${label} ${r.req.method} ${r.req.path} -> ${r.status}`); return r.body;};
const report = (user, body) => fx.post('incidents', user, {requestKey: randomUUID(), category: 'VEHICLE_DAMAGE', severity: 'MEDIUM', ...body});
const activeFlags = (vehicleId) => db.vehicleSafetyFlag.count({where: {vehicleId, releasedAt: null}});

/** Drives an incident as staff through the given steps, always with the live version. */
async function drive(staff, id, steps) {
  let current = await status(fx.get('incidents/' + id, staff), 200);
  for (const to of steps) {
    current = to === 'TRIAGED'
      ? await status(fx.post(`incidents/${id}/triage`, staff, {category: current.category, severity: current.severity, reason: 'Phân loại sau kiểm tra', version: current.version}), 201)
      : await status(fx.post(`incidents/${id}/status`, staff, {status: to, reason: 'Chuyển bước xử lý', version: current.version}), 201, to);
  }
  return current;
}
async function evidence(user, id, kind, file, type = 'image/png') {
  return status(fx.upload(`incidents/${id}/evidence`, user, {kind, label: 'Tài liệu ' + kind}, file ?? await fx.png('#' + randomBytes(3).toString('hex')), type), 201, kind);
}

test('report: minimal form, idempotency, server-side scope, outsiders and append-only history', async () => {
  const f = await fx.c2c();
  const requestKey = randomUUID();
  const body = {requestKey, bookingId: f.trip.id, category: 'VEHICLE_COLLISION', severity: 'HIGH'};
  const incident = await status(fx.post('incidents', f.customer, body), 201);
  assert.equal(incident.status, 'REPORTED');
  assert.equal(incident.viewerRole, 'CUSTOMER');
  assert.equal(incident.occurredPrecision, 'UNKNOWN');
  assert.equal(incident.responsibilityStatus, 'NOT_ASSESSED');
  assert.equal(incident.contractId, f.contract.id);
  assert.equal(incident.handoverId, f.handover.id);

  // Same key: same incident, also when both arrive together. Different content under the key: conflict.
  assert.equal((await status(fx.post('incidents', f.customer, body), 201)).id, incident.id);
  await status(fx.post('incidents', f.customer, {...body, severity: 'LOW'}), 409);
  const parallelKey = randomUUID();
  const twins = await Promise.all([1, 2, 3].map(() => fx.post('incidents', f.customer, {...body, requestKey: parallelKey})));
  assert.deepEqual(twins.map((r) => r.status), [201, 201, 201]);
  assert.equal(new Set(twins.map((r) => r.body.id)).size, 1);

  // Client cannot set controlled fields, claim someone else's booking or report the future.
  await status(report(f.customer, {bookingId: f.trip.id, status: 'CLOSED'}), 400);
  await status(report(f.customer, {bookingId: f.trip.id, responsibilityStatus: 'DISPUTED'}), 400);
  await status(report(f.customer, {bookingId: f.trip.id, vehicleId: f.car.id}), 400);
  await status(report(f.customer, {vehicleId: f.car.id}), 404);
  await status(report(f.outsider, {bookingId: f.trip.id}), 404);
  await status(report(f.customer, {bookingId: f.trip.id, occurredAt: new Date(Date.now() + 3600_000).toISOString()}), 400);

  // Scope: customer, host, staff read; an outsider gets 404 everywhere.
  await status(fx.get('incidents/' + incident.id, f.host), 200);
  assert.equal((await status(fx.get('incidents/' + incident.id, f.staff), 200)).viewerRole, 'STAFF');
  await status(fx.get('incidents/' + incident.id, f.outsider), 404);
  await status(fx.upload(`incidents/${incident.id}/evidence`, f.outsider, {kind: 'DAMAGE_PHOTO', label: 'Ngoài phạm vi'}, await fx.png()), 404);
  await status(fx.get('staff/incidents', f.outsider), 403);
  assert.equal((await status(fx.get('incidents/my', f.outsider), 200)).items.length, 0);
  assert.equal((await status(fx.get('provider/incidents', f.outsider), 200)).items.length, 0);
  assert.ok((await status(fx.get('provider/incidents', f.host), 200)).items.some((i) => i.id === incident.id));
  const filtered = await status(fx.get(`staff/incidents?severity=HIGH&providerId=${f.car.providerId}`, f.staff), 200);
  assert.ok(filtered.items.length >= 2 && filtered.items.every((i) => i.severity === 'HIGH'));

  // Notifications: host, customer and staff; body carries no description.
  const sent = await db.notificationDelivery.findMany({where: {resourceId: incident.id, eventType: 'INCIDENT_REPORTED_HIGH'}});
  for (const who of [f.host, f.customer, f.staff]) {
    assert.deepEqual(sent.filter((n) => n.accountId === who.accountId).map((n) => n.channel).sort(), ['EMAIL', 'IN_APP']);
  }

  // Added facts keep the original report and the old value.
  const more = await status(fx.patch('incidents/' + incident.id, f.customer, {version: 1, location: 'Quận 7', note: 'Bổ sung địa điểm'}), 200);
  assert.equal(more.location, 'Quận 7');
  await status(fx.patch('incidents/' + incident.id, f.customer, {version: 1, location: 'Quận 1'}), 409);

  // The database refuses rewriting history, whoever asks.
  await assert.rejects(() => db.$executeRaw`UPDATE incident_event SET reason='x' WHERE incident_id=${incident.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`DELETE FROM vehicle_incident WHERE id=${incident.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`UPDATE vehicle_incident SET description='x', version=version+1 WHERE id=${incident.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`UPDATE vehicle_incident SET status='CLOSED', version=version+1 WHERE id=${incident.id}::uuid`);
  assert.ok(await db.auditEvent.count({where: {resourceId: incident.id, action: 'INCIDENT_REPORTED'}}));
});

test('lifecycle: roles, versions, concurrency, evidence request, resolution rules and reopen', async () => {
  const f = await fx.c2c();
  const {id} = await status(report(f.customer, {bookingId: f.trip.id}), 201);
  const ack = {status: 'ACKNOWLEDGED', reason: 'Đã tiếp nhận hồ sơ', version: 1};
  for (const who of [f.customer, f.host]) await status(fx.post(`incidents/${id}/status`, who, ack), 403);

  // Two staff act on the same version: exactly one wins.
  const other = await fx.user('in-staff2', ['STAFF']);
  const race = await Promise.all([fx.post(`incidents/${id}/status`, f.staff, ack), fx.post(`incidents/${id}/status`, other, ack)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await db.incidentEvent.count({where: {incidentId: id, toStatus: 'ACKNOWLEDGED'}}), 1);

  // A staff member who is a party to the case is not an independent handler.
  await db.roleGrant.create({data: {id: randomUUID(), accountId: f.host.accountId, role: 'STAFF', effectiveAt: fx.ago()}});
  await status(fx.post(`incidents/${id}/triage`, f.host, {category: 'OTHER', severity: 'LOW', reason: 'Tự phân loại', version: 2}), 403);

  await status(fx.post(`incidents/${id}/status`, f.staff, {status: 'TRIAGED', reason: 'Bỏ qua phân loại', version: 2}), 400);
  await status(fx.post(`incidents/${id}/status`, f.staff, {status: 'CLOSED', reason: 'Đóng tắt quy trình', version: 2}), 409);
  await drive(f.staff, id, ['TRIAGED', 'INVESTIGATING']);

  // Assignment
  await status(fx.post(`incidents/${id}/assignments`, f.staff, {scope: 'BONBON', reason: 'Nhận xử lý hồ sơ'}), 201);
  await status(fx.post(`incidents/${id}/assignments`, f.staff, {scope: 'BONBON', assigneeId: f.outsider.accountId, reason: 'Người không có quyền'}), 400);
  await status(fx.post(`incidents/${id}/assignments`, f.staff, {scope: 'BONBON', assigneeId: other.accountId, reason: 'Chuyển người phụ trách'}), 201);
  assert.equal(await db.incidentAssignment.count({where: {incidentId: id, scope: 'BONBON', endedAt: null}}), 1);

  // Evidence request reaches the customer; the handler hears about the answer.
  let current = await status(fx.get('incidents/' + id, f.staff), 200);
  current = await status(fx.post(`incidents/${id}/evidence-requests`, f.staff, {party: 'CUSTOMER', message: 'Cần ảnh góc sau xe', version: current.version}), 201);
  assert.equal(current.status, 'WAITING_FOR_CUSTOMER');
  const seen = await status(fx.get('incidents/' + id, f.customer), 200);
  assert.ok(seen.events.some((e) => e.action === 'EVIDENCE_REQUESTED' && e.reason === 'Cần ảnh góc sau xe'));
  assert.ok(seen.events.every((e) => e.reason !== 'Đã tiếp nhận hồ sơ' && !('actorId' in e)));
  assert.ok(seen.notifications.some((n) => n.eventType === 'INCIDENT_EVIDENCE_REQUESTED'));
  const photo = await evidence(f.customer, id, 'DAMAGE_PHOTO');
  assert.equal(await db.notificationDelivery.count({where: {resourceId: id, eventType: 'INCIDENT_EVIDENCE_ADDED', accountId: other.accountId, channel: 'IN_APP'}}), 1);

  // Severity change needs a reason and leaves an event.
  await status(fx.post(`incidents/${id}/severity`, f.staff, {severity: 'HIGH', version: current.version}), 400);
  current = await status(fx.post(`incidents/${id}/severity`, f.staff, {severity: 'HIGH', reason: 'Hư hỏng nặng hơn', version: current.version}), 201);
  assert.equal(current.reportedSeverity, 'MEDIUM');

  // Resolution: no closing without a recorded decision, and BonBon cannot declare liability.
  current = await drive(f.staff, id, ['RESOLUTION_PENDING']);
  await status(fx.post(`incidents/${id}/status`, f.staff, {status: 'RESOLVED', reason: 'Chưa có quyết định', version: current.version}), 409);
  const decision = {summary: 'Các bên thống nhất phương án', decidedBy: 'Các bên liên quan', decidedAt: fx.ago().toISOString(), basis: 'Biên bản thỏa thuận',
    evidenceId: photo.id, version: current.version};
  await status(fx.post(`incidents/${id}/resolutions`, f.staff, {...decision, decisionSource: 'BONBON_CASE_CLOSURE', responsibilityStatus: 'DETERMINED_BY_AUTHORIZED_PARTY'}), 400);
  await status(fx.post(`incidents/${id}/resolutions`, f.staff, {...decision, decisionSource: 'BONBON_CASE_CLOSURE', responsibilityStatus: 'NOT_ASSESSED', compensationAmount: '1'}), 400);
  await status(fx.post(`incidents/${id}/resolutions`, f.staff, {...decision, evidenceId: randomUUID(), decisionSource: 'PARTY_AGREEMENT', responsibilityStatus: 'NOT_ASSESSED'}), 400);
  await status(fx.post(`incidents/${id}/resolutions`, f.staff, {...decision, decisionSource: 'PARTY_AGREEMENT', responsibilityStatus: 'NOT_ASSESSED'}), 201);
  await assert.rejects(() => db.$executeRaw`DELETE FROM incident_resolution WHERE incident_id=${id}::uuid`);
  await drive(f.staff, id, ['RESOLVED', 'CLOSED']);
  await status(fx.upload(`incidents/${id}/evidence`, f.customer, {kind: 'DAMAGE_PHOTO', label: 'Sau khi đóng'}, await fx.png('red')), 409);

  // Reopened cases need a fresh resolution.
  current = await drive(f.staff, id, ['REOPENED', 'RESOLUTION_PENDING']);
  await status(fx.post(`incidents/${id}/status`, f.staff, {status: 'RESOLVED', reason: 'Dùng lại quyết định cũ', version: current.version}), 409);
});

test('evidence: real type check, original bytes, visibility, audit, supersede and immutability', async () => {
  const f = await fx.c2c();
  const {id} = await status(report(f.customer, {bookingId: f.trip.id}), 201);
  const png = await fx.png('navy');
  const send = (user, fields, file, type) => fx.upload(`incidents/${id}/evidence`, user, {label: 'Bằng chứng', ...fields}, file, type);

  const saved = await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, png), 201);
  assert.equal(saved.sha256, createHash('sha256').update(png).digest('hex'));
  assert.equal(saved.sizeBytes, png.length);
  assert.equal(saved.uploadedBy, f.customer.accountId);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, png), 409, 'duplicate');

  // Declared type is never trusted; video is not supported in this stage.
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, Buffer.from('MZ fake image'), 'image/png'), 400);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, png, 'application/pdf'), 400);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, png.subarray(0, png.length - 20), 'image/png'), 400);
  await status(send(f.customer, {kind: 'OTHER_DOCUMENT'}, fx.pdf('/OpenAction 2 0 R'), 'application/pdf'), 400);
  await status(send(f.customer, {kind: 'OTHER_DOCUMENT'}, Buffer.from('%PDF-1.4 no trailer'), 'application/pdf'), 400);
  await status(send(f.customer, {kind: 'VIDEO'}, png), 400);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO'}, Buffer.alloc(4 * 1024 * 1024 + 1), 'image/png'), 413);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO', incidentId: id}, await fx.png('gold')), 400);

  const police = await status(send(f.staff, {kind: 'POLICE_REPORT'}, fx.pdf(), 'application/pdf'), 201);
  const invoice = await status(send(f.host, {kind: 'REPAIR_INVOICE'}, fx.pdf(), 'application/pdf'), 201);
  assert.equal(police.mimeType, 'application/pdf');

  const [finance, ic] = await Promise.all([fx.user('in-fin', ['FINANCE']), fx.user('in-ic', ['STAFF'], 'INTERNAL_CONTROL')]);
  const open = (item, user) => fx.get(`case-evidence/${item.id}/content`, user);
  for (const [item, user, code] of [
    [saved, f.host, 200], [saved, f.staff, 200], [saved, f.outsider, 404], [saved, finance, 403], [saved, ic, 403],
    [police, f.staff, 200], [police, f.customer, 403], [police, f.host, 403], [police, ic, 403],
    [invoice, f.customer, 200], [invoice, finance, 200], [invoice, f.outsider, 404],
  ]) await status(open(item, user), code, item.kind);
  const file = await open(saved, f.customer).buffer(true).parse((res, done) => {const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => done(null, Buffer.concat(parts)));});
  assert.ok(file.body.equals(png));
  assert.match(file.headers['cache-control'], /no-store/);
  assert.match(file.headers['content-disposition'], /^attachment/);
  assert.equal(file.headers['x-content-type-options'], 'nosniff');
  assert.equal(await db.auditEvent.count({where: {resourceId: saved.id, action: 'CASE_EVIDENCE_DOWNLOADED'}}), 3); // host, staff, customer

  // Metadata a party may not read is not even listed.
  assert.ok(!(await status(fx.get('incidents/' + id, f.customer), 200)).evidence.some((e) => e.id === police.id));

  // Replacing adds a row; the original stays downloadable. Only the uploader may replace, and only once.
  await status(send(f.host, {kind: 'DAMAGE_PHOTO', supersedesId: saved.id}, await fx.png('pink')), 400);
  const newer = await status(send(f.customer, {kind: 'DAMAGE_PHOTO', supersedesId: saved.id}, await fx.png('white')), 201);
  await status(send(f.customer, {kind: 'DAMAGE_PHOTO', supersedesId: saved.id}, await fx.png('black')), 409);
  assert.equal(newer.supersedesId, saved.id);
  await status(open(saved, f.staff), 200);
  await assert.rejects(() => db.$executeRaw`UPDATE case_evidence SET label='x' WHERE id=${saved.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`DELETE FROM case_evidence WHERE id=${saved.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`UPDATE evidence_blob SET content='\\x00' WHERE key=(SELECT storage_key::uuid FROM case_evidence WHERE id=${saved.id}::uuid)`);
});

test('vehicle safety: blocks search, booking, approval, payment and handover; release needs staff and evidence', async () => {
  const f = await fx.c2c();
  const [renter, second] = await Promise.all([fx.user('in-r1'), fx.user('in-r2')]);
  await Promise.all([fx.eligible(renter, f.staff), fx.eligible(second, f.staff)]);
  const pending = await status(fx.requestBooking(f.car, renter, 1), 201);
  const unpaid = await fx.booking(f.car, second, {day: 10, status: 'APPROVED_AWAITING_PAYMENT'});
  const next = await fx.booking(f.car, second, {day: 20});
  const {handover} = await fx.prepareHandover(next, f.host);

  // A customer reporting on a trip not yet started raises an alert but cannot take the car offline.
  await status(report(second, {bookingId: next.id, severity: 'CRITICAL'}), 201);
  assert.equal(await activeFlags(f.car.id), 0);

  const incident = await status(report(f.customer, {bookingId: f.trip.id, category: 'SAFETY_ISSUE', severity: 'CRITICAL', vehicleDrivable: 'NO'}), 201);
  assert.equal(incident.vehicleLocked, true);
  assert.equal(await activeFlags(f.car.id), 1);
  const flag = await db.vehicleSafetyFlag.findFirst({where: {incidentId: incident.id}});
  assert.equal(flag.automatic, true);
  const staffView = await status(fx.get('incidents/' + incident.id, f.staff), 200);
  assert.deepEqual(staffView.affectedBookings.map((b) => b.id).sort(), [pending.id, unpaid.id, next.id].sort());

  await status(fx.get(`vehicles/public/${f.car.id}`, renter), 404);
  await status(fx.requestBooking(f.car, renter, 5), 404);
  await status(fx.post(`provider/bookings/${pending.id}/approve`, f.host, {}), 404);
  await status(fx.post(`bookings/${unpaid.id}/checkout`, second, {gateway: 'MOCK', idempotencyKey: randomUUID()}), 409);
  await status(fx.post(`handovers/${handover.id}/customer-confirm`, second, {}), 409);
  await assert.rejects(() => fx.booking(f.car, renter, {day: 25, status: 'REQUESTED'}), /safety flag/);
  // Existing bookings are untouched.
  for (const [b, s] of [[pending, 'REQUESTED'], [unpaid, 'APPROVED_AWAITING_PAYMENT'], [next, 'CONFIRMED']]) {
    assert.equal((await db.booking.findUnique({where: {id: b.id}})).status, s);
  }

  await status(fx.post(`safety-flags/${flag.id}/state`, f.host, {operationalState: 'REPAIRING', reason: 'Đưa xe vào xưởng'}), 201);
  const proof = await evidence(f.host, incident.id, 'REPAIR_INVOICE', fx.pdf(), 'application/pdf');
  const release = {reason: 'Đã kiểm tra an toàn sau sửa chữa', evidenceId: proof.id};
  await status(fx.post(`safety-flags/${flag.id}/release`, f.host, release), 403);
  await status(fx.post(`safety-flags/${flag.id}/release`, f.customer, release), 403);
  await status(fx.post(`safety-flags/${flag.id}/release`, f.staff, {reason: release.reason}), 400);
  await status(fx.post(`safety-flags/${flag.id}/release`, f.staff, {...release, evidenceId: randomUUID()}), 400);

  // Closing the incident does not unlock the car.
  let current = await drive(f.staff, incident.id, ['ACKNOWLEDGED', 'TRIAGED', 'RESOLUTION_PENDING']);
  await status(fx.post(`incidents/${incident.id}/resolutions`, f.staff, {summary: 'Đã xử lý xong sự cố', decisionSource: 'BONBON_CASE_CLOSURE', decidedBy: 'BonBon',
    decidedAt: fx.ago().toISOString(), basis: 'Hồ sơ sửa chữa', evidenceId: proof.id, responsibilityStatus: 'NOT_ASSESSED', version: current.version}), 201);
  current = await drive(f.staff, incident.id, ['RESOLVED', 'CLOSED']);
  assert.equal(current.vehicleLocked, true);
  await status(fx.requestBooking(f.car, renter, 5), 404);

  // A second incident keeps its own lock.
  const again = await status(report(f.host, {vehicleId: f.car.id, vehicleDrivable: 'NO'}), 201);
  assert.equal((await status(fx.post(`safety-flags/${flag.id}/release`, f.staff, release), 201)).vehicleAvailable, false);
  await status(fx.requestBooking(f.car, renter, 5), 404);
  await status(fx.post(`safety-flags/${flag.id}/release`, f.staff, release), 409);
  const flag2 = await db.vehicleSafetyFlag.findFirst({where: {incidentId: again.id}});
  const proof2 = await evidence(f.host, again.id, 'VEHICLE_PHOTO');
  assert.equal((await status(fx.post(`safety-flags/${flag2.id}/release`, f.staff, {...release, evidenceId: proof2.id}), 201)).vehicleAvailable, true);
  await status(fx.requestBooking(f.car, renter, 5), 201);
  await status(fx.post(`handovers/${handover.id}/customer-confirm`, second, {}), 201);
  const history = await status(fx.get(`vehicles/${f.car.id}/incidents`, f.host), 200);
  assert.equal(history.incidents.length, 3);
  assert.equal(history.locked, false);
});

test('safety lock and booking creation are serialised: no booking is created after the lock', async () => {
  const f = await fx.c2c();
  const renters = await Promise.all([1, 2, 3, 4].map(async (n) => fx.eligible(await fx.user('in-race' + n), f.staff)));
  const [locked, ...attempts] = await Promise.all([
    report(f.host, {vehicleId: f.car.id, severity: 'CRITICAL'}), ...renters.map((r, i) => fx.requestBooking(f.car, r, 1 + i * 3)),
  ]);
  assert.equal(locked.status, 201);
  assert.ok(attempts.every((r) => [201, 404].includes(r.status)), attempts.map((r) => r.status).join());
  const flag = await db.vehicleSafetyFlag.findFirst({where: {vehicleId: f.car.id}});
  const made = await db.booking.findMany({where: {vehicleId: f.car.id, id: {not: f.trip.id}}, include: {events: true}});
  assert.equal(made.length, attempts.filter((r) => r.status === 201).length);
  for (const b of made) assert.ok(b.events[0].createdAt <= flag.createdAt);
  await status(fx.requestBooking(f.car, renters[0], 20), 404);
});

test('insurance: verification, edits reset it, expiry, claim lifecycle and no finance side effects', async () => {
  const f = await fx.c2c();
  const {id} = await status(report(f.customer, {bookingId: f.trip.id, occurredAt: fx.ago(3600_000).toISOString()}), 201);
  const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  const body = {insurerName: 'Bảo hiểm Giả lập', policyNumber: 'GL-' + fx.hex(4), insuranceType: 'VOLUNTARY_MOTOR', insuredParty: 'Chủ xe giả lập', effectiveDate: day(-30), expirationDate: day(300)};
  const url = `vehicles/${f.car.id}/insurance-policies`;
  for (const [who, code] of [[f.customer, 403], [f.outsider, 403], [f.staff, 403]]) await status(fx.post(url, who, body), code);
  await status(fx.post(url, f.host, {...body, expirationDate: day(-31)}), 400);
  await status(fx.post(url, f.host, {...body, status: 'VERIFIED'}), 400);
  let policy = await status(fx.post(url, f.host, body), 201);
  assert.equal(policy.status, 'PENDING');
  await status(fx.post(url, f.host, {...body, policyNumber: body.policyNumber.toLowerCase()}), 409);

  const review = (user, version, to = 'VERIFIED') => fx.post(`insurance-policies/${policy.id}/review`, user, {status: to, note: 'Đối chiếu tài liệu', version});
  await status(review(f.staff, 1), 409, 'no document yet');
  const doc = await status(fx.upload(`insurance-policies/${policy.id}/documents`, f.host, {label: 'Giấy chứng nhận'}, fx.pdf(), 'application/pdf'), 201);
  await status(review(f.host, 1), 403);
  policy = await status(review(f.staff, 1), 201);
  assert.equal(policy.status, 'VERIFIED');
  await status(fx.get(`case-evidence/${doc.id}/content`, f.customer), 404);
  await status(fx.get(url, f.customer), 404);

  // Editing a verified policy sends it back to review.
  const edited = await status(fx.patch('insurance-policies/' + policy.id, f.host, {version: policy.version, coverageSummary: 'Phạm vi cập nhật'}), 200);
  assert.equal(edited.status, 'REQUIRES_REVIEW');
  await drive(f.staff, id, ['ACKNOWLEDGED', 'TRIAGED']);
  const open = {requestKey: randomUUID(), policyId: policy.id, claimedAmount: '3000000'};
  await status(fx.post(`incidents/${id}/claims`, f.staff, open), 409, 'unverified policy');
  policy = await status(review(f.staff, edited.version), 201);

  for (const who of [f.host, f.customer]) await status(fx.post(`incidents/${id}/claims`, who, open), 403);
  let claim = await status(fx.post(`incidents/${id}/claims`, f.staff, open), 201);
  assert.equal(claim.status, 'DRAFT');
  assert.equal(claim.policy.incidentWithinPolicyDates, true);
  assert.equal((await status(fx.post(`incidents/${id}/claims`, f.staff, open), 201)).id, claim.id);
  await status(fx.post(`incidents/${id}/claims`, f.staff, {...open, requestKey: randomUUID()}), 409, 'second open claim');

  const move = (to, extra = {}, user = f.staff) => fx.post(`insurance-claims/${claim.id}/status`, user, {status: to, reason: 'Cập nhật từ hãng bảo hiểm', version: claim.version, ...extra});
  await status(move('READY_TO_SUBMIT'), 409, 'no evidence');
  const decision = await evidence(f.staff, id, 'INSURANCE_DOCUMENT', fx.pdf(), 'application/pdf');
  claim = await status(move('READY_TO_SUBMIT'), 201);
  await status(move('PAID', {receivedAmount: '1', evidenceId: decision.id}), 409);
  claim = await status(move('SUBMITTED', {insurerReference: 'REF-GL-1'}), 201);
  await status(fx.patch('insurance-claims/' + claim.id, f.staff, {version: claim.version, claimedAmount: '9000000'}), 409);
  await assert.rejects(() => db.$executeRaw`UPDATE insurance_claim SET claimed_amount=9000000, version=version+1 WHERE id=${claim.id}::uuid`);
  await assert.rejects(() => db.$executeRaw`UPDATE insurance_claim SET status='PAID', version=version+1 WHERE id=${claim.id}::uuid`);
  claim = await status(move('UNDER_REVIEW'), 201);
  await status(move('PARTIALLY_APPROVED', {confirmedAmount: '2000000'}), 400, 'decision evidence required');
  await status(move('PARTIALLY_APPROVED', {confirmedAmount: '3000000', evidenceId: decision.id}), 400);
  await status(move('PARTIALLY_APPROVED', {confirmedAmount: '2000000', evidenceId: decision.id}, f.host), 403);
  claim = await status(move('PARTIALLY_APPROVED', {confirmedAmount: '2000000', evidenceId: decision.id}), 201);
  assert.equal(claim.receivedAmount, null);

  const customerView = await status(fx.get('insurance-claims/' + claim.id, f.customer), 200);
  assert.deepEqual(Object.keys(customerView).sort(), ['claimCode', 'id', 'status', 'viewerRole']);
  assert.equal((await status(fx.get('insurance-claims/' + claim.id, f.host), 200)).confirmedAmount, '2000000');
  // The case cannot close while the claim is open.
  let current = await drive(f.staff, id, ['RESOLUTION_PENDING']);
  await status(fx.post(`incidents/${id}/resolutions`, f.staff, {summary: 'Theo quyết định bảo hiểm', decisionSource: 'INSURANCE_PROVIDER', decidedBy: 'Bảo hiểm Giả lập',
    decidedAt: fx.ago().toISOString(), basis: 'Văn bản chấp thuận', evidenceId: decision.id, responsibilityStatus: 'NOT_ASSESSED', compensationAmount: '2000000', version: current.version}), 201);
  current = await drive(f.staff, id, ['RESOLVED']);
  await status(fx.post(`incidents/${id}/status`, f.staff, {status: 'CLOSED', reason: 'Đóng khi còn claim', version: current.version}), 409);
  claim = await status(move('PAID', {receivedAmount: '2000000', evidenceId: decision.id}), 201);
  claim = await status(move('CLOSED'), 201);
  assert.equal(claim.receivedAmount, '2000000');
  await drive(f.staff, id, ['CLOSED']);

  // Nothing above touched the ledger, refunds or payouts.
  const where = {where: {bookingId: f.trip.id}};
  assert.deepEqual(await Promise.all([db.financeLedgerTransaction.count(where), db.refund.count(where), db.providerPayout.count(where)]), [0, 0, 0]);
  await assert.rejects(() => db.$executeRaw`DELETE FROM insurance_claim_event WHERE claim_id=${claim.id}::uuid`);

  // Expiry: shown at once, stored by the sweep, and an expired policy cannot be verified again.
  await db.vehicleInsurancePolicy.update({where: {id: policy.id}, data: {expirationDate: new Date(day(-2))}});
  assert.equal((await status(fx.get(url, f.host), 200)).items[0].status, 'EXPIRED');
  await app.get(IncidentEscalationWorker).runSweep();
  const expired = await db.vehicleInsurancePolicy.findUnique({where: {id: policy.id}});
  assert.equal(expired.status, 'EXPIRED');
  await status(review(f.staff, expired.version), 409);
});

test('costs and deposit deduction: linked draft only, no automatic deduction, no double recovery', async () => {
  const f = await fx.c2c();
  const [finance, ic] = await Promise.all([fx.user('in-fin', ['FINANCE']), fx.user('in-ic', ['STAFF'], 'INTERNAL_CONTROL')]);
  const {id} = await status(report(f.host, {bookingId: f.trip.id}), 201);
  const photo = await evidence(f.host, id, 'DAMAGE_PHOTO');
  const police = await evidence(f.staff, id, 'POLICE_REPORT', fx.pdf(), 'application/pdf');
  const estimate = await evidence(f.host, id, 'REPAIR_ESTIMATE', fx.pdf(), 'application/pdf');
  const propose = (amount, evidenceIds = [photo.id], user = f.host) => fx.post(`incidents/${id}/deduction-proposals`, user, {proposedAmount: amount, reason: 'Đề xuất theo hồ sơ sự cố', evidenceIds});
  const cost = (user, kind, amount, evidenceId, extra = {}) => fx.post(`incidents/${id}/costs`, user, {kind, amount, description: 'Theo chứng từ', evidenceId, ...extra});

  await status(propose('500000'), 409, 'not yet acknowledged');
  await drive(f.staff, id, ['ACKNOWLEDGED', 'TRIAGED']);
  assert.equal(await db.depositDeduction.count({where: {bookingId: f.trip.id}}), 0);
  await status(propose('500000'), 409, 'no documented loss');

  await status(cost(f.host, 'REPAIR_ESTIMATE', '1500000', photo.id), 400, 'wrong document kind');
  await status(cost(f.customer, 'REPAIR_ESTIMATE', '1500000', estimate.id), 403);
  await status(cost(ic, 'REPAIR_ESTIMATE', '1500000', estimate.id), 403);
  const first = await status(cost(f.host, 'REPAIR_ESTIMATE', '1500000', estimate.id), 201);
  await status(cost(f.host, 'REPAIR_ESTIMATE', '1500000', estimate.id), 409, 'same document twice');
  await status(cost(f.host, 'REPAIR_ESTIMATE', '1200000', estimate.id, {supersedesId: first.id}), 201);
  await status(cost(f.host, 'REPAIR_ESTIMATE', '1100000', estimate.id, {supersedesId: first.id}), 400);

  for (const [who, code] of [[f.customer, 403], [f.staff, 403], [f.outsider, 404]]) await status(propose('500000', [photo.id], who), code);
  await status(propose('500000', [police.id]), 400, 'police report must not reach the deduction file');
  await status(propose('1200001'), 409, 'above documented loss');
  const draft = await status(propose('700000', [photo.id, estimate.id]), 201);
  assert.equal(draft.status, 'DRAFT');
  const row = await db.depositDeduction.findUnique({where: {id: draft.id}, include: {evidence: true}});
  assert.equal(row.incidentId, id);
  assert.equal(row.evidence.length, 2);
  await status(propose('600000'), 409, 'would exceed the loss together with the first draft');
  // Two proposals racing for the same remaining loss: only one fits.
  const race = await Promise.all([propose('400000'), propose('400000')]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  await assert.rejects(() => db.$executeRaw`UPDATE deposit_deduction SET incident_id=NULL WHERE id=${draft.id}::uuid`);

  // Recoveries belong to FINANCE and are capped by the same loss.
  await status(cost(f.staff, 'CUSTOMER_PAYMENT', '100000', photo.id), 403);
  await status(cost(finance, 'CUSTOMER_PAYMENT', '100001', photo.id), 409);
  await status(cost(finance, 'CUSTOMER_PAYMENT', '100000', photo.id, {ledgerTransactionId: randomUUID()}), 400);
  await status(cost(finance, 'CUSTOMER_PAYMENT', '100000', photo.id), 201);
  const books = await status(fx.get(`incidents/${id}/financials`, finance), 200);
  assert.deepEqual([books.summary.documentedLoss, books.summary.depositPending, books.summary.customerPayments, books.summary.remaining], ['1200000', '1100000', '100000', '0']);
  assert.equal(books.financialHold, 'OWNER_APPROVAL_REQUIRED');
  await status(fx.get(`incidents/${id}/financials`, f.customer), 403);
  await status(fx.get(`incidents/${id}/financials`, f.outsider), 404);

  // Loss corrected downwards: the existing review step now refuses the old amount but accepts a smaller one.
  const active = books.costs.find((c) => c.kind === 'REPAIR_ESTIMATE' && c.active);
  await status(cost(f.host, 'REPAIR_ESTIMATE', '1000000', estimate.id, {supersedesId: active.id}), 201);
  await status(fx.post(`provider/deposit-deductions/${draft.id}/submit`, f.host, {}), 201);
  const decide = (body) => fx.post(`staff/deposit-deductions/${draft.id}/review`, f.staff, {reviewNote: 'Theo chi phí chứng minh', ...body});
  await status(decide({decision: 'APPROVE'}), 409);
  await status(decide({decision: 'PARTIALLY_APPROVE', approvedAmount: '500000'}), 201);
  // Customer still has the dispute right of the existing workflow; no refund or ledger row was created.
  await status(fx.post(`deposit-deductions/${draft.id}/dispute`, f.customer, {reason: 'Không đồng ý với mức này'}), 201);
  assert.equal(await db.financeLedgerTransaction.count({where: {bookingId: f.trip.id}}), 0);
  assert.equal(await db.refund.count({where: {bookingId: f.trip.id}}), 0);
});

test('B2C: branch isolation, fixed positions, provider assignment', async () => {
  const staff = await fx.user('ib-staff', ['STAFF']);
  const [owner, managerA, vehicleManager, handoverStaff, bookingStaff, managerB, customer] = await Promise.all(
    ['own', 'ma', 'vm', 'hs', 'bs', 'mb', 'cu'].map((n) => fx.user('ib-' + n)));
  const {id: businessId, providerId} = await status(fx.post('businesses', owner, {legalName: 'Incident B2C', taxCode: '03' + String(Math.floor(1e7 + Math.random() * 8.9e7)),
    registeredAddress: '123 Đường Mẫu, Quận 1', representativeName: 'Đại Diện'}), 201);
  await db.business.update({where: {id: businessId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
  await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
  await db.businessVerification.create({data: {id: randomUUID(), businessId, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: fx.later()}});
  const branch = async (n) => (await status(fx.post(`businesses/${businessId}/branches`, owner, {code: `CN-${n}-` + fx.hex(2), name: 'Chi nhánh ' + n, address: '1 Đường Mẫu, Quận 1'}), 201)).id;
  const a = await branch('A'), b = await branch('B');
  for (const [user, branchId, position] of [[managerA, a, 'MANAGER'], [vehicleManager, a, 'VEHICLE_MANAGER'], [handoverStaff, a, 'HANDOVER_STAFF'], [bookingStaff, a, 'BOOKING_STAFF'], [managerB, b, 'MANAGER']]) {
    const employeeId = randomUUID();
    await db.businessEmployee.create({data: {id: employeeId, businessId, accountId: user.accountId, status: 'ACTIVE', isOwner: false}});
    await db.branchEmployeeAssignment.create({data: {id: randomUUID(), businessId, branchId, employeeId, position, status: 'ACTIVE'}});
  }
  const car = await fx.vehicle({providerId, businessId, branchId: a, ownerId: owner.accountId, staffId: staff.accountId});
  const trip = await fx.booking(car, customer);

  for (const user of [managerB, bookingStaff]) await status(report(user, {vehicleId: car.id}), 404);
  const mine = await status(report(handoverStaff, {bookingId: trip.id, description: 'Phát hiện khi bàn giao'}), 201);
  const other = await status(report(managerA, {vehicleId: car.id}), 201);
  for (const user of [owner, managerA, vehicleManager]) {
    await status(fx.get('incidents/' + mine.id, user), 200);
    assert.equal((await status(fx.get('provider/incidents', user), 200)).items.length, 2);
  }
  for (const user of [managerB, bookingStaff]) {
    await status(fx.get('incidents/' + mine.id, user), 404);
    assert.equal((await status(fx.get('provider/incidents', user), 200)).items.length, 0);
    await status(fx.get(`vehicles/${car.id}/incidents`, user), 404);
  }
  // Handover staff read back only their own report and decide nothing about money or insurance.
  await status(fx.get('incidents/' + mine.id, handoverStaff), 200);
  await status(fx.get('incidents/' + other.id, handoverStaff), 404);
  assert.deepEqual((await status(fx.get('provider/incidents', handoverStaff), 200)).items.map((i) => i.id), [mine.id]);
  const photo = await evidence(handoverStaff, mine.id, 'DAMAGE_PHOTO');
  const url = `vehicles/${car.id}/insurance-policies`;
  const policy = {insurerName: 'Bảo hiểm B2C', policyNumber: 'B2C-' + fx.hex(4), insuranceType: 'MANDATORY_LIABILITY', insuredParty: 'Doanh nghiệp', effectiveDate: '2026-01-01', expirationDate: '2036-01-01'};
  for (const user of [handoverStaff, vehicleManager, managerB]) {
    await status(fx.post(url, user, policy), 403);
    const r = await fx.post(`incidents/${mine.id}/deduction-proposals`, user, {proposedAmount: '1000', reason: 'Không có quyền', evidenceIds: [photo.id]});
    assert.ok([403, 404].includes(r.status));
  }
  await status(fx.post(url, managerA, policy), 201);

  // Vehicle manager runs the car's operating state; handover staff do not.
  await status(fx.post(`incidents/${mine.id}/safety-flags`, handoverStaff, {operationalState: 'UNDER_INSPECTION', reason: 'Cần kiểm tra'}), 403);
  await status(fx.post(`incidents/${mine.id}/safety-flags`, vehicleManager, {operationalState: 'UNDER_INSPECTION', reason: 'Cần kiểm tra'}), 201);

  const people = await status(fx.get(`incidents/${mine.id}/assignable`, managerA), 200);
  assert.deepEqual(people.items.map((i) => i.id).sort(), [owner, managerA, vehicleManager].map((u) => u.accountId).sort());
  assert.ok(people.items.every((i) => i.label.includes('***')));
  await status(fx.get(`incidents/${mine.id}/assignable`, vehicleManager), 403);
  const assign = (user, assignee) => fx.post(`incidents/${mine.id}/assignments`, user, {scope: 'PROVIDER', assigneeId: assignee.accountId, reason: 'Phân công theo dõi'});
  await status(assign(vehicleManager, vehicleManager), 403);
  await status(assign(managerA, managerB), 400);
  await status(assign(managerA, vehicleManager), 201);
});

test('Internal Control reads masked data and changes nothing; escalation waits for configuration', async () => {
  const f = await fx.c2c();
  const [ic, admin] = await Promise.all([fx.user('ic', ['STAFF'], 'INTERNAL_CONTROL'), fx.user('ic-adm', ['ADMIN'])]);
  const {id} = await status(report(f.customer, {bookingId: f.trip.id, severity: 'CRITICAL', description: 'Liên hệ 0901234567', location: 'Quận 3', injuryStatus: 'REPORTED'}), 201);
  const photo = await evidence(f.customer, id, 'DAMAGE_PHOTO');
  const flag = await db.vehicleSafetyFlag.findFirst({where: {incidentId: id}});

  const view = await status(fx.get('incidents/' + id, ic), 200);
  assert.equal(view.viewerRole, 'INTERNAL_CONTROL');
  assert.deepEqual([view.description, view.location, view.injuryStatus], ['Đã ẩn', 'Đã ẩn', 'Đã ẩn']);
  assert.ok(view.events.length && !JSON.stringify(view).includes('0901234567') && !JSON.stringify({...view, notifications: []}).includes(f.customer.accountId));
  assert.ok(view.evidence.every((e) => !e.downloadable));
  await status(fx.get('staff/incidents', ic), 200);
  await status(fx.get(`incidents/${id}/financials`, ic), 200);
  const v = {version: view.version, reason: 'Kiểm soát nội bộ'};
  for (const [route, body] of [
    [`incidents/${id}/status`, {...v, status: 'ACKNOWLEDGED'}], [`incidents/${id}/triage`, {...v, category: 'OTHER', severity: 'LOW'}],
    [`incidents/${id}/severity`, {...v, severity: 'LOW'}], [`incidents/${id}/assignments`, {scope: 'BONBON', reason: 'Tự nhận việc'}],
    [`incidents/${id}/evidence-requests`, {party: 'CUSTOMER', message: 'Yêu cầu thêm', version: view.version}],
    [`incidents/${id}/safety-flags`, {operationalState: 'REPAIRING', reason: 'Khóa thêm'}], [`safety-flags/${flag.id}/release`, {reason: 'Mở khóa xe', evidenceId: photo.id}],
    [`incidents/${id}/claims`, {requestKey: randomUUID(), policyId: randomUUID()}],
    [`incidents/${id}/costs`, {kind: 'OTHER_COST', amount: '1', description: 'Ghi thử', evidenceId: photo.id}],
  ]) await status(fx.post(route, ic, body), 403, route);
  await status(fx.patch('incidents/' + id, ic, {version: view.version, note: 'Sửa hồ sơ'}), 403);
  await status(fx.upload(`incidents/${id}/evidence`, ic, {kind: 'OTHER_DOCUMENT', label: 'Tài liệu'}, await fx.png('lime')), 403);

  // No SLA configured: the sweep escalates nothing. With a test value it escalates once.
  const worker = app.get(IncidentEscalationWorker);
  assert.equal((await worker.runSweep()).escalated, 0);
  assert.equal((await db.vehicleIncident.findUnique({where: {id}})).escalatedAt, null);
  assert.ok((await worker.runSweep(0)).escalated >= 1);
  assert.ok((await db.vehicleIncident.findUnique({where: {id}})).escalatedAt);
  await worker.runSweep(0);
  assert.equal(await db.incidentEvent.count({where: {incidentId: id, action: 'ESCALATED'}}), 1);
  assert.equal(await db.notificationDelivery.count({where: {resourceId: id, eventType: 'INCIDENT_ESCALATED', accountId: admin.accountId, channel: 'IN_APP'}}), 1);
});
