import {test, expect, type Locator, type Page} from '@playwright/test';
import {approve, callback, db, feePolicy, fx, ledger, open, orderOf, startPayment, SYNTHETIC_MODEL} from './system-flow';

test.afterAll(() => db.$disconnect());

/** One host with a public car that carries the synthetic deposit, and two customers who may book. */
async function shop() {
  const f = await fx.c2c({start: false});
  const car = await fx.vehicle({providerId: f.car.providerId, ownerId: f.host.accountId, staffId: f.staff.accountId, model: SYNTHETIC_MODEL});
  await Promise.all([f.customer, f.outsider].map((u) => fx.eligible(u, f.staff)));
  return {...f, car, first: f.customer, second: f.outsider};
}
const bookingOf = (id: string) => db.booking.findUniqueOrThrow({where: {id}, include: {payments: {include: {exceptions: true}}, reservation: true}});

test('C: two customers want the same days; one is approved, the other can be turned down', async ({browser}) => {
  test.setTimeout(150_000);
  const f = await shop();
  const [a, b] = (await Promise.all([f.first, f.second].map((u) => fx.requestBooking(f.car, u, 1)))).map((r) => r.body.id as string);
  const host = await open(browser, f.host.contact);
  await approve(host, a!);
  await host.goto('/nha-cung-cap/yeu-cau-thue/' + b);
  host.once('dialog', (d) => d.accept());
  await host.getByRole('button', {name: 'Duyệt yêu cầu'}).click();
  await expect(host.getByRole('alert').filter({hasText: 'đã thay đổi'})).toBeVisible();
  expect((await bookingOf(b!)).status).toBe('REQUESTED');
  await host.getByLabel('Lý do từ chối').fill('Xe đã có người thuê');
  await host.getByRole('button', {name: 'Từ chối yêu cầu'}).click();
  await expect(host.locator('header').getByText('Bị từ chối', {exact: true})).toBeVisible();
  const loser = await open(browser, f.second.contact);
  await loser.goto('/yeu-cau-thue/' + b);
  await expect(loser.getByText('Xe đã có người thuê')).toBeVisible();
  expect((await fx.post(`bookings/${b}/checkout`, f.second, {gateway: 'MOCK', idempotencyKey: crypto.randomUUID()})).status).toBe(409);
  expect(await db.bookingReservation.count({where: {vehicleId: f.car.id, releasedAt: null}})).toBe(1);
});

test('C: the payment window closes, the car is free again and late money never revives the booking', async ({browser, request}) => {
  test.setTimeout(180_000);
  const f = await shop();
  const customer = await open(browser, f.first.contact);
  const trip = await fx.booking(f.car, f.first, {day: 20, status: 'APPROVED_AWAITING_PAYMENT', paySeconds: 40});
  const order = await orderOf(await startPayment(customer, trip.id));
  await expect.poll(async () => (await bookingOf(trip.id)).status, {timeout: 75_000}).toBe('EXPIRED'); // the real expiry worker
  await customer.goto('/yeu-cau-thue/' + trip.id);
  await expect(customer.getByText('Lịch xe đã được giải phóng.')).toBeVisible();
  expect((await bookingOf(trip.id)).reservation?.releasedAt).not.toBeNull();

  expect((await callback(request, order)).status()).toBe(200);
  const late = await bookingOf(trip.id);
  expect(late.status).toBe('EXPIRED');
  expect(late.payments.map((p) => [p.status, p.exceptions.map((e) => e.exceptionType)])).toEqual([['REFUND_REQUIRED', ['LATE_PAYMENT_AFTER_EXPIRY']]]);
  await customer.goto('/thanh-toan/' + late.payments[0]!.id);
  await expect(customer.getByText('Bộ phận tài chính sẽ xử lý theo quy trình hoàn tiền.', {exact: false})).toBeVisible();
  // Somebody else can take the days.
  const next = await fx.booking(f.car, f.second, {day: 20, status: 'APPROVED_AWAITING_PAYMENT'});
  expect((await bookingOf(next.id)).reservation?.releasedAt).toBeNull();
});

test('C: repeated, forged, wrong and partial callbacks leave one correct payment', async ({browser, request}) => {
  test.setTimeout(150_000);
  const f = await shop();
  const customer = await open(browser, f.first.contact);
  const trip = await fx.booking(f.car, f.first, {day: 5, status: 'APPROVED_AWAITING_PAYMENT'});
  const order = await orderOf(await startPayment(customer, trip.id));
  // Going back and paying again must not open a second payment.
  await customer.goto(`/yeu-cau-thue/${trip.id}/thanh-toan`);
  await expect(customer.getByText('Lịch sử thanh toán của booking')).toBeVisible();
  await fx.post(`bookings/${trip.id}/checkout`, f.first, {gateway: 'MOCK', idempotencyKey: crypto.randomUUID()});
  expect((await bookingOf(trip.id)).payments).toHaveLength(1);

  await callback(request, order, {}, '0'.repeat(64));
  expect((await bookingOf(trip.id)).status).toBe('APPROVED_AWAITING_PAYMENT');
  await callback(request, order, {amountVnd: '1000'});
  expect((await bookingOf(trip.id)).status).toBe('APPROVED_AWAITING_PAYMENT');

  const other = await fx.booking(f.car, f.first, {day: 12, status: 'APPROVED_AWAITING_PAYMENT'});
  const eventId = crypto.randomUUID(), sameOrder = await orderOf(await startPayment(customer, other.id));
  const answers = await Promise.all([1, 2, 3].map(() => callback(request, sameOrder, {eventId, gatewayTransactionId: 'SYN' + eventId.slice(0, 8)})));
  expect(answers.map((r) => r.status())).toEqual([200, 200, 200]);
  const paid = await bookingOf(other.id);
  expect([paid.status, paid.payments.map((p) => [p.status, p.paidAmount.toString()])]).toEqual(['CONFIRMED', [['SUCCEEDED', '7000000']]]);

  const partial = await fx.booking(f.car, f.first, {day: 16, status: 'APPROVED_AWAITING_PAYMENT'});
  await startPayment(customer, partial.id);
  await customer.getByRole('button', {name: 'Chỉ tiền thuê thành công'}).click();
  await expect(customer.getByRole('heading', {name: 'Thanh toán một phần — cần đối soát'})).toBeVisible();
  expect((await bookingOf(partial.id)).status).toBe('APPROVED_AWAITING_PAYMENT');
});

