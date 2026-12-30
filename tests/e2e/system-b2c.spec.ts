import {test, expect} from '@playwright/test';
import {approve, createCar, db, expectSettled, feePolicy, fx, newEmail, open, pay, publishCar, register, requestCar, ride, sendPapers, settle, staffApprovesCar, staffApprovesProvider, submitCar} from './system-flow';

test.afterAll(() => db.$disconnect());

test('B: a business rents out a branch car while staff of another branch stay outside', async ({browser, request}) => {
  test.setTimeout(300_000);
  const brand = 'B2C ' + fx.hex(4), company = 'Công ty ' + brand;
  const [reviewer, treasurer, renter, clerk, stranger] = [await fx.user('sys-staff', ['STAFF']), await fx.user('sys-fin', ['FINANCE']), await fx.user('sys-cust'), await fx.user('sys-clerk'), await fx.user('sys-other')];
  await fx.eligible(renter, reviewer);
  const {page: owner} = await register(browser, request, newEmail('sys-owner'));
  const staff = await open(browser, reviewer.contact);

  await owner.goto('/doanh-nghiep');
  await owner.getByLabel('Tên doanh nghiệp').fill(company);
  await owner.getByLabel('Mã số doanh nghiệp / MST').fill('03' + Math.floor(1e7 + Math.random() * 8.9e7));
  await owner.getByLabel('Địa chỉ đăng ký').fill('99 Đường Mẫu, Quận 1, TP.HCM');
  await owner.getByLabel('Người đại diện').fill('Đại Diện Mẫu');
  await owner.getByRole('button', {name: 'Gửi đăng ký doanh nghiệp'}).click();
  await expect(owner).toHaveURL(/\/doanh-nghiep\/[0-9a-f-]{36}$/);
  const businessId = owner.url().split('/').pop()!;
  await sendPapers(owner, ['BUSINESS_REGISTRATION_REF', 'LEGAL_REPRESENTATIVE_REF', 'BUSINESS_RIGHT_TO_OPERATE_REF', 'VEHICLE_EXPLOITATION_RIGHT_REF']);
  await expect(owner.getByText('Đã gửi hồ sơ doanh nghiệp')).toBeVisible();
  await staffApprovesProvider(staff, company, true);

  await owner.goto('/doanh-nghiep/' + businessId);
  await owner.getByRole('tab', {name: /Chi nhánh/}).click();
  for (const n of ['Một', 'Hai']) {
    await owner.getByPlaceholder('Mã chi nhánh (VD: CN-Q1)').fill('CN-' + fx.hex(3));
    await owner.getByPlaceholder('Tên chi nhánh').fill('Chi nhánh ' + n);
    await owner.getByPlaceholder('Địa chỉ chi nhánh').fill('1 Đường Mẫu, TP.HCM');
    await owner.getByRole('button', {name: 'Tạo chi nhánh'}).click();
    await expect(owner.getByText('Chi nhánh ' + n)).toBeVisible();
  }
  const branches = await db.businessBranch.findMany({where: {businessId}});
  const branch = (n: string) => branches.find((b) => b.name === 'Chi nhánh ' + n)!.id;

  // One booking clerk per branch, invited and accepted in the browser.
  const people = [[clerk, 'Một'], [stranger, 'Hai']] as const;
  const desks = [];
  for (const [person, n] of people) {
    await owner.goto('/doanh-nghiep/' + businessId);
    await owner.getByRole('tab', {name: /Nhân viên/}).click();
    await owner.getByPlaceholder('Email hoặc SĐT nhân viên').fill(person.contact);
    await owner.locator('select[name="branchId"]').selectOption(branch(n));
    await owner.locator('select[name="position"]').selectOption('BOOKING_STAFF');
    await owner.getByRole('button', {name: 'Gửi lời mời'}).click();
    const token = (await owner.locator('code').first().textContent())!.trim();
    const desk = await open(browser, person.contact);
    await desk.goto('/doanh-nghiep');
    await desk.getByPlaceholder('Nhập mã xác nhận lời mời').first().fill(token);
    await desk.getByRole('button', {name: 'Chấp nhận'}).click();
    await expect(desk.getByText('Bạn đã chấp nhận lời mời')).toBeVisible();
    desks.push(desk);
  }
  const [insider, outsider] = desks;

  const {providerId} = await db.business.findUniqueOrThrow({where: {id: businessId}});
  await owner.goto('/xe/nha-cung-cap/' + providerId);
  const carPath = await createCar(owner, brand, 'Chi nhánh Hai');
  const carId = carPath.split('/').pop()!;
  await submitCar(owner, carPath);
  await staffApprovesCar(staff, carId);
  await owner.goto(carPath);
  await owner.getByLabel('Chi nhánh đích').selectOption({label: 'Chi nhánh Một'});
  await owner.getByLabel('Lý do chuyển').fill('Điều chuyển đội xe');
  owner.once('dialog', (d) => d.accept());
  await owner.getByRole('button', {name: 'Yêu cầu chuyển chi nhánh'}).click();
  await expect.poll(async () => (await db.vehicle.findUniqueOrThrow({where: {id: carId}})).branchId).toBe(branch('Một'));
  await publishCar(owner, staff, carPath);

  const customer = await open(browser, renter.contact);
  const id = await requestCar(customer, brand, 'B2C');
  await outsider.goto('/nha-cung-cap/yeu-cau-thue/' + id);
  await expect(outsider.getByRole('button', {name: 'Duyệt yêu cầu'})).toHaveCount(0);
  for (const action of ['approve', 'reject']) {
    expect([403, 404]).toContain((await fx.post(`provider/bookings/${id}/${action}`, stranger, action === 'reject' ? {reason: 'Không thuộc chi nhánh'} : {})).status);
  }
  expect((await db.booking.findUniqueOrThrow({where: {id}})).status).toBe('REQUESTED');
  await approve(insider!, id); // the clerk of the car's own branch may
  await pay(customer, id);
  expect([403, 404]).toContain((await fx.get(`bookings/${id}/lifecycle`, stranger)).status);
  // A car with a running booking stays at its branch.
  const {version} = await db.vehicle.findUniqueOrThrow({where: {id: carId}});
  expect([403, 404]).toContain((await fx.post(`vehicles/${carId}/transfer`, clerk, {version, toBranchId: branch('Hai'), reason: 'Không có quyền'})).status);

  const retireFee = await feePolicy();
  try {
    await ride(owner, customer, id);
  } finally {
    await retireFee();
  }
  await settle(await open(browser, treasurer.contact), owner, id);
  await expectSettled(id);
});
