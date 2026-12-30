import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {randomBytes, randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {PrismaClient} = require('@prisma/client');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {PrismaPg} = require('@prisma/adapter-pg');
const sharp = require('sharp');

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
  await authSlot('register');
  expect((await request.post('http://127.0.0.1:4100/api/v1/auth/register', {data: {contact, password}})).status()).toBe(202);
  const code = await codeFor(request, contact, 'VERIFY');
  expect((await request.post('http://127.0.0.1:4100/api/v1/auth/verify', {data: {contact, code, password}})).status()).toBe(204);
  await authSlot('login');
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
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Tài khoản của bạn'})).toBeVisible();
}

async function signOutBrowser(page: Page) {
  await page.goto('/tai-khoan');
  await expect(page.getByRole('heading', {name: 'Tài khoản của bạn'})).toBeVisible();
  await page.getByRole('button', {name: 'Đăng xuất', exact: true}).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
}

async function createVehicleBrowser(page: Page, name: string, plate: string) {
  await page.getByRole('button',{name:'Đăng xe mới'}).click();
  for (const [label,value] of Object.entries({
    'VIN hoặc số khung':'SYN'+randomBytes(7).toString('hex'),
    'Giá thuê mỗi ngày (VND)':'450000','Hãng xe':name,'Dòng xe':'Xe mẫu','Năm sản xuất':'2024',
    'Biển số':plate,'Màu xe':'Xanh','Số chỗ':'5','Loại xe':'Sedan',
    'Nhiên liệu':'Điện','Hộp số':'Tự động','Điểm nhận xe':'Điểm nhận xe giả lập',
  })) await page.getByLabel(label,{exact:true}).fill(value);
  const created = page.waitForResponse(response =>
    response.url().endsWith('/api/vehicle/vehicles') && response.request().method() === 'POST');
  await page.getByRole('button',{name:'Tạo bản nháp'}).click();
  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/xe\/ho-so\/[0-9a-f-]{36}$/,{timeout:30_000});
}

