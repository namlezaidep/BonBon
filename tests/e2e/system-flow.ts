// Steps shared by the system scenarios. Synthetic data on bonbon_test only; every step acts on records its own test created.
import {expect, type APIRequestContext, type Browser, type Page} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {randomBytes, randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {authSlot} from './auth-budget';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
if (new URL(process.env.DATABASE_URL!).pathname !== '/bonbon_test') throw Error('Run this suite against bonbon_test');
const load = createRequire(path.resolve('tests/e2e/system-flow.ts'));
export type User = {accountId: string; contact: string; token: string};
export const api = 'http://127.0.0.1:4100/api/v1/';
export const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
export const fx = load(path.resolve('apps/api/test/incident-fixture.cjs'))({getHttpServer: () => 'http://127.0.0.1:4100'}, db, () => authSlot('login'));
export const SYNTHETIC_MODEL: string = load(path.resolve('apps/api/test/synthetic-deposit.cjs')).SYNTHETIC_MODEL;
const {signMockWebhook} = load(path.resolve('apps/api/dist/payments/gateways/mock/mock-crypto.js'));

export async function open(browser: Browser, contact: string, viewport?: {width: number; height: number}) {
  const page = await (await browser.newContext({viewport: viewport ?? {width: 1280, height: 800}})).newPage();
  await signIn(page, contact);
  return page;
}
async function signIn(page: Page, contact: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(fx.password);
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Tài khoản của bạn'})).toBeVisible();
}
/** Registers, verifies the contact and signs in, all in the browser. */
export async function register(browser: Browser, request: APIRequestContext, contact: string) {
  const page = await (await browser.newContext({viewport: {width: 1280, height: 800}})).newPage();
  await page.goto('/dang-ky');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(fx.password);
  await authSlot('register');
  await page.getByRole('button', {name: 'Tạo tài khoản'}).click();
  await expect(page.getByRole('heading', {name: 'Xác minh liên hệ'})).toBeVisible();
  const inbox = await request.post(api + 'auth/mock-inbox', {headers: {'X-BonBon-Mock-Key': process.env.BONBON_MOCK_INBOX_KEY!}, data: {contact, purpose: 'VERIFY'}});
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mã xác minh').fill((await inbox.json()).code);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(fx.password);
  await page.getByRole('button', {name: 'Xác minh liên hệ'}).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await signIn(page, contact);
  const {accountId} = await db.verifiedContact.findFirstOrThrow({where: {normalized: contact.replace(/^0/, '+84')}});
  return {page, accountId};
}
export const newEmail = (prefix: string) => `${prefix}-${randomUUID()}@example.invalid`;
/** Mock delivery only: no message is ever sent to it. */
export const newPhone = () => '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

/** Attaches the listed papers to a new verification file and sends it to BonBon. */
export async function sendPapers(page: Page, kinds: string[]) {
  await page.getByRole('button', {name: 'Tạo hồ sơ xác minh'}).click();
  await expect(page.getByText('Phiên bản #1')).toBeVisible();
  for (const kind of kinds) {
    await page.locator('select[name="kind"]').selectOption(kind);
    await page.locator('input[name="displayLabel"]').fill('Mẫu ' + kind);
    await page.getByRole('button', {name: 'Thêm tài liệu'}).click();
    await expect(page.getByText('Mẫu ' + kind)).toBeVisible();
  }
  await page.getByRole('button', {name: 'Gửi hồ sơ chờ duyệt'}).click();
}
export async function staffApprovesProvider(staff: Page, name: string, business = false) {
  await staff.goto('/staff/xet-duyet');
  if (business) await staff.getByRole('button', {name: 'Doanh nghiệp B2C'}).click();
  await staff.getByRole('button', {name: new RegExp(name)}).first().click();
  await staff.getByRole('button', {name: 'Duyệt hồ sơ'}).click();
  await expect(staff.getByText('Đã ghi nhận kết quả xét duyệt')).toBeVisible();
}

/** Creates a car on the fleet page that is already open. Returns the car's page path. */
export async function createCar(owner: Page, brand: string, branch?: string) {
  await owner.getByRole('button', {name: 'Đăng xe mới'}).click();
  for (const [label, value] of Object.entries({
    'VIN hoặc số khung': 'SYN' + randomBytes(7).toString('hex'), 'Giá thuê mỗi ngày (VND)': '1000000', 'Hãng xe': brand, 'Dòng xe': SYNTHETIC_MODEL,
    'Năm sản xuất': '2024', 'Biển số': '51S' + randomBytes(4).toString('hex'), 'Màu xe': 'Xanh', 'Số chỗ': '5', 'Loại xe': 'Sedan',
    'Nhiên liệu': 'Điện', 'Hộp số': 'Tự động', 'Điểm nhận xe': 'Điểm nhận xe giả lập',
  })) await owner.getByLabel(label, {exact: true}).fill(value);
  if (branch) await owner.getByLabel('Chi nhánh vận hành').selectOption({label: branch});
  await owner.getByRole('button', {name: 'Tạo bản nháp'}).click();
  await expect(owner).toHaveURL(/\/xe\/ho-so\/[0-9a-f-]{36}$/, {timeout: 30_000});
  return new URL(owner.url()).pathname;
}
export async function submitCar(owner: Page, path: string) {
  await owner.goto(path);
  for (const [kind, label] of [['PHOTO', 'Ảnh trước'], ['PHOTO', 'Ảnh sau'], ['DOCUMENT', 'Giấy đăng ký xe']] as const) {
    await owner.getByLabel('Loại tệp').selectOption(kind);
    await owner.getByLabel('Nhãn tệp').fill(label);
    if (kind === 'DOCUMENT') await owner.getByLabel('Tên chủ sở hữu').fill('Chủ xe giả lập');
    await owner.getByLabel('Tệp ảnh hoặc bản quét').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: await fx.png('#' + randomBytes(3).toString('hex'))});
    await owner.getByRole('button', {name: 'Tải tệp lên'}).click();
    await expect(owner.getByText(label, {exact: true}).or(owner.getByRole('img', {name: label})).first()).toBeVisible();
  }
  await owner.getByRole('button', {name: 'Gửi xe chờ duyệt'}).click();
  await expect(owner.getByText('Đã gửi xe chờ duyệt.')).toBeVisible();
}
export async function staffApprovesCar(staff: Page, id: string) {
  await staff.goto('/staff/xe/' + id);
  for (const [action, reason] of [['START', 'Bắt đầu kiểm tra'], ['APPROVE', 'Đã đối chiếu hồ sơ']] as const) {
    await staff.getByLabel('Quyết định').selectOption(action);
    await staff.getByLabel('Lý do hoặc ghi chú').fill(reason);
    if (action === 'APPROVE') staff.once('dialog', (d) => d.accept());
    await staff.getByRole('button', {name: 'Ghi nhận xét duyệt'}).click();
    await expect.poll(async () => (await db.vehicle.findUniqueOrThrow({where: {id}})).reviewStatus).toBe(action === 'START' ? 'UNDER_REVIEW' : 'APPROVED');
    await staff.reload();
  }
}
export async function publishCar(owner: Page, staff: Page, path: string) {
  const id = path.split('/').pop()!;
  await owner.goto(path);
  await owner.getByRole('link', {name: 'Quản lý chính sách thuê'}).click();
  await owner.getByRole('button', {name: 'Dùng hướng dẫn vận hành'}).click();
  await owner.getByRole('button', {name: 'Lưu bản nháp'}).click();
  await owner.getByRole('button', {name: 'Gửi duyệt'}).click();
  await expect(owner.getByText('Đã gửi chính sách chờ duyệt.', {exact: true})).toBeVisible();
  await staff.goto('/staff/chinh-sach-thue');
  const card = staff.locator('section').filter({has: staff.locator(`a[href="/staff/xe/${id}"]`)});
  await card.getByLabel('Quyết định').selectOption('APPROVE');
  await card.getByLabel('Lý do').fill('Đã kiểm tra hướng dẫn');
  staff.once('dialog', (d) => d.accept());
  await card.getByRole('button', {name: 'Ghi nhận quyết định'}).click();
  await expect(staff.getByText('Đã ghi nhận kết quả xét duyệt.', {exact: true})).toBeVisible();
  await owner.goto(path);
  await owner.getByRole('button', {name: 'Công khai xe'}).click();
  await expect(owner.getByRole('link', {name: 'Xem trang công khai'})).toBeVisible();
}

