import {test, expect, type Browser, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
if (new URL(process.env.DATABASE_URL!).pathname !== '/bonbon_test') throw Error('Run this suite against bonbon_test');
const load = createRequire(path.resolve('tests/e2e/incident.spec.ts'));
type User = {accountId: string; contact: string; token: string};

const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
// Same fixtures as the PostgreSQL suite, sent to the running API.
const fx = load(path.resolve('apps/api/test/incident-fixture.cjs'))({getHttpServer: () => 'http://127.0.0.1:4100'}, db, () => authSlot('login'));
test.afterAll(() => db.$disconnect());

async function open(browser: Browser, user: User) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(user.contact);
  await page.getByLabel('Mật khẩu').fill(fx.password);
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page).toHaveURL(/\/tai-khoan/);
  return page;
}
/** Opens one collapsed action, fills it by label and submits. */
async function act(page: Page, title: string, values: Record<string, string>, submit: string, more?: (form: ReturnType<Page['getByRole']>) => Promise<void>) {
  await page.locator('summary', {hasText: title}).click();
  const form = page.getByRole('form', {name: title, exact: true});
  for (const [label, value] of Object.entries(values)) {
    const field = form.getByLabel(label);
    if (await field.evaluate((el) => el.tagName) === 'SELECT') await field.selectOption({label: value});
    else await field.fill(value);
  }
  await more?.(form);
  await form.getByRole('button', {name: submit}).click();
}
const heading = (page: Page, text: string) => expect(page.getByRole('heading', {name: text, exact: true})).toBeVisible();

