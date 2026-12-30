import {test, expect} from '@playwright/test';
import {approve, attachPhoto, db, feePolicy, fx, giveBack, ledger, open, pay, SYNTHETIC_MODEL} from './system-flow';

test.afterAll(() => db.$disconnect());

test('D: an incident leads to a deduction, a dispute that escalates, and one refund', async ({browser}) => {
  test.setTimeout(300_000);
  const f = await fx.c2c({start: false});
  const [treasurer, auditor] = [await fx.user('sys-fin', ['FINANCE']), await fx.user('sys-ic', ['STAFF'], 'INTERNAL_CONTROL')];
  const car = await fx.vehicle({providerId: f.car.providerId, ownerId: f.host.accountId, staffId: f.staff.accountId, model: SYNTHETIC_MODEL});
  await fx.eligible(f.customer, f.staff);
  const id = (await fx.requestBooking(car, f.customer, 1)).body.id as string;
  const [host, customer, staff] = [await open(browser, f.host.contact), await open(browser, f.customer.contact), await open(browser, f.staff.contact)];
  await approve(host, id);
  await pay(customer, id);
  const {handover} = await fx.prepareHandover({id, customer: f.customer}, f.host);
  expect((await fx.post(`handovers/${handover.id}/customer-confirm`, f.customer, {})).status).toBe(201);

  // The customer reports a collision with a photo. Nobody is held liable by the report.
  await customer.goto('/su-co/bao-cao?booking=' + id);
  await customer.getByLabel('Loại sự cố').selectOption('VEHICLE_COLLISION');
  await customer.getByLabel('Mức độ ban đầu').selectOption('MEDIUM');
  await customer.getByRole('button', {name: 'Gửi báo cáo sự cố'}).click();
  await expect(customer).toHaveURL(/\/su-co\/[0-9a-f-]{36}$/);
  const incidentId = customer.url().split('/').pop()!;
  await customer.locator('summary', {hasText: 'Thêm ảnh hoặc PDF'}).click();
  const form = customer.getByRole('form', {name: 'Thêm ảnh hoặc PDF', exact: true});
  await form.getByLabel('Loại bằng chứng').selectOption({label: 'Ảnh hư hỏng'});
  await form.getByLabel('Tên bằng chứng').fill('Đầu xe');
  await form.getByLabel('Tệp').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: await fx.png('crimson')});
  await form.getByRole('button', {name: 'Tải lên'}).click();
  await expect(customer.getByText('Đã lưu bằng chứng.')).toBeVisible();
  expect(await db.incidentResolution.count({where: {incidentId}})).toBe(0);
  expect(await db.refund.count({where: {bookingId: id}})).toBe(0);

  await giveBack(host, customer, id);
  await host.reload();
  await host.getByRole('link', {name: 'Đề xuất khấu trừ tiền đặt cọc'}).click();
  await expect(host.getByLabel('Booking ID')).toHaveValue(id);
  await host.getByLabel('Số tiền đề xuất (VND)').fill('6000000');
  await host.getByLabel('Lý do').fill('Sửa cản trước');
  await host.getByRole('button', {name: 'Tạo đề xuất nháp'}).click();
  await expect(host.getByRole('alert').filter({hasText: /\S/})).toBeVisible(); // more than the deposit
  await host.getByLabel('Số tiền đề xuất (VND)').fill('1000000');
  await host.getByRole('button', {name: 'Tạo đề xuất nháp'}).click();
  await expect(host.getByText('Đã tạo đề xuất nháp.', {exact: false})).toBeVisible();
  const {id: deductionId, deductionCode: code} = await db.depositDeduction.findFirstOrThrow({where: {bookingId: id}});
  const row = host.getByRole('listitem').filter({hasText: code});
  await expect(row.getByRole('button', {name: 'Gửi BonBon xét duyệt'})).toBeDisabled(); // no evidence yet
  await row.getByLabel('Tên bằng chứng').fill('Ảnh cản trước');
  await row.getByLabel('Tệp bằng chứng').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: await fx.png('orange')});
  await row.getByRole('button', {name: 'Tải bằng chứng'}).click();
  await expect(host.getByText('Đã lưu bằng chứng.')).toBeVisible();
  await row.getByRole('button', {name: 'Gửi BonBon xét duyệt'}).click();
  await expect(host.getByText('Đã gửi đề xuất cho BonBon xem xét.')).toBeVisible();

  await staff.goto('/staff/khau-tru-tien-coc');
  const review = staff.locator('section').filter({hasText: code});
  await review.getByPlaceholder('Số tiền duyệt (nếu 1 phần)').fill('800000');
  await review.getByPlaceholder('Lý do quyết định').fill('Đối chiếu ảnh hai lần bàn giao');
  await review.getByRole('button', {name: 'Xác nhận quyết định'}).click();
  await expect(review.getByText('Chấp nhận một phần', {exact: true}).first()).toBeVisible();

  await customer.goto('/tai-khoan/khau-tru-tien-coc');
  await customer.getByPlaceholder('Lý do khiếu nại (tối thiểu 10 ký tự)').fill('Vết trầy đã có từ trước khi nhận xe');
  await customer.getByRole('button', {name: 'Gửi khiếu nại'}).click();
  await expect(customer).toHaveURL(/\/tai-khoan\/tranh-chap\/[0-9a-f-]{36}$/);
  const disputeId = customer.url().split('/').pop()!;

  // The first deadline passes: the real worker escalates, and nothing is refunded because of it.
  await db.customerDispute.update({where: {id: disputeId}, data: {currentSlaDueAt: new Date(Date.now() - 1000)}});
  await expect.poll(async () => (await db.customerDispute.findUniqueOrThrow({where: {id: disputeId}})).escalationLevel, {timeout: 50_000}).toBe(2);
  expect(await db.refund.count({where: {bookingId: id}})).toBe(0);
  const control = await open(browser, auditor.contact);
  await control.goto('/internal-control/sla');
  await expect(control.getByRole('heading', {name: 'Giám sát SLA tranh chấp (Internal Control)'})).toBeVisible();
  expect((await fx.post(`staff/disputes/${disputeId}/resolve`, auditor, {resolutionAmount: '0', resolutionNote: 'Không được phép'})).status).toBe(403);

  await staff.goto('/staff/tranh-chap/' + disputeId);
  await staff.getByLabel('Số tiền khấu trừ cuối cùng (VND)').fill('500000');
  await staff.getByLabel('Ghi chú quyết định').fill('Chốt theo ảnh hai lần bàn giao');
  await staff.getByRole('button', {name: 'Chốt giải quyết tranh chấp'}).click();
  await expect(staff.getByText('Đã giải quyết', {exact: true})).toBeVisible();

  const finance = await open(browser, treasurer.contact);
  await finance.goto('/finance/hoan-tien');
  const {code: bookingCode} = await db.booking.findUniqueOrThrow({where: {id}});
  const refund = finance.getByRole('listitem').filter({hasText: bookingCode});
  await expect(refund.getByText('4.500.000 ₫')).toBeVisible();
  await refund.getByRole('button', {name: 'Duyệt'}).click();
  await expect(refund.getByRole('button', {name: 'Thực hiện hoàn tiền (Mock)'})).toBeVisible();
  const one = await db.refund.findFirstOrThrow({where: {bookingId: id}});
  const sent = await Promise.all([1, 2].map(() => fx.post(`finance/refunds/${one.id}/execute`, treasurer, {scenario: 'SUCCEED'})));
  expect(sent.filter((r) => r.status === 201 && r.body.status === 'SUCCEEDED').length).toBeGreaterThan(0);
  expect(await db.refundAttempt.count({where: {refundId: one.id}})).toBe(1);
  // The rest of the deposit stays with the decision: 500,000 cannot be refunded as well.
  expect((await fx.post('finance/refunds', treasurer, {paymentId: one.paymentId, refundType: 'DEPOSIT_REFUND', amount: '5000000', reason: 'Vượt phần cọc còn lại'})).status).toBeGreaterThanOrEqual(400);
  expect((await db.depositDeduction.findUniqueOrThrow({where: {id: deductionId}})).status).toBe('FINALIZED');

  const retireFee = await feePolicy();
  try {
    expect((await fx.post(`bookings/${id}/complete`, f.host, {})).status).toBe(201);
  } finally {
    await retireFee();
  }
  expect((await ledger(id)).PLATFORM_FEE_REVENUE).toBe(-100000n); // 10% of one rental day: from the rent only, never from the deposit
});