/** Search, open the car and send the request. Two rental days. */
export async function requestCar(customer: Page, brand: string, provider: 'C2C' | 'B2C') {
  await customer.goto('/tim-xe');
  await customer.getByLabel('Từ khóa').fill(brand);
  await customer.getByLabel('Nhà cung cấp').selectOption(provider);
  await customer.getByLabel('Ngày nhận xe').fill('2030-07-10');
  await customer.getByLabel('Ngày trả xe').fill('2030-07-12');
  await customer.getByRole('button', {name: 'Áp dụng bộ lọc'}).click();
  await expect(customer.getByRole('heading', {name: '1 xe phù hợp'})).toBeVisible();
  await customer.getByRole('link', {name: `${brand} ${SYNTHETIC_MODEL}`, exact: true}).click();
  customer.once('dialog', (d) => d.accept());
  await customer.getByRole('button', {name: 'Tiếp tục đặt xe'}).click();
  await expect(customer).toHaveURL(/\/yeu-cau-thue\/[0-9a-f-]{36}$/, {timeout: 30_000});
  await expect(customer.getByText('Tiền đặt cọc (BonBon giữ hộ): 5.000.000 ₫')).toBeVisible();
  return customer.url().split('/').pop()!;
}
export async function approve(provider: Page, id: string) {
  await provider.goto('/nha-cung-cap/yeu-cau-thue/' + id);
  provider.once('dialog', (d) => d.accept());
  await provider.getByRole('button', {name: 'Duyệt yêu cầu'}).click();
  await expect(provider.getByText('Chờ thanh toán', {exact: true})).toBeVisible();
}
export async function startPayment(customer: Page, id: string) {
  await customer.goto(`/yeu-cau-thue/${id}/thanh-toan`);
  await customer.getByRole('button', {name: 'Thanh toán tiền thuê & đặt cọc'}).click();
  await expect(customer).toHaveURL(/\/thanh-toan\/mock\/[0-9a-f-]{36}$/);
  return customer.url().split('/').pop()!;
}
export async function pay(customer: Page, id: string) {
  await startPayment(customer, id);
  await customer.getByRole('button', {name: 'Mô phỏng thanh toán thành công đủ 2 khoản'}).click();
  await expect(customer.getByRole('heading', {name: 'Thanh toán thành công'})).toBeVisible();
  await expect(customer.getByText('Đã xác nhận', {exact: true})).toBeVisible();
}