test('customer reports, provider follows, staff handles insurance, deposit stays untouched', async ({browser}) => {
  test.setTimeout(180_000);
  const f = await fx.c2c();
  const [customer, host, staff] = await Promise.all([open(browser, f.customer), open(browser, f.host), open(browser, f.staff)]);

  // 1. Customer reports from the trip, safety guidance first.
  await customer.goto('/yeu-cau-thue/' + f.trip.id);
  await customer.getByRole('link', {name: 'Báo sự cố'}).click();
  await expect(customer.getByText('Ưu tiên an toàn của mọi người trước.')).toBeVisible();
  await expect(customer.getByText('BonBon không phải dịch vụ cứu hộ.')).toBeVisible();
  await customer.getByLabel('Loại sự cố').selectOption('VEHICLE_COLLISION');
  await customer.getByLabel('Mức độ ban đầu').selectOption('MEDIUM');
  await customer.getByRole('button', {name: 'Gửi báo cáo sự cố'}).click();
  await expect(customer).toHaveURL(/\/su-co\/[0-9a-f-]{36}$/);
  const id = customer.url().split('/').at(-1)!;
  await heading(customer, 'Đã báo');

  // 2. Provider sees it.
  await host.goto('/nha-cung-cap/su-co');
  await host.getByRole('link', {name: /^INC-/}).click();
  await heading(host, 'Va chạm xe');
  await expect(host.getByText('Xử lý hồ sơ')).toHaveCount(0);

  // 3. Staff acknowledges and triages.
  await staff.goto('/su-co/' + id);
  await act(staff, 'Chuyển trạng thái', {'Trạng thái mới': 'Đã tiếp nhận', 'Lý do': 'Tiếp nhận hồ sơ sự cố'}, 'Cập nhật trạng thái');
  await heading(staff, 'Đã tiếp nhận');
  await act(staff, 'Phân loại sự cố', {'Mức độ': 'Trung bình', 'Lý do': 'Đã trao đổi với khách'}, 'Lưu phân loại');
  await heading(staff, 'Đã phân loại');
  await act(staff, 'Yêu cầu bằng chứng', {'Bên cần bổ sung': 'Khách hàng', 'Nội dung cần bổ sung': 'Cần ảnh phần đầu xe'}, 'Gửi yêu cầu');
  await heading(staff, 'Chờ khách hàng');

  // 4. Customer answers with a photo; a disguised file is refused.
  await customer.reload();
  await expect(customer.getByText('Cần ảnh phần đầu xe')).toBeVisible();
  await act(customer, 'Thêm ảnh hoặc PDF', {'Loại bằng chứng': 'Ảnh hư hỏng', 'Tên bằng chứng': 'Đầu xe'}, 'Tải lên',
    (form) => form.getByLabel('Tệp').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not an image')}));
  await expect(customer.getByText('Thông tin hoặc tệp chưa hợp lệ.')).toBeVisible();
  const form = customer.getByRole('form', {name: 'Thêm ảnh hoặc PDF'});
  await form.getByLabel('Tệp').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: await fx.png('crimson')});
  await form.getByRole('button', {name: 'Tải lên'}).click();
  await expect(customer.getByText('Đã lưu bằng chứng.')).toBeVisible();
  const download = customer.waitForEvent('download');
  await customer.getByRole('link', {name: 'Tải tệp'}).click();
  expect((await download).suggestedFilename()).toMatch(/^evidence-.*\.png$/);

  // 5. Provider files a policy, staff verifies the document.
  await host.goto(`/xe/ho-so/${f.car.id}/an-toan`);
  const number = 'E2E-' + fx.hex(4);
  await act(host, 'Thêm hợp đồng bảo hiểm', {'Đơn vị bảo hiểm': 'Bảo hiểm Giả lập', 'Số hợp đồng bảo hiểm': number, 'Loại bảo hiểm': 'Vật chất xe tự nguyện',
    'Bên được bảo hiểm': 'Chủ xe giả lập', 'Ngày hiệu lực': '2026-01-01', 'Ngày hết hạn': '2036-01-01'}, 'Lưu hợp đồng bảo hiểm');
  await expect(host.getByText('Đã lưu hợp đồng bảo hiểm.')).toBeVisible();
  await act(host, 'Thêm tài liệu', {'Tên tài liệu': 'Giấy chứng nhận'}, 'Tải tài liệu lên',
    (el) => el.getByLabel('Tệp').setInputFiles({name: 'policy.pdf', mimeType: 'application/pdf', buffer: fx.pdf()}));
  await expect(host.getByText('Đã lưu tài liệu bảo hiểm.')).toBeVisible();
  await staff.goto('/staff/bao-hiem');
  const card = staff.getByRole('article', {name: 'Tài liệu ' + number});
  await card.locator('summary', {hasText: 'Kiểm tra tài liệu'}).click();
  await card.getByLabel('Kết quả').selectOption('VERIFIED');
  await card.getByLabel('Ghi chú').fill('Đối chiếu bản PDF');
  await card.getByRole('button', {name: 'Lưu kết quả kiểm tra'}).click();
  await expect(staff.getByText('Đã lưu kết quả kiểm tra.')).toBeVisible();
  expect((await db.vehicleInsurancePolicy.findFirst({where: {policyNumber: number}}))?.status).toBe('VERIFIED');

  // 6. Staff opens a claim.
  await staff.goto('/su-co/' + id);
  await staff.getByRole('button', {name: 'Mở hồ sơ bảo hiểm mới'}).click();
  await staff.locator('summary', {hasText: 'Hồ sơ bảo hiểm mới'}).click();
  await staff.getByLabel('Tài liệu bảo hiểm đã xác minh').selectOption({index: 1});
  await staff.getByRole('form', {name: 'Hồ sơ bảo hiểm mới'}).getByLabel('Số tiền yêu cầu').fill('3000000');
  await staff.getByRole('button', {name: 'Tạo hồ sơ'}).click();
  await expect(staff.getByRole('heading', {name: /^CLM-.* Bản nháp$/})).toBeVisible();
  await act(staff, 'Cập nhật hồ sơ bảo hiểm', {'Trạng thái bảo hiểm': 'Sẵn sàng gửi', 'Nội dung cập nhật': 'Đã đủ tài liệu ban đầu'}, 'Lưu cập nhật');
  await expect(staff.getByRole('heading', {name: /^CLM-.* Sẵn sàng gửi$/})).toBeVisible();

  // 7. Provider follows the claim but cannot change it.
  await host.goto('/su-co/' + id);
  await expect(host.getByText(/CLM-.*Sẵn sàng gửi/)).toBeVisible();
  await expect(host.getByText('Cập nhật hồ sơ bảo hiểm')).toHaveCount(0);

  // 12. A documented cost, then a draft deduction: nothing is taken from the deposit.
  await act(host, 'Thêm ảnh hoặc PDF', {'Loại bằng chứng': 'Báo giá sửa chữa', 'Tên bằng chứng': 'Báo giá xưởng'}, 'Tải lên',
    (el) => el.getByLabel('Tệp').setInputFiles({name: 'quote.pdf', mimeType: 'application/pdf', buffer: fx.pdf()}));
  await expect(host.getByText('Đã lưu bằng chứng.')).toBeVisible();
  await act(host, 'Ghi nhận chi phí', {'Loại khoản tiền': 'Báo giá sửa chữa', 'Số tiền': '1000000', 'Chứng từ': 'Báo giá sửa chữa: Báo giá xưởng', 'Diễn giải': 'Sơn lại cản trước'}, 'Lưu khoản tiền');
  await expect(host.getByText('Đã ghi nhận khoản tiền.')).toBeVisible();
  await act(host, 'Đề xuất khấu trừ tiền cọc', {'Số tiền đề xuất': '800000', 'Lý do đề xuất': 'Theo báo giá sửa chữa'}, 'Tạo bản nháp', (el) => el.getByLabel('Đầu xe').check());
  await expect(host.getByText('Đã tạo bản nháp.')).toBeVisible();
  const deductions = await db.depositDeduction.findMany({where: {incidentId: id}});
  expect(deductions.map((d) => [d.status, d.proposedAmount.toString(), d.approvedAmount])).toEqual([['DRAFT', '800000', null]]);
  expect(await db.refund.count({where: {bookingId: f.trip.id}})).toBe(0);
  expect(await db.financeLedgerTransaction.count({where: {bookingId: f.trip.id}})).toBe(0);
});

