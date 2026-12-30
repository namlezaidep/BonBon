import {test, expect, type Page} from '@playwright/test';
import {db, fx, open, SYNTHETIC_MODEL} from './system-flow';

test.afterAll(() => db.$disconnect());

/** A request from the signed-in browser, so cookies, Origin and the web proxy rules apply. */
const from = (page: Page, url: string, body?: object) => page.evaluate(async ([to, data]) => (await fetch(to as string, data
  ? {method: 'POST', headers: {'Content-Type': 'application/json', 'X-BonBon-Action': '1'}, body: JSON.stringify(data)} : {})).status, [url, body] as const);

test('E: nobody reaches records, branches or money outside their role', async ({browser}) => {
  test.setTimeout(240_000);
  const f = await fx.b2c({handover: ['HANDOVER_STAFF', 'B'], manager: ['MANAGER', 'B']});
  const rival = await fx.c2c({start: false});
  const [treasurer, auditor, boss] = [await fx.user('sys-fin', ['FINANCE']), await fx.user('sys-ic', ['STAFF'], 'INTERNAL_CONTROL'), await fx.user('sys-adm', ['ADMIN'])];
  const paymentId = (await db.payment.findFirstOrThrow({where: {bookingId: f.trip.id}})).id;
  const bank = (await fx.post('provider/bank-accounts', f.owner, {providerId: f.providerId, bankName: 'Ngân hàng mẫu', bankCode: 'SYN', accountNumber: '000000123456', accountHolder: 'SYNTHETIC', isPrimary: true})).body;
  const refund = {paymentId, refundType: 'DEPOSIT_REFUND', amount: '5000000', reason: 'Tự hoàn tiền cọc'};

  // Another customer, in the browser and straight at the API.
  const [outsider, renter] = [await open(browser, rival.customer.contact), await open(browser, f.customer.contact)];
  await outsider.goto('/yeu-cau-thue/' + f.trip.id);
  await expect(outsider.getByRole('alert').filter({hasText: /\S/})).toBeVisible();
  for (const url of [`/api/vehicle/bookings/${f.trip.id}`, `/api/payments/payments/${paymentId}`, `/api/payments/bookings/${f.trip.id}/payments`, `/api/rentals/bookings/${f.trip.id}/lifecycle`]) {
    expect(await from(renter, url), url).toBe(200); // the address is right: its own customer may read it
    expect([403, 404], url).toContain(await from(outsider, url));
  }
  for (const [url, body] of [['/api/aftercare/finance/refunds', refund], ['/api/finance/finance/provider-payouts/prepare', {bookingId: f.trip.id}], [`/api/finance/finance/bank-accounts/${bank.id}/verify`, {decision: 'VERIFY', note: 'Tự xác minh'}]] as const) {
    expect(await from(outsider, url, body), url).toBe(403);
  }
  for (const url of ['/finance/hoan-tien', '/finance/provider-payouts', '/finance/ledger']) {
    await outsider.goto(url);
    await expect(outsider.getByRole('button', {name: /Duyệt|giải ngân|Xác minh/})).toHaveCount(0);
  }

  // Another provider, and staff of another branch.
  const {version} = await db.vehicle.findUniqueOrThrow({where: {id: f.car.id}});
  for (const who of [rival.host, f.handover, f.manager]) {
    expect([403, 404]).toContain((await fx.get('vehicles/' + f.car.id, who)).status);
    expect([403, 404]).toContain((await fx.post(`vehicles/${f.car.id}/listing`, who, {version, action: 'PAUSE'})).status);
    expect([403, 404]).toContain((await fx.post('contracts', who, {bookingId: f.trip.id})).status);
  }
  // The owner cannot approve the car, itself or its money.
  expect((await fx.post(`staff/vehicles/${f.car.id}/review`, f.owner, {version, action: 'APPROVE', reason: 'Tự duyệt'})).status).toBeGreaterThanOrEqual(403);
  expect((await fx.post(`finance/bank-accounts/${bank.id}/verify`, f.owner, {decision: 'VERIFY', note: 'Tự xác minh'})).status).toBe(403);

  // Internal Control only reads. Admin and Staff cannot pay out in Finance's place; by the documented workflow they may ask for a refund.
  for (const who of [auditor, boss, f.staff]) {
    expect((await fx.post('finance/provider-payouts/prepare', who, {bookingId: f.trip.id})).status).toBe(403);
  }
  expect((await fx.post('finance/refunds', auditor, refund)).status).toBe(403);
  expect((await fx.get('finance/ledger', auditor)).status).toBe(200);
  expect(await db.refund.count({where: {bookingId: f.trip.id}})).toBe(0);
  expect(await db.providerPayout.count({where: {bookingId: f.trip.id}})).toBe(0);
  expect((await db.vehicle.findUniqueOrThrow({where: {id: f.car.id}})).listingStatus).toBe('PUBLISHED');

  // Roles are not something an account can ask for.
  const {accountId, contact} = rival.customer;
  expect((await fx.post('auth/register', rival.customer, {contact: 'x-' + contact, password: fx.password, role: 'ADMIN'})).status).toBe(400);
  expect((await db.roleGrant.findMany({where: {accountId}})).map((r) => r.role)).toEqual(['CUSTOMER']);

  // The same request sent twice at once does its work once.
  const twice = await Promise.all([1, 2].map(() => fx.post('finance/refunds', treasurer, refund)));
  expect(twice.map((r) => r.status).sort()).toEqual([201, 409]);
  const car = await fx.vehicle({providerId: rival.car.providerId, ownerId: rival.host.accountId, staffId: rival.staff.accountId, model: SYNTHETIC_MODEL});
  await fx.eligible(rival.outsider, rival.staff);
  const body = {vehicleId: car.id, requestKey: crypto.randomUUID(), startDate: '2035-08-01', endDate: '2035-08-02', priceVersionId: car.priceId, policyVersionIds: [car.policyVersionId]};
  await Promise.all([1, 2].map(() => fx.post('bookings', rival.outsider, body)));
  expect(await db.booking.count({where: {vehicleId: car.id}})).toBe(1);

  // Signed out means out.
  await outsider.goto('/tai-khoan');
  await outsider.getByRole('button', {name: 'Đăng xuất', exact: true}).click();
  await expect(outsider).toHaveURL(/\/dang-nhap$/);
  expect(await from(outsider, '/api/vehicle/bookings/my')).toBe(401);
});