/** Contract, handover, return and completion. */
export async function ride(provider: Page, customer: Page, id: string) {
  const [ours, theirs] = [`/nha-cung-cap/van-hanh/${id}`, `/yeu-cau-thue/${id}/hop-dong-va-ban-giao`];
  await provider.goto(ours);
  await provider.getByRole('button', {name: 'Phát hành hợp đồng thuê xe'}).click();
  await expect(provider.getByText('Chờ khách chấp thuận')).toBeVisible();
  await customer.goto(theirs);
  await customer.getByRole('button', {name: 'Chấp thuận hợp đồng'}).click();
  await expect(customer.getByText('Đang hiệu lực')).toBeVisible();
  await provider.reload();
  await provider.getByRole('button', {name: 'Lưu checklist bàn giao'}).click();
  await attachPhoto(provider, 'Toàn cảnh lúc giao');
  await provider.getByRole('button', {name: 'Xác nhận bàn giao (Provider)'}).click();
  await expect(provider.getByText('Provider đã xác nhận — chờ khách')).toBeVisible();
  await customer.reload();
  await customer.getByRole('button', {name: 'Xác nhận đã nhận xe'}).click();
  await expect(customer.getByText('Đang thuê xe')).toBeVisible();
  await giveBack(provider, customer, id);
  await provider.reload();
  await provider.getByRole('button', {name: 'Xác nhận hoàn thành chuyến thuê'}).click();
  await expect(provider.getByText(/CMP-/)).toBeVisible();
}
export async function attachPhoto(page: Page, label: string) {
  await page.getByLabel('Tên ảnh').fill(label);
  await page.getByLabel('Tệp ảnh').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: await fx.png()});
  await page.getByRole('button', {name: 'Tải ảnh tình trạng xe'}).click();
  await expect(page.getByText('Đã lưu ảnh tình trạng xe.')).toBeVisible();
}
export async function giveBack(provider: Page, customer: Page, id: string) {
  await provider.goto(`/nha-cung-cap/van-hanh/${id}`);
  await provider.getByRole('button', {name: 'Lưu checklist trả xe'}).click();
  await attachPhoto(provider, 'Toàn cảnh lúc trả');
  await provider.getByRole('button', {name: 'Xác nhận nhận lại xe (Provider)'}).click();
  await expect(provider.getByText('Provider đã xác nhận — chờ khách')).toBeVisible();
  await customer.goto(`/yeu-cau-thue/${id}/hop-dong-va-ban-giao`);
  await customer.getByRole('button', {name: 'Xác nhận đã trả xe'}).click();
  await expect(customer.getByText('Đã trả xe — chờ kiểm tra')).toBeVisible();
}

