import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {PrismaClient} = require('@prisma/client');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {PrismaPg} = require('@prisma/adapter-pg');

const password = 'Synthetic provider e2e 7741';

function loadDevDb() {
  const root = resolve(__dirname, '../..');
  if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));
  const url = new URL(process.env.DATABASE_URL || 'postgresql://none/invalid');
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw Error('LOCAL_DB_ONLY');
  if (url.pathname !== '/bonbon_dev' && url.pathname !== '/bonbon_test') throw Error('BONBON_DB_ONLY');
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
      options: '-c timezone=UTC',
    }),
  });
}

async function codeFor(request: APIRequestContext, contact: string, purpose: 'VERIFY' | 'RESET') {
  const result = await request.post('http://127.0.0.1:4100/api/v1/auth/mock-inbox', {
    headers: {'X-BonBon-Mock-Key': process.env.BONBON_MOCK_INBOX_KEY!},
    data: {contact, purpose},
  });
  expect(result.status()).toBe(200);
  return (await result.json()).code as string;
}

async function registerVerifiedUser(request: APIRequestContext, prefix: string) {
  const contact = `${prefix}-${randomUUID()}@example.invalid`;
  expect((await request.post('http://127.0.0.1:4100/api/v1/auth/register', {data: {contact, password}})).status()).toBe(202);
  const code = await codeFor(request, contact, 'VERIFY');
  expect((await request.post('http://127.0.0.1:4100/api/v1/auth/verify', {data: {contact, code, password}})).status()).toBe(204);
  const login = await request.post('http://127.0.0.1:4100/api/v1/auth/login', {data: {contact, password}});
  expect(login.status()).toBe(200);
  const tokens = (await login.json()) as {accessToken: string};
  const me = await request.get('http://127.0.0.1:4100/api/v1/me', {
    headers: {Authorization: 'Bearer ' + tokens.accessToken},
  });
  expect(me.status()).toBe(200);
  return {contact, accountId: (await me.json()).id as string, token: tokens.accessToken};
}

