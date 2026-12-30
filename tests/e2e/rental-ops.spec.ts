import {test, expect, type APIRequestContext, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import path from 'node:path';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
const password = 'Synthetic ops e2e 9912';

async function registerVerifiedUser(request: APIRequestContext, prefix: string) {
  const contact = `${prefix}-${randomUUID()}@example.invalid`;
  await authSlot('register');
  expect((await request.post('http://127.0.0.1:4100/v1/auth/register', {data: {contact, password}})).status()).toBe(202);
  const inbox = await request.post('http://127.0.0.1:4100/v1/auth/mock-inbox', {
    data: {contact, purpose: 'VERIFY'},
    headers: {'X-BonBon-Mock-Key': process.env.BONBON_MOCK_INBOX_KEY!},
  });
  const {code} = await inbox.json();
  expect((await request.post('http://127.0.0.1:4100/v1/auth/verify', {data: {contact, code, password}})).status()).toBe(204);
  await authSlot('login');
  const login = await request.post('http://127.0.0.1:4100/v1/auth/login', {data: {contact, password}});
  const {accessToken} = await login.json();
  const me = await request.get('http://127.0.0.1:4100/v1/me', {headers: {Authorization: `Bearer ${accessToken}`}});
  const {id: accountId} = await me.json();
  return {contact, accessToken, accountId};
}

async function signIn(page: Page, contact: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu').fill(password);
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page).toHaveURL(/\/tai-khoan/);
}

