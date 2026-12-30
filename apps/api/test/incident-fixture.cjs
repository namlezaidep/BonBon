// Shared by incident.test.cjs, security.test.cjs and the browser suites. Synthetic data only.
const {randomUUID, randomBytes} = require('node:crypto');
const argon2 = require('argon2');
const request = require('supertest');
const sharp = require('sharp');

const password = 'Synthetic incident 9912';
const hash = argon2.hash(password, {type: argon2.argon2id});
const hex = (n) => randomBytes(n).toString('hex').toUpperCase();
const ago = (ms = 1000) => new Date(Date.now() - ms);
const later = (ms = 86400_000) => new Date(Date.now() + ms);

module.exports = (app, db, beforeLogin = async () => {}) => {
  const call = (method) => (route, user, body) => {
    const r = request(app.getHttpServer())[method]('/api/v1/' + route).set('Authorization', 'Bearer ' + user.token);
    return body === undefined ? r : r.send(body);
  };
  const get = call('get'), post = call('post'), put = call('put'), patch = call('patch');
  const extension = {'image/png': 'x.png', 'image/jpeg': 'x.jpg', 'image/webp': 'x.webp', 'application/pdf': 'x.pdf'};
  const upload = (route, user, fields, buffer, contentType = 'image/png', filename = extension[contentType] ?? 'x.bin') => {
    let r = request(app.getHttpServer()).post('/api/v1/' + route).set('Authorization', 'Bearer ' + user.token);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r.attach('file', buffer, {filename, contentType});
  };

  async function user(prefix, roles = [], profile = null) {
    const accountId = randomUUID(), contact = `${prefix}-${randomUUID()}@example.invalid`;
    await db.account.create({data: {id: accountId, passwordHash: await hash, status: 'ACTIVE',
      contacts: {create: {id: randomUUID(), kind: 'EMAIL', normalized: contact, verifiedAt: ago()}},
      roleGrants: {create: ['CUSTOMER', ...roles].map((role) => ({id: randomUUID(), role, profile: role === 'CUSTOMER' ? null : profile, effectiveAt: ago()}))}}});
    await beforeLogin();
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({contact, password});
    if (!login.body.accessToken) throw Error('login ' + login.status);
    return {accountId, contact, token: login.body.accessToken};
  }

  async function vehicle({providerId, ownerId, businessId = null, branchId = null, staffId, model = 'Safe'}) {
    const id = randomUUID(), evidenceId = randomUUID(), priceId = randomUUID(), policyId = randomUUID(), policyVersionId = randomUUID();
    const vin = 'NCB' + hex(7), type = businessId ? 'B2C' : 'C2C';
    await db.$transaction(async (tx) => {
      await tx.vehicle.create({data: {id, providerId, providerType: type, businessId, branchId, vin, plate: '51N' + hex(3), createdById: ownerId, managerId: ownerId,
        details: {brand: 'BonBon', model, year: 2026, color: 'Xanh', category: 'SUV', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'},
        reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
      await tx.vehicleMedia.create({data: {id: randomUUID(), vehicleId: id, kind: 'PHOTO', label: 'Cover', content: new Uint8Array([1]), sha256: 'a'.repeat(64), isCover: true}});
      await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: id, normalizedVin: vin, legalOwnerName: 'Owner', operatorType: type,
        relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: 'b'.repeat(64), mimeType: 'image/png', sizeBytes: 12,
        verificationStatus: 'APPROVED', submittedBy: ownerId}});
      await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, businessBranchId: branchId, vehicleRefId: id, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
      await tx.vehiclePrice.create({data: {id: priceId, vehicleId: id, actorId: ownerId, version: 1, dailyPrice: '1000000'}});
      await tx.rentalPolicy.create({data: {id: policyId, vehicleId: id, providerId, category: 'RETURN', createdById: ownerId}});
      await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'Fixture', status: 'ACTIVE', authorId: ownerId, updatedById: staffId, effectiveAt: ago()}});
    });
    return {id, providerId, businessId, branchId, priceId, policyId, policyVersionId, ownerId};
  }

  /** paySeconds: what is left of the 30-minute payment window. */
  async function booking(car, customer, {day = 1, status = 'CONFIRMED', paySeconds = 1800} = {}) {
    const id = randomUUID(), startAt = new Date(Date.UTC(2035, 5, day)), endAt = new Date(Date.UTC(2035, 5, day + 2));
    await db.$transaction(async (tx) => {
      await tx.booking.create({data: {id, code: 'BB-' + id.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId: car.id,
        providerId: car.providerId, businessId: car.businessId, branchId: car.branchId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon Safe'}});
      await tx.bookingPriceSnapshot.create({data: {bookingId: id, priceVersionId: car.priceId, priceVersion: 1, priceEffectiveAt: ago(), snapshotAt: new Date(), dailyPrice: '1000000',
        rentalDays: 2, rentAmount: '2000000', currency: 'VND', depositAmount: '5000000', depositPolicyVersionId: car.policyVersionId}});
      await tx.bookingPolicySnapshot.create({data: {bookingId: id, policyVersionId: car.policyVersionId, policyId: car.policyId, version: 1, category: 'RETURN', content: 'Fixture', source: 'PROVIDER', effectiveAt: ago()}});
      if (status === 'REQUESTED') return;
      await tx.bookingApprovalMarker.create({data: {bookingId: id, actorId: car.ownerId}});
      await tx.bookingReservation.create({data: {bookingId: id, vehicleId: car.id, startAt, endAt}});
      await tx.$executeRaw`WITH i AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=i.at+make_interval(secs => ${paySeconds - 1800}::int),
        payment_expires_at=i.at+make_interval(secs => ${paySeconds - 1800}::int)+interval '30 minutes', clock_checked_at=i.at FROM i WHERE id=${id}::uuid`;
      if (status === 'APPROVED_AWAITING_PAYMENT') return;
      const paidAt = new Date();
      const part = (componentType, amount) => ({id: randomUUID(), componentType, expectedAmount: amount, paidAmount: amount, status: 'SUCCEEDED', paidAt});
      await tx.payment.create({data: {id: randomUUID(), bookingId: id, paymentCode: 'PAY-' + hex(5), idempotencyKey: randomUUID(), totalAmount: '7000000', paidAmount: '7000000', currency: 'VND',
        gateway: 'MOCK', depositPolicyVersionId: car.policyVersionId, status: 'SUCCEEDED', expiresAt: later(1800_000), paidAt,
        allocations: {create: [part('RENTAL_FEE', '2000000'), part('DEPOSIT', '5000000')]}}});
      await tx.booking.update({where: {id}, data: {status: 'CONFIRMED'}});
    });
    return {id, customer, car};
  }

  /** Runs contract and handover through the real API up to the customer's confirmation. */
  async function prepareHandover(b, provider) {
    const ok = async (p) => {const r = await p; if (r.status > 201) throw Error(`${r.req.path} -> ${r.status}`); return r.body;};
    const contract = await ok(post('contracts', provider, {bookingId: b.id}));
    await ok(post(`contracts/${contract.id}/accept`, b.customer, {}));
    const handover = await ok(put(`bookings/${b.id}/handover`, provider, {odometerKm: 100, fuelOrBatteryPct: 90, location: 'HCM'}));
    await ok(post(`handovers/${handover.id}/provider-confirm`, provider, {}));
    return {contract, handover};
  }

  async function c2c({start = true} = {}) {
    const [host, staff, customer, outsider] = await Promise.all([user('in-host'), user('in-staff', ['STAFF']), user('in-cust'), user('in-out')]);
    const {providerId} = (await post('hosts/register', host, {legalFullName: 'Incident Host'})).body;
    const row = await db.c2CHost.update({where: {providerId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
    await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
    await db.hostVerification.create({data: {id: randomUUID(), hostId: row.id, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: later()}});
    const car = await vehicle({providerId, ownerId: host.accountId, staffId: staff.accountId});
    const trip = await booking(car, customer);
    const papers = await prepareHandover(trip, host);
    if (start) await post(`handovers/${papers.handover.id}/customer-confirm`, customer, {}).expect(201);
    return {host, staff, customer, outsider, car, trip, ...papers};
  }

  /** One verified business with branches A and B; people maps a name to [position, 'A' | 'B']. */
  async function b2c(people) {
    const [owner, staff, customer, ...members] = await Promise.all(['own', 'st', 'cu', ...Object.keys(people)].map((n, i) => user('bz-' + n.toLowerCase(), i === 1 ? ['STAFF'] : [])));
    const {id: businessId, providerId} = (await post('businesses', owner, {legalName: 'Synthetic B2C', taxCode: '03' + String(Math.floor(1e7 + Math.random() * 8.9e7)),
      registeredAddress: '123 Đường Mẫu, Quận 1', representativeName: 'Đại Diện'}).expect(201)).body;
    await db.business.update({where: {id: businessId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
    await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
    await db.businessVerification.create({data: {id: randomUUID(), businessId, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: later()}});
    const branches = {};
    for (const n of ['A', 'B']) branches[n] = (await post(`businesses/${businessId}/branches`, owner, {code: `CN-${n}-` + hex(2), name: 'Chi nhánh ' + n, address: '1 Đường Mẫu, Quận 1'}).expect(201)).body.id;
    const byName = {};
    for (const [i, [name, [position, branch]]] of Object.entries(people).entries()) {
      const employeeId = randomUUID();
      await db.businessEmployee.create({data: {id: employeeId, businessId, accountId: members[i].accountId, status: 'ACTIVE', isOwner: false}});
      await db.branchEmployeeAssignment.create({data: {id: randomUUID(), businessId, branchId: branches[branch], employeeId, position, status: 'ACTIVE'}});
      byName[name] = members[i];
    }
    const car = await vehicle({providerId, businessId, branchId: branches.A, ownerId: owner.accountId, staffId: staff.accountId});
    const trip = await booking(car, customer);
    return {owner, staff, customer, businessId, providerId, branches, car, trip, ...byName};
  }

  async function eligible(customer, staff) {
    await db.identityDocumentReview.createMany({data: ['CCCD', 'GPLX'].map((kind) => ({id: randomUUID(), accountId: customer.accountId, kind, version: 1, status: 'APPROVED',
      reviewerId: staff.accountId, reason: 'Fixture', decidedAt: new Date(), validUntil: later()}))});
    return customer;
  }
  const requestBooking = (car, customer, day) => post('bookings', customer, {vehicleId: car.id, requestKey: randomUUID(), startDate: `2035-08-${String(day).padStart(2, '0')}`,
    endDate: `2035-08-${String(day + 1).padStart(2, '0')}`, priceVersionId: car.priceId, policyVersionIds: [car.policyVersionId]});

  const png = (color = 'teal') => sharp({create: {width: 6, height: 6, channels: 3, background: color}}).png().toBuffer();
  const pdf = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog${extra}/N(${randomUUID()})>>endobj\ntrailer<</Root 1 0 R>>\nstartxref\n9\n%%EOF\n`);

  return {password, get, post, put, patch, upload, user, vehicle, booking, prepareHandover, c2c, b2c, eligible, requestBooking, png, pdf, hex, ago, later};
};