test('C: a refund and a payout without an answer wait for Finance and are paid once', async ({browser}) => {
  test.setTimeout(150_000);
  const f = await fx.c2c();
  const treasurer = await fx.user('sys-fin', ['FINANCE']);
  const finance = await open(browser, treasurer.contact, {width: 375, height: 750});
  const {code, payments} = await db.booking.findUniqueOrThrow({where: {id: f.trip.id}, include: {payments: true}});
  const settleAs = async (scope: Page | Locator, evidence?: string) => {
    await scope.getByLabel('Kết quả đối soát').selectOption('MARK_FAILED');
    await scope.getByLabel('Căn cứ đối soát').fill('Sao kê giả lập không có khoản này');
    if (evidence) await scope.getByLabel('Mã chứng từ').fill(evidence);
    await scope.getByRole('button', {name: 'Ghi kết quả đối soát'}).click();
  };
  const fits = async () => expect(await finance.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const refund = (await fx.post('finance/refunds', treasurer, {paymentId: payments[0]!.id, refundType: 'DEPOSIT_REFUND', amount: '5000000', reason: 'Trả xe không phát sinh'})).body;
  expect((await fx.post(`finance/refunds/${refund.id}/review`, treasurer, {action: 'APPROVE', note: 'Duyệt hoàn cọc'})).status).toBe(201);
  expect((await fx.post(`finance/refunds/${refund.id}/execute`, treasurer, {scenario: 'TIMEOUT'})).body.status).toBe('REQUIRES_RECONCILIATION');
  await finance.goto('/finance/hoan-tien');
  const row = finance.getByRole('listitem').filter({hasText: code});
  await expect(row.getByText('Cần đối soát')).toBeVisible();
  await fits();
  await settleAs(row);
  await expect(row.getByText('Thất bại')).toBeVisible();

  // The trip ends, and Finance prepares and sends the payout.
  const reading = {odometerKm: 200, fuelOrBatteryPct: 80, location: 'HCM'};
  const back = (await fx.put(`bookings/${f.trip.id}/return`, f.host, reading)).body;
  await fx.post(`returns/${back.id}/provider-confirm`, f.host, {});
  await fx.post(`returns/${back.id}/customer-confirm`, f.customer, {});
  const retireFee = await feePolicy();
  try {
    expect((await fx.post(`bookings/${f.trip.id}/complete`, f.host, {})).status).toBe(201);
  } finally {
    await retireFee();
  }
  const early = (await fx.post('finance/provider-payouts/prepare', treasurer, {bookingId: f.trip.id})).body;
  expect(early.status).toBe('PENDING_RECONCILIATION'); // no bank account yet
  const bank = (await fx.post('provider/bank-accounts', f.host, {providerId: f.car.providerId, bankName: 'Ngân hàng mẫu', bankCode: 'SYN', accountNumber: '000000654321', accountHolder: 'SYNTHETIC HOST', isPrimary: true})).body;
  expect((await fx.post(`finance/bank-accounts/${bank.id}/verify`, treasurer, {decision: 'VERIFY', note: 'Tài khoản giả lập'})).status).toBe(201);
  await finance.goto('/finance/provider-payouts');
  await finance.getByRole('listitem').filter({hasText: early.payoutCode}).getByRole('button', {name: 'Kiểm tra lại điều kiện'}).click();
  await expect(finance.getByText(`${early.payoutCode}: Sẵn sàng giải ngân`)).toBeVisible();
  await fits();
  expect((await fx.post(`finance/provider-payouts/${early.id}/execute`, treasurer, {scenario: 'TIMEOUT'})).body.status).toBe('UNKNOWN');
  await finance.goto('/finance/provider-payouts/' + early.id);
  await expect(finance.getByText('Chưa xác định kết quả', {exact: true})).toBeVisible();
  await expect(finance.getByRole('button', {name: /Retry|Thực hiện giải ngân/})).toHaveCount(0);
  await fits();
  await settleAs(finance, 'SYN-SAOKE');
  await finance.getByRole('button', {name: 'Retry giải ngân'}).click();
  await expect(finance.getByText('Đã giải ngân', {exact: true})).toBeVisible();
  expect(await db.providerPayoutAttempt.count({where: {payoutId: early.id, status: 'SUCCEEDED'}})).toBe(1);
  expect((await ledger(f.trip.id)).PROVIDER_PAYABLE).toBe(0n);
});