test('contract issue/accept, handover, return & completion flow via browser', async ({browser, request}) => {
  const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
  const hostCtx = await browser.newContext();
  const customerCtx = await browser.newContext();
  const outsiderCtx = await browser.newContext();
  const hostPage = await hostCtx.newPage();
  const customerPage = await customerCtx.newPage();
  const outsiderPage = await outsiderCtx.newPage();
  try {
    const host = await registerVerifiedUser(request, 'e2e-ro-host');
    const staff = await registerVerifiedUser(request, 'e2e-ro-staff');
    const customer = await registerVerifiedUser(request, 'e2e-ro-cust');
    const outsider = await registerVerifiedUser(request, 'e2e-ro-out');

    await db.roleGrant.create({data: {id: randomUUID(), accountId: staff.accountId, role: 'STAFF', effectiveAt: new Date(Date.now() - 1000)}});

    const reg = await request.post('http://127.0.0.1:4100/v1/hosts/register', {
      data: {legalFullName: 'E2E Rental Ops Host'},
      headers: {Authorization: `Bearer ${host.accessToken}`},
    });
    const {providerId} = await reg.json();
    const hostRow = await db.c2CHost.update({where: {providerId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
    await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
    await db.hostVerification.create({data: {id: randomUUID(), hostId: hostRow.id, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: new Date(Date.now() + 86400_000)}});

    const vehicleId = randomUUID();
    const evidenceId = randomUUID();
    const priceVersionId = randomUUID();
    const policyId = randomUUID();
    const policyVersionId = randomUUID();
    const bookingId = randomUUID();
    const vin = 'ERPB' + randomBytes(6).toString('hex').toUpperCase();
    const startAt = new Date(Date.UTC(2035, 7, 1, 0, 0, 0));
    const endAt = new Date(Date.UTC(2035, 7, 3, 0, 0, 0));

    await db.$transaction(async (tx) => {
      await tx.vehicle.create({data: {id: vehicleId, providerId, providerType: 'C2C', vin, plate: '51M' + randomBytes(3).toString('hex').toUpperCase(), createdById: host.accountId, managerId: host.accountId, details: {brand: 'BonBon', model: 'E2E Ops', year: 2026, color: 'Trắng', category: 'SUV', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
      await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'Host', operatorType: 'C2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: randomBytes(32).toString('hex'), mimeType: 'image/png', sizeBytes: 12, verificationStatus: 'APPROVED', submittedBy: host.accountId}});
      await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
      await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '1000000'}});
      await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId}});
      await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'E2E', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
      await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon E2E Ops', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
      await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '1000000', rentalDays: 2, rentAmount: '2000000', currency: 'VND', depositAmount: '5000000', depositPolicyVersionId: policyVersionId}});
      await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'E2E', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
      await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
      await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
      await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
      await tx.payment.create({data: {id: randomUUID(), bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '7000000', paidAmount: '7000000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '2000000', paidAmount: '2000000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '5000000', paidAmount: '5000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
    });

    // 1. Provider issues contract
    await signIn(hostPage, host.contact);
    await hostPage.goto(`/nha-cung-cap/van-hanh/${bookingId}`);
    await hostPage.getByRole('button', {name: 'Phát hành hợp đồng thuê xe'}).click();
    await expect(hostPage.getByText('Chờ khách chấp thuận')).toBeVisible();

    // 2. Unrelated user denied
    await signIn(outsiderPage, outsider.contact);
    await outsiderPage.goto(`/yeu-cau-thue/${bookingId}/hop-dong-va-ban-giao`);
    await expect(outsiderPage.getByText('Không tìm thấy hồ sơ trong phạm vi quyền.')).toBeVisible();

    // 3. Customer accepts contract
    await signIn(customerPage, customer.contact);
    await customerPage.goto(`/yeu-cau-thue/${bookingId}/hop-dong-va-ban-giao`);
    await customerPage.getByRole('button', {name: 'Chấp thuận hợp đồng'}).click();
    await expect(customerPage.getByText('Đang hiệu lực')).toBeVisible();

    // 4. Provider records & confirms handover
    await hostPage.reload();
    await hostPage.getByRole('button', {name: 'Lưu checklist bàn giao'}).click();
    await expect(hostPage.getByText('Đã lưu checklist bàn giao.')).toBeVisible();
    await hostPage.getByRole('button', {name: 'Xác nhận bàn giao (Provider)'}).click();
    await expect(hostPage.getByText('Provider đã xác nhận — chờ khách')).toBeVisible();

    // 5. Customer confirms handover -> IN_PROGRESS
    await customerPage.reload();
    await customerPage.getByRole('button', {name: 'Xác nhận đã nhận xe'}).click();
    await expect(customerPage.getByText('Đang thuê xe')).toBeVisible();

    // 6. Provider records & confirms return
    await hostPage.reload();
    await hostPage.getByRole('button', {name: 'Lưu checklist trả xe'}).click();
    await expect(hostPage.getByText('Đã lưu checklist trả xe & so sánh tình trạng.')).toBeVisible();
    await hostPage.getByRole('button', {name: 'Xác nhận nhận lại xe (Provider)'}).click();
    await expect(hostPage.getByText('Provider đã xác nhận — chờ khách')).toBeVisible();

    // 7. Customer confirms return -> RETURN_PENDING_INSPECTION
    await customerPage.reload();
    await customerPage.getByRole('button', {name: 'Xác nhận đã trả xe'}).click();
    await expect(customerPage.getByText('Đã trả xe — chờ kiểm tra')).toBeVisible();

    // 8. Provider completes clean trip -> COMPLETED
    await hostPage.reload();
    await hostPage.getByRole('button', {name: 'Xác nhận hoàn thành chuyến thuê'}).click();
    await expect(hostPage.locator('header').getByText('Hoàn thành chuyến thuê', {exact: true})).toBeVisible();
    await expect(hostPage.getByText(/CMP-/)).toBeVisible();

    // Verify DB state directly
    const finalBooking = await db.booking.findUnique({where: {id: bookingId}});
    const completion = await db.rentalCompletionEvent.findUnique({where: {bookingId}});
    expect(finalBooking?.status).toBe('COMPLETED');
    expect(completion).not.toBeNull();
  } finally {
    await Promise.all([hostCtx.close(), customerCtx.close(), outsiderCtx.close()]);
    await db.$disconnect();
  }
});