async function signInBrowser(page: Page, contact: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(password);
  await page.getByRole('button', {name: 'Đăng nhập', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Tài khoản của bạn'})).toBeVisible();
}

async function signOutBrowser(page: Page) {
  await page.goto('/tai-khoan');
  await expect(page.getByRole('heading', {name: 'Tài khoản của bạn'})).toBeVisible();
  await page.getByRole('button', {name: 'Đăng xuất', exact: true}).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
}

test('full C2C host and B2C business/branch/employee browser workflow with authorization checks', async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  const db = loadDevDb();
  try {
    const providerUser = await registerVerifiedUser(request, 'e2e-prov');
    const staffUser = await registerVerifiedUser(request, 'e2e-staff');
    const employeeUser = await registerVerifiedUser(request, 'e2e-emp');
    const outsiderUser = await registerVerifiedUser(request, 'e2e-out');

    // Provision synthetic STAFF role for the independent reviewer in local dev DB
    await db.roleGrant.create({
      data: {
        id: randomUUID(),
        accountId: staffUser.accountId,
        role: 'STAFF',
        effectiveAt: new Date(Date.now() - 1000),
      },
    });

    // 1. Register C2C Host via browser
    await signInBrowser(page, providerUser.contact);
    await page.goto('/host');
    await expect(page.getByRole('heading', {name: 'Đăng ký trở thành C2C Host'})).toBeVisible();
    await page.getByLabel('Họ tên theo giấy tờ').fill('Nguyễn Văn Chủ Xe E2E');
    await page.getByLabel('Thành phố hoạt động').fill('TP. Hồ Chí Minh');
    await page.getByRole('button', {name: 'Đăng ký làm C2C Host'}).click();
    await expect(page.getByText('Đăng ký hồ sơ C2C Host thành công')).toBeVisible();

    // 2. Create verification, attach 3 docs, and submit
    await page.getByRole('button', {name: 'Tạo hồ sơ xác minh'}).click();
    await expect(page.getByText('Phiên bản #1')).toBeVisible();
    const docKinds = [
      ['IDENTITY_VERIFICATION_REF', 'Xác minh danh tính mẫu'],
      ['VEHICLE_REGISTRATION_REF', 'Đăng ký xe mẫu'],
      ['OWNERSHIP_OR_RIGHT_TO_RENT_REF', 'Quyền sở hữu mẫu'],
    ] as const;
    for (const [kind, label] of docKinds) {
      await page.locator('select[name="kind"]').selectOption(kind);
      await page.locator('input[name="displayLabel"]').fill(label);
      await page.getByRole('button', {name: 'Thêm tài liệu'}).click();
      await expect(page.getByText(label)).toBeVisible();
    }
    await page.getByRole('button', {name: 'Gửi hồ sơ chờ duyệt'}).click();
    await expect(page.getByText('Chờ nhân viên BonBon xét duyệt')).toBeVisible();

    // 4. Register B2C Business via browser & submit legal docs
    await page.goto('/doanh-nghiep');
    const taxCode = `03${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.getByLabel('Tên doanh nghiệp').fill(`Công ty BonBon E2E ${taxCode}`);
    await page.getByLabel('Mã số doanh nghiệp / MST').fill(taxCode);
    await page.getByLabel('Địa chỉ đăng ký').fill('99 Đường E2E, Quận 1, TP.HCM');
    await page.getByLabel('Người đại diện').fill('Trần Đại Diện E2E');
    await page.getByRole('button', {name: 'Gửi đăng ký doanh nghiệp'}).click();
    await expect(page).toHaveURL(/\/doanh-nghiep\/[0-9a-f-]{36}$/);
    const businessId = page.url().split('/').pop()!;

    await page.getByRole('button', {name: 'Tạo hồ sơ xác minh'}).click();
    await expect(page.getByText('Phiên bản #1')).toBeVisible();
    const bizDocs = [
      ['BUSINESS_REGISTRATION_REF', 'GPKD E2E'],
      ['LEGAL_REPRESENTATIVE_REF', 'Đại diện PL E2E'],
      ['BUSINESS_RIGHT_TO_OPERATE_REF', 'Quyền KD E2E'],
      ['VEHICLE_EXPLOITATION_RIGHT_REF', 'Quyền khai thác E2E'],
    ] as const;
    for (const [kind, label] of bizDocs) {
      await page.locator('select[name="kind"]').selectOption(kind);
      await page.locator('input[name="displayLabel"]').fill(label);
      await page.getByRole('button', {name: 'Thêm tài liệu'}).click();
      await expect(page.getByText(label)).toBeVisible();
    }
    await page.getByRole('button', {name: 'Gửi hồ sơ chờ duyệt'}).click();
    await expect(page.getByText('Đã gửi hồ sơ doanh nghiệp')).toBeVisible();

    // Unauthorized access check: providerUser cannot open /staff/xet-duyet
    await page.goto('/staff/xet-duyet');
    await expect(page).toHaveURL(/\/khong-co-quyen$/);
    await signOutBrowser(page);

    // 3 & 5. STAFF approves Host and Business on /staff/xet-duyet
    await signInBrowser(page, staffUser.contact);
    await page.goto('/staff/xet-duyet');
    await page.getByRole('button', {name: /Nguyễn Văn Chủ Xe E2E/}).first().click();
    await expect(page.getByRole('button', {name: 'Duyệt hồ sơ'})).toBeVisible();
    await page.getByRole('button', {name: 'Duyệt hồ sơ'}).click();
    await expect(page.getByText('Đã ghi nhận kết quả xét duyệt')).toBeVisible();

    await page.getByRole('button', {name: 'Doanh nghiệp B2C'}).click();
    await page.getByRole('button', {name: new RegExp(`Công ty BonBon E2E ${taxCode}`)}).first().click();
    await expect(page.getByRole('button', {name: 'Duyệt hồ sơ'})).toBeVisible();
    await page.getByRole('button', {name: 'Duyệt hồ sơ'}).click();
    await expect(page.getByText('Đã ghi nhận kết quả xét duyệt')).toBeVisible();
    await signOutBrowser(page);

    // 6 & 7. Owner creates 2 branches and invites employee
    await signInBrowser(page, providerUser.contact);
    await page.goto(`/doanh-nghiep/${businessId}`);
    await page.getByRole('tab', {name: /Chi nhánh/}).click();

    await page.getByPlaceholder('Mã chi nhánh (VD: CN-Q1)').fill('CN-E2E-1');
    await page.getByPlaceholder('Tên chi nhánh').fill('Chi nhánh E2E 1');
    await page.getByPlaceholder('Địa chỉ chi nhánh').fill('11 Đường Một, TP.HCM');
    await page.getByRole('button', {name: 'Tạo chi nhánh'}).click();
    await expect(page.getByText('Chi nhánh E2E 1')).toBeVisible();

    await page.getByPlaceholder('Mã chi nhánh (VD: CN-Q1)').fill('CN-E2E-2');
    await page.getByPlaceholder('Tên chi nhánh').fill('Chi nhánh E2E 2');
    await page.getByPlaceholder('Địa chỉ chi nhánh').fill('22 Đường Hai, TP.HCM');
    await page.getByRole('button', {name: 'Tạo chi nhánh'}).click();
    await expect(page.getByText('Chi nhánh E2E 2')).toBeVisible();

    await page.getByRole('tab', {name: /Nhân viên/}).click();
    await page.getByPlaceholder('Email hoặc SĐT nhân viên').fill(employeeUser.contact);
    await page.locator('select[name="position"]').selectOption('MANAGER');
    await page.getByRole('button', {name: 'Gửi lời mời'}).click();
    const tokenEl = page.locator('code').first();
    await expect(tokenEl).toBeVisible();
    const inviteToken = (await tokenEl.textContent())!.trim();
    expect(inviteToken).toMatch(/^[a-f0-9]{64}$/);
    await signOutBrowser(page);

    // 8 & 9. Employee accepts invitation & verifies access
    await signInBrowser(page, employeeUser.contact);
    await page.goto('/doanh-nghiep');
    await page.getByPlaceholder('Nhập mã xác nhận lời mời').first().fill(inviteToken);
    await page.getByRole('button', {name: 'Chấp nhận'}).click();
    await expect(page.getByText('Bạn đã chấp nhận lời mời')).toBeVisible();
    await expect(page.getByRole('link', {name: new RegExp(`Công ty BonBon E2E ${taxCode}`)})).toBeVisible();
    await signOutBrowser(page);

    // 10. Outsider is denied access to the business
    await signInBrowser(page, outsiderUser.contact);
    await page.goto(`/doanh-nghiep/${businessId}`);
    await expect(page).toHaveURL(/\/khong-co-quyen$/);
  } finally {
    await db.$disconnect();
  }
});

test('provider pages fit mobile viewport 375px cleanly', async ({page}) => {
  await page.setViewportSize({width: 375, height: 700});
  await page.goto('/dang-nhap');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