test('critical incident locks the car, outsiders are refused, Internal Control only reads', async ({browser}) => {
  test.setTimeout(120_000);
  const f = await fx.c2c();
  const [ic, renter] = await Promise.all([fx.user('e2e-ic', ['STAFF'], 'INTERNAL_CONTROL'), fx.user('e2e-renter')]);
  await fx.eligible(renter, f.staff);
  const [customer, outsider, control, staff] = await Promise.all([open(browser, f.customer), open(browser, renter), open(browser, ic), open(browser, f.staff)]);
  await outsider.goto('/xe/cong-khai/' + f.car.id);
  await expect(outsider.getByRole('heading', {name: /BonBon Safe/}).first()).toBeVisible();

  // 8. Critical report locks the car. Checked at phone width.
  await customer.setViewportSize({width: 390, height: 844});
  await customer.goto('/su-co/bao-cao?booking=' + f.trip.id);
  await customer.getByLabel('Loại sự cố').selectOption('SAFETY_ISSUE');
  await customer.getByLabel('Mức độ ban đầu').selectOption('CRITICAL');
  await customer.getByLabel('Xe còn chạy an toàn không?').selectOption('NO');
  expect(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await customer.getByRole('button', {name: 'Gửi báo cáo sự cố'}).click();
  await expect(customer.getByText('Xe đang bị khóa an toàn')).toBeVisible();
  expect(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const id = customer.url().split('/').at(-1)!;

  // 9. The car is gone from the public page and cannot be booked.
  await outsider.reload();
  await expect(outsider.getByRole('heading', {name: /BonBon Safe/})).toHaveCount(0);
  expect((await fx.requestBooking(f.car, renter, 1)).status).toBe(404);
  expect(await db.booking.count({where: {vehicleId: f.car.id, customerId: renter.accountId}})).toBe(0);

  // 10. Outsider: page and BFF both refuse.
  await outsider.goto('/su-co/' + id);
  await expect(outsider.getByText('Không tìm thấy hồ sơ trong phạm vi quyền của bạn.')).toBeVisible();
  expect(await outsider.evaluate((path) => fetch(path).then((r) => r.status), '/api/incidents/incidents/' + id)).toBe(404);
  expect(await outsider.evaluate((path) => fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'}).then((r) => r.status), `/api/incidents/incidents/${id}/status`)).toBe(403);

  // 11. Internal Control reads masked data without any action.
  await control.goto('/internal-control/su-co');
  await control.getByRole('link', {name: (await db.vehicleIncident.findUniqueOrThrow({where: {id}})).incidentCode}).click();
  await expect(control.getByText('chỉ xem, dữ liệu nhạy cảm đã được ẩn')).toBeVisible();
  await expect(control.getByRole('heading', {name: 'Chi phí và khoản bù đắp'})).toBeVisible();
  await expect(control.locator('main summary, main button[type=submit]')).toHaveCount(0);

  // Staff releases with evidence and a reason; the car is available again.
  await staff.goto('/su-co/' + id);
  await act(staff, 'Thêm ảnh hoặc PDF', {'Loại bằng chứng': 'Hóa đơn sửa chữa', 'Tên bằng chứng': 'Biên bản kiểm tra'}, 'Tải lên',
    (form) => form.getByLabel('Tệp').setInputFiles({name: 'ok.pdf', mimeType: 'application/pdf', buffer: fx.pdf()}));
  await expect(staff.getByText('Đã lưu bằng chứng.')).toBeVisible();
  await act(staff, 'Mở khóa xe', {'Bằng chứng xe đã an toàn': 'Hóa đơn sửa chữa: Biên bản kiểm tra', 'Lý do': 'Đã kiểm tra an toàn'}, 'Xác nhận mở khóa');
  await expect(staff.getByText('Đã mở khóa của sự cố này.')).toBeVisible();
  expect((await fx.requestBooking(f.car, renter, 1)).status).toBe(201);
  if (process.env.INCIDENT_SHOTS) {
    await staff.screenshot({path: process.env.INCIDENT_SHOTS + '/staff.png', fullPage: true});
    await customer.screenshot({path: process.env.INCIDENT_SHOTS + '/customer-mobile.png', fullPage: true});
  }
});
