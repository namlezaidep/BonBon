import {test, expect} from '@playwright/test';
import {approve, createCar, db, expectSettled, feePolicy, fx, newEmail, newPhone, open, pay, publishCar, register, requestCar, ride, sendPapers, settle, staffApprovesCar, staffApprovesProvider, submitCar} from './system-flow';

test.afterAll(() => db.$disconnect());

test('A: a private owner lists a car, a customer rents it, and all the money is settled', async ({browser, request}) => {
  test.setTimeout(300_000);
  const brand = 'C2C ' + fx.hex(4);
  // Staff roles are granted by the operator; nobody can register as one.
  const [reviewer, treasurer, auditor] = [await fx.user('sys-staff', ['STAFF']), await fx.user('sys-fin', ['FINANCE']), await fx.user('sys-ic', ['STAFF'], 'INTERNAL_CONTROL')];
  const host = await register(browser, request, newEmail('sys-host'));
  const customer = await register(browser, request, newPhone());
  const staff = await open(browser, reviewer.contact);

  await host.page.goto('/host');
  await host.page.getByLabel('Họ tên theo giấy tờ').fill('Chủ xe ' + brand);
  await host.page.getByLabel('Thành phố hoạt động').fill('TP. Hồ Chí Minh');
  await host.page.getByRole('button', {name: 'Đăng ký làm C2C Host'}).click();
  await expect(host.page.getByText('Đăng ký hồ sơ C2C Host thành công')).toBeVisible();
  await sendPapers(host.page, ['IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF']);
  await expect(host.page.getByRole('status').filter({hasText: 'Đã gửi hồ sơ xác minh'})).toBeVisible();
  await staffApprovesProvider(staff, 'Chủ xe ' + brand);

  const {providerId} = await db.c2CHost.findFirstOrThrow({where: {accountId: host.accountId}});
  await host.page.goto('/xe/nha-cung-cap/' + providerId);
  const carPath = await createCar(host.page, brand);
  const carId = carPath.split('/').pop()!;
  await submitCar(host.page, carPath);
  expect((await request.get('/api/vehicle/vehicles/public/' + carId)).status()).toBe(404); // not approved yet
  await staffApprovesCar(staff, carId);
  await publishCar(host.page, staff, carPath);

  // AP06/AP08/AP16: there is no screen yet to hand in CCCD and GPLX, so this one step is a synthetic review record.
  await customer.page.goto('/xe/cong-khai/' + carId + '?startDate=2030-07-10&endDate=2030-07-12');
  await expect(customer.page.getByRole('button', {name: 'Tiếp tục đặt xe'})).toBeDisabled();
  await fx.eligible({accountId: customer.accountId}, reviewer);

  const id = await requestCar(customer.page, brand, 'C2C');
  await approve(host.page, id);
  await pay(customer.page, id);
  const retireFee = await feePolicy();
  try {
    await ride(host.page, customer.page, id);
  } finally {
    await retireFee();
  }
  const finance = await open(browser, treasurer.contact);
  await settle(finance, host.page, id);
  await expectSettled(id);

  // Everyone sees the same result.
  await customer.page.goto('/tai-khoan/hoan-tien');
  await expect(customer.page.getByText('5.000.000 ₫')).toBeVisible();
  await host.page.goto('/nha-cung-cap/tai-chinh');
  await expect(host.page.getByText('Đã giải ngân').first()).toBeVisible();
  const control = await open(browser, auditor.contact);
  await control.goto('/internal-control/financial-audit');
  await expect(control.getByText('PROVIDER_PAYABLE').first()).toBeVisible();
});