test('full C2C host and B2C business/branch/employee browser workflow with authorization checks', async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  const db = loadDevDb();
  const hostName = `Chủ xe E2E ${randomUUID().slice(0, 8)}`;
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
    await page.getByLabel('Họ tên theo giấy tờ').fill(hostName);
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
    await expect(page.getByRole('status').filter({hasText: 'Đã gửi hồ sơ xác minh. Trạng thái hiện tại: Chờ nhân viên BonBon xét duyệt'})).toBeVisible();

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
    await page.getByRole('button', {name: new RegExp(hostName)}).filter({hasText: 'Chờ xét duyệt'}).click();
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

    const fleetName = 'Đội xe E2E ' + taxCode;
    await page.getByRole('link',{name:'Quản lý xe'}).click();
    await expect(page).toHaveURL(/\/xe\/nha-cung-cap\/[0-9a-f-]{36}$/,{timeout:30_000});
    const fleetPath = new URL(page.url()).pathname;
    await createVehicleBrowser(page,fleetName,'51B'+taxCode);
    await page.getByLabel('Chi nhánh đích').selectOption({label:'Chi nhánh E2E 2'});
    await page.getByLabel('Lý do chuyển').fill('Kiểm tra điều kiện điều chuyển');
    page.once('dialog',dialog=>dialog.accept());
    const transfer = page.waitForResponse(response=>response.url().endsWith('/transfer')&&response.request().method()==='POST');
    await page.getByRole('button',{name:'Yêu cầu chuyển chi nhánh'}).click();
    expect((await transfer).status()).toBe(201);
    await expect(page.getByText('Đã lưu thay đổi.',{exact:true})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Lịch sử điều chuyển'})).toBeVisible();
    await page.getByLabel('Chi nhánh đích').selectOption({label:'Chi nhánh E2E 1'});
    await page.getByLabel('Lý do chuyển').fill('Trả về chi nhánh ban đầu');
    page.once('dialog',dialog=>dialog.accept());
    const returnTransfer = page.waitForResponse(response=>response.url().endsWith('/transfer')&&response.request().method()==='POST');
    await page.getByRole('button',{name:'Yêu cầu chuyển chi nhánh'}).click();
    expect((await returnTransfer).status()).toBe(201);
    await signOutBrowser(page);

    // 8 & 9. Employee accepts invitation & verifies access
    await signInBrowser(page, employeeUser.contact);
    await page.goto('/doanh-nghiep');
    await page.getByPlaceholder('Nhập mã xác nhận lời mời').first().fill(inviteToken);
    await page.getByRole('button', {name: 'Chấp nhận'}).click();
    await expect(page.getByText('Bạn đã chấp nhận lời mời')).toBeVisible();
    await expect(page.getByRole('link', {name: new RegExp(`Công ty BonBon E2E ${taxCode}`)})).toBeVisible();
    const member=await db.businessEmployee.findFirstOrThrow({where:{businessId,accountId:employeeUser.accountId}});
    const assignment=await db.branchEmployeeAssignment.findFirstOrThrow({where:{employeeId:member.id}});
    await db.branchEmployeeAssignment.update({where:{id:assignment.id},data:{position:'VEHICLE_MANAGER'}});
    await page.goto(fleetPath);
    await expect(page.getByRole('link',{name:fleetName+' Xe mẫu 2024'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Đăng xe mới'})).toHaveCount(0);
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

test('Vehicle mobile browser workflow submits, resubmits, publishes, prices and pauses', async ({page,request,browser,baseURL}) => {
  test.setTimeout(120000);
  const db = loadDevDb();
  const registration = 'http://127.0.0.1:4100/api/v1/hosts/register';
  const unique = randomBytes(5).toString('hex');
  const name = 'Xe E2E ' + unique;
  const png = (background: string) => sharp({create:{width:4,height:4,channels:3,background}}).png().toBuffer();
  const upload = async (label: string, color: string, document = false) => {
    await page.getByLabel('Loại tệp').selectOption(document ? 'DOCUMENT' : 'PHOTO');
    await page.getByLabel('Nhãn tệp').fill(label);
    if (document) await page.getByLabel('Tên chủ sở hữu').fill('Chủ xe giả lập');
    await page.getByLabel('Tệp ảnh hoặc bản quét').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:await png(color)});
    await expect(page.getByRole('img',{name:'Xem trước tệp sắp tải'})).toBeVisible();
    await page.getByRole('button',{name:'Tải tệp lên'}).click();
    await expect(page.getByText(label,{exact:true}).or(page.getByRole('img',{name:label})).first()).toBeVisible();
  };
  const review = async (action: string, reason: string) => {
    await page.getByLabel('Quyết định').selectOption(action);
    await page.getByLabel('Lý do hoặc ghi chú').fill(reason);
    if (action === 'APPROVE') {
      await page.getByLabel('Đã đối chiếu nghi vấn trùng').check();
      page.once('dialog', dialog => dialog.accept());
    }
    await page.getByRole('button',{name:'Ghi nhận xét duyệt'}).click();
    await expect(page.getByText('Đã ghi kết quả xét duyệt.',{exact:true})).toBeVisible();
  };
  try {
    const owner = await registerVerifiedUser(request,'vehicle-owner');
    const staff = await registerVerifiedUser(request,'vehicle-staff');
    const customer = await registerVerifiedUser(request,'booking-customer');
    const account = await request.post(registration,{headers:{Authorization:'Bearer '+owner.token},data:{legalFullName:name}});
    expect(account.status()).toBe(201);
    const {providerId} = await account.json();
    const host = await db.c2CHost.update({where:{providerId},data:{registrationStatus:'APPROVED',verificationStatus:'APPROVED'}});
    await db.provider.update({where:{id:providerId},data:{status:'APPROVED'}});
    await db.roleGrant.create({data:{id:randomUUID(),accountId:staff.accountId,role:'STAFF',effectiveAt:new Date()}});
    await db.identityDocumentReview.createMany({data:['CCCD','GPLX'].map(kind=>({
      id:randomUUID(),accountId:customer.accountId,version:1,kind,status:'APPROVED',
      reviewerId:staff.accountId,reason:'Synthetic booking review',decidedAt:new Date(),validUntil:new Date(Date.now()+86400_000),
    }))});
    await db.hostVerification.create({data:{
      id:randomUUID(),hostId:host.id,version:1,status:'APPROVED',reviewerId:staff.accountId,decidedAt:new Date(),
      expiresAt:new Date(Date.now()+86400_000),
    }});
    await page.setViewportSize({width:375,height:750});
    await signInBrowser(page,owner.contact);
    await page.goto('/host');
    await page.getByRole('link',{name:'Quản lý xe'}).click();
    const plate = '51E'+unique;
    const matchingPlate = await request.post('http://127.0.0.1:4100/api/v1/vehicles',{
      headers:{Authorization:'Bearer '+owner.token},
      data:{providerId,vin:'SYN'+randomBytes(7).toString('hex'),plate,brand:'Xe đối chiếu',model:'Fixture',
        color:'Xám',year:2024,seats:5,category:'Sedan',fuel:'Điện',transmission:'AT',
        pickupLocation:'Điểm nhận xe',dailyPrice:'450000'},
    });
    expect(matchingPlate.status()).toBe(201);
    await createVehicleBrowser(page,name,plate);
    const vehiclePath = new URL(page.url()).pathname;
    const id = vehiclePath.split('/').pop();
    await expect(page.getByRole('heading',{name:name+' Xe mẫu 2024'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await upload('Ảnh trước E2E','blue');
    await upload('Ảnh sau E2E','purple');
    await page.getByRole('button',{name:'Chọn ảnh đại diện'}).click();
    await expect(page.getByText('Ảnh sau E2E · Ảnh đại diện')).toBeVisible();
    await upload('Giấy đăng ký E2E','#'+unique.slice(0,6),true);
    await page.getByRole('button',{name:'Gửi xe chờ duyệt'}).click();
    await expect(page.getByText('Đã gửi xe chờ duyệt.')).toBeVisible();
    await signOutBrowser(page);

    await signInBrowser(page,staff.contact);
    await page.goto('/staff/xe');
    await page.getByLabel('Chỉ xe cần đối chiếu trùng').check();
    await page.getByRole('link',{name:name+' Xe mẫu 2024'}).click();
    await expect(page.getByText('Có nghi vấn trùng',{exact:false})).toBeVisible();
    await review('START','Bắt đầu kiểm tra');
    await review('REQUEST_CHANGES','Cần thêm hình ảnh chứng minh');
    await signOutBrowser(page);

    await signInBrowser(page,owner.contact);
    await page.goto(vehiclePath);
    await expect(page.getByText('Cần thêm hình ảnh chứng minh',{exact:false})).toBeVisible();
    await upload('Giấy bổ sung E2E','orange',true);
    await page.getByRole('button',{name:'Gửi xe chờ duyệt'}).click();
    await expect(page.getByText('Đã gửi xe chờ duyệt.')).toBeVisible();
    await signOutBrowser(page);

    await signInBrowser(page,staff.contact);
    await page.goto('/staff/xe/'+id);
    await review('START','Đã nhận bổ sung');
    await review('APPROVE','Đã đối chiếu bản bổ sung');
    await signOutBrowser(page);

    await signInBrowser(page,owner.contact);
    await page.goto(vehiclePath);
    await page.getByRole('link',{name:'Quản lý chính sách thuê'}).click();
    await page.getByRole('button',{name:'Dùng hướng dẫn vận hành'}).click();
    await page.getByRole('button',{name:'Lưu bản nháp'}).click();
    await expect(page.getByText('Đã lưu bản nháp.',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Gửi duyệt'}).click();
    await expect(page.getByText('Đã gửi chính sách chờ duyệt.',{exact:true})).toBeVisible();
    const policyReviewer=await browser.newPage({baseURL});
    try {
      await signInBrowser(policyReviewer,staff.contact);
      await policyReviewer.goto('/staff/chinh-sach-thue');
      const decision=policyReviewer.locator('section').filter({
        has:policyReviewer.locator('a[href="/staff/xe/'+id+'"]'),
      });
      await decision.getByLabel('Quyết định').selectOption('APPROVE');
      await decision.getByLabel('Lý do').fill('Đã kiểm tra hướng dẫn nhận xe');
      policyReviewer.once('dialog',dialog=>dialog.accept());
      await decision.getByRole('button',{name:'Ghi nhận quyết định'}).click();
      await expect(policyReviewer.getByText('Đã ghi nhận kết quả xét duyệt.',{exact:true})).toBeVisible();
    } finally {
      await policyReviewer.close();
    }
    await page.goto(vehiclePath);
    await page.getByLabel('Giá mới (VND/ngày)').fill('530000');
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Cập nhật giá'}).click();
    await expect(page.getByText('Đã lưu thay đổi.')).toBeVisible();
    await page.getByRole('button',{name:'Công khai xe'}).click();
    await page.getByRole('link',{name:'Xem trang công khai'}).click();
    await expect(page.getByRole('heading',{name:name+' Xe mẫu 2024'})).toBeVisible();
    await expect(page.getByText('530.000 ₫/ngày',{exact:true})).toBeVisible();
    await expect(page.getByText('Giấy đăng ký E2E')).toHaveCount(0);
    const guest = await browser.newPage({baseURL,viewport:{width:375,height:750}});
    try {
      await guest.goto('/');
      await guest.getByRole('link',{name:'Tìm xe',exact:true}).click();
      await guest.getByLabel('Từ khóa').fill(name);
      await guest.getByLabel('Loại xe',{exact:true}).fill('Sedan');
      await guest.getByLabel('Nhà cung cấp').selectOption('C2C');
      await guest.getByLabel('Ngày nhận xe').fill('2028-04-10');
      await guest.getByLabel('Ngày trả xe').fill('2028-04-12');
      await guest.getByRole('button',{name:'Áp dụng bộ lọc'}).click();
      await expect(guest.getByRole('heading',{name:'1 xe phù hợp'})).toBeVisible();
      await expect(guest.getByText('Còn xe tại thời điểm tra cứu')).toBeVisible();
      expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await guest.getByRole('link',{name:name+' Xe mẫu',exact:true}).click();
      await expect(guest.getByRole('heading',{name:name+' Xe mẫu 2024'})).toBeVisible();
      await expect(guest.locator('.catalog-gallery img')).toHaveCount(2);
      await expect(guest.getByText('Điểm nhận xe theo địa điểm công bố trong hồ sơ xe.',{exact:true})).toBeVisible();
      await expect(guest.getByLabel('Ngày nhận xe')).toHaveValue('2028-04-10');
      await guest.getByLabel('Ngày trả xe').fill('2028-04-13');
      await guest.getByRole('button',{name:'Kiểm tra khả dụng'}).click();
      await expect(guest.getByRole('status')).toHaveText('Còn xe tại thời điểm tra cứu');
      await expect(guest.getByRole('heading',{name:'Báo giá tiền thuê'})).toBeVisible();
      await expect(guest.getByText('1.590.000 ₫',{exact:true})).toBeVisible();
      await expect(guest.getByRole('link',{name:'Đăng nhập để gửi yêu cầu'})).toBeVisible();
      await guest.getByRole('link',{name:'Quay lại kết quả tìm xe'}).click();
      await expect(guest.getByLabel('Từ khóa')).toHaveValue(name);
      await expect(guest.getByLabel('Nhà cung cấp')).toHaveValue('C2C');
      await signInBrowser(guest,customer.contact);
      await guest.goto('/xe/cong-khai/'+id+'?startDate=2030-05-10&endDate=2030-05-13');
      guest.once('dialog',dialog=>dialog.accept());
      await guest.getByRole('button',{name:'Tiếp tục đặt xe'}).click();
      await expect(guest).toHaveURL(/\/yeu-cau-thue\/[0-9a-f-]{36}$/,{timeout:30_000});
      await expect(guest.getByText('Chờ nhà cung cấp duyệt',{exact:true})).toBeVisible();
      const bookingUrl=new URL(guest.url()).pathname;
      const bookingId=bookingUrl.split('/').pop();
      await page.goto('/nha-cung-cap/yeu-cau-thue');
      await page.locator('a[href="/nha-cung-cap/yeu-cau-thue/'+bookingId+'"]').click();
      page.once('dialog',dialog=>dialog.accept());
      await page.getByRole('button',{name:'Duyệt yêu cầu'}).click();
      await expect(page.getByText('Chờ thanh toán',{exact:true})).toBeVisible();
      await guest.goto(bookingUrl);
      await expect(guest.getByText('Chờ thanh toán',{exact:true})).toBeVisible();
      await expect(guest.getByRole('timer')).toHaveText(/^(29:\d{2}|30:00)$/);
      await expect(guest.getByText('Lịch xe đang được giữ.',{exact:true})).toBeVisible();
    } finally {
      await guest.close();
    }
    await page.goto(vehiclePath);
    await page.getByRole('button',{name:'Tạm ngừng công khai'}).click();
    await expect(page.getByRole('button',{name:'Tiếp tục công khai'})).toBeVisible();
    expect((await request.get('/api/vehicle/vehicles/public/'+id)).status()).toBe(404);
    await page.goto('/xe/cong-khai/'+id);
    await expect(page.getByRole('heading',{name:name+' Xe mẫu 2024'})).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