/** A synthetic 10% rate (AP01 is open). The caller retires it, so no other test inherits a fee. */
export async function feePolicy() {
  const admin: User = await fx.user('sys-adm', ['ADMIN']);
  const created = await fx.post('admin/platform-fee-policies', admin, {code: 'SYS_' + fx.hex(4), feeRateBps: 1000, description: 'Synthetic system test rate'});
  expect(created.status).toBe(201);
  expect((await fx.post(`admin/platform-fee-policies/${created.body.id}/activate`, admin, {})).status).toBe(201);
  return () => db.platformFeePolicyVersion.update({where: {id: created.body.id}, data: {status: 'RETIRED', retiredAt: new Date()}});
}
/** Deposit back to the customer, bank account checked, payout prepared and paid, all on the Finance pages. */
export async function settle(finance: Page, provider: Page, id: string) {
  const b = await db.booking.findUniqueOrThrow({where: {id}, include: {payments: true}});
  await finance.goto('/finance/hoan-tien');
  await finance.getByLabel('Khoản thanh toán').selectOption(b.payments[0].id);
  await finance.getByLabel('Số tiền hoàn (VND)').fill('5000000');
  await finance.getByLabel('Lý do hoàn tiền').fill('Trả xe không phát sinh');
  await finance.getByRole('button', {name: 'Tạo yêu cầu'}).click();
  const refund = finance.getByRole('listitem').filter({hasText: b.code});
  await refund.getByRole('button', {name: 'Duyệt'}).click();
  await refund.getByRole('button', {name: 'Thực hiện hoàn tiền (Mock)'}).click();
  await expect(refund.getByText('Hoàn tiền thành công')).toBeVisible();

  const holder = 'SYNTHETIC ' + fx.hex(4);
  await provider.goto('/nha-cung-cap/tai-khoan-ngan-hang');
  await provider.getByLabel('Provider ID').fill(b.providerId);
  await provider.getByLabel('Ngân hàng', {exact: true}).fill('Ngân hàng mẫu');
  await provider.getByLabel('Mã ngân hàng').fill('SYN');
  await provider.getByLabel('Số tài khoản').fill('000000' + Math.floor(1e5 + Math.random() * 8e5));
  await provider.getByLabel('Chủ tài khoản').fill(holder);
  await provider.getByRole('button', {name: 'Lưu tài khoản'}).click();
  await expect(provider.getByText('Chờ xác minh')).toBeVisible();

  await finance.goto('/finance/provider-payouts');
  const bank = finance.getByRole('listitem').filter({hasText: holder});
  await bank.getByRole('button', {name: 'Xác minh'}).click();
  await expect(bank.getByText('Đã xác minh')).toBeVisible();
  await finance.getByRole('listitem').filter({hasText: b.code}).getByRole('button', {name: 'Chuẩn bị giải ngân'}).click();
  await expect(finance.getByText(/^PO-\w+: Sẵn sàng giải ngân$/)).toBeVisible();
  const payout = await db.providerPayout.findFirstOrThrow({where: {bookingId: id}});
  await finance.goto('/finance/provider-payouts/' + payout.id);
  await finance.getByRole('button', {name: 'Thực hiện giải ngân (Mock)'}).click();
  await expect(finance.getByText('Đã giải ngân', {exact: true})).toBeVisible();
}
/** Money of one finished two-day trip: 2,000,000 rent, 5,000,000 deposit, 10% fee. */
export async function expectSettled(id: string) {
  const b = await db.booking.findUniqueOrThrow({where: {id}, include: {payments: true, payouts: true, refunds: true, price: true}});
  expect(b.status).toBe('COMPLETED');
  expect(b.payments.map((p) => [p.status, p.paidAmount.toString()])).toEqual([['SUCCEEDED', '7000000']]);
  expect(b.refunds.map((r) => [r.refundType, r.status, r.amount.toString()])).toEqual([['DEPOSIT_REFUND', 'SUCCEEDED', '5000000']]);
  expect(b.payouts.map((p) => [p.status, p.platformFeeAmount.toString(), p.netAmount.toString()])).toEqual([['SUCCEEDED', '200000', '1800000']]);
  const net = await ledger(id);
  expect(net.PLATFORM_FEE_REVENUE).toBe(-200000n);
  expect(net.PROVIDER_PAYABLE).toBe(0n);
}
/** Debits minus credits per account. The booking as a whole must balance. */
export async function ledger(bookingId: string) {
  const net: Record<string, bigint> = {};
  for (const e of await db.financeLedgerEntry.findMany({where: {transaction: {bookingId}}})) {
    net[e.accountCode] = (net[e.accountCode] ?? 0n) + (e.direction === 'DEBIT' ? 1n : -1n) * BigInt(e.amount.toString());
  }
  expect(Object.values(net).reduce((a, b) => a + b, 0n)).toBe(0n);
  return net;
}

/** A gateway callback signed like the mock gateway does. */
export function callback(request: APIRequestContext, gatewayOrderId: string, change: Record<string, unknown> = {}, signature?: string) {
  const body = JSON.stringify({eventId: randomUUID(), gatewayOrderId, gatewayTransactionId: 'SYN' + fx.hex(5), amountVnd: '7000000', currency: 'VND',
    merchantCode: 'BONBON_MOCK', outcome: 'SUCCEEDED', responseCode: '00', ...change});
  return request.post(api + 'payments/mock/ipn', {headers: {'Content-Type': 'application/json',
    'X-BonBon-Mock-Signature': signature ?? signMockWebhook(body, process.env.MOCK_PAYMENT_WEBHOOK_SECRET!)}, data: body});
}
export const orderOf = async (attemptId: string) => (await db.paymentAttempt.findUniqueOrThrow({where: {id: attemptId}})).gatewayOrderId;
