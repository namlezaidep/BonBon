import {test, expect, type APIRequestContext, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import path from 'node:path';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
const password = 'Synthetic payment e2e 9912';

async function registerVerifiedUser(request: APIRequestContext, prefix: string) {
  const contact = `${prefix}-${randomUUID()}@example.invalid`;
  await authSlot('register');
  expect((await request.post('http://127.0.0.1:4100/v1/auth/register', {data: {contact, password}})).status()).toBe(202);
  const inbox = await request.post('http://127.0.0.1:4100/v1/auth/mock-inbox', {
    data: {contact, purpose: 'VERIFY'},
    headers: {'X-BonBon-Mock-Key': process.env.BONBON_MOCK_INBOX_KEY!},
  });
  expect(inbox.status()).toBe(200);
  const {code} = await inbox.json();
  expect((await request.post('http://127.0.0.1:4100/v1/auth/verify', {data: {contact, code, password}})).status()).toBe(204);
  await authSlot('login');
  const login = await request.post('http://127.0.0.1:4100/v1/auth/login', {data: {contact, password}});
  const {accessToken} = await login.json();
  const me = await request.get('http://127.0.0.1:4100/v1/me', {headers: {Authorization: `Bearer ${accessToken}`}});
  const {id: accountId} = await me.json();
  return {contact, accessToken, accountId};
}

async function signInBrowser(page: Page, contact: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu').fill(password);
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page).toHaveURL(/\/tai-khoan/);
}

async function createBookingFixture(db: PrismaClient, request: APIRequestContext, dayOffset: number) {
  const host = await registerVerifiedUser(request, 'e2e-pay-host');
  const staff = await registerVerifiedUser(request, 'e2e-pay-staff');
  const customer = await registerVerifiedUser(request, 'e2e-pay-cust');

  await db.roleGrant.create({
    data: {id: randomUUID(), accountId: staff.accountId, role: 'STAFF', effectiveAt: new Date(Date.now() - 1000)},
  });
  const reg = await request.post('http://127.0.0.1:4100/v1/hosts/register', {
    data: {legalFullName: 'E2E Payment Host'},
    headers: {Authorization: `Bearer ${host.accessToken}`},
  });
  const {providerId} = await reg.json();
  const hostRow = await db.c2CHost.update({
    where: {providerId},
    data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'},
  });
  await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
  await db.hostVerification.create({
    data: {
      id: randomUUID(),
      hostId: hostRow.id,
      version: 1,
      status: 'APPROVED',
      reviewerId: staff.accountId,
      decidedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400_000),
    },
  });

  const vehicleId = randomUUID();
  const evidenceId = randomUUID();
  const priceVersionId = randomUUID();
  const policyId = randomUUID();
  const policyVersionId = randomUUID();
  const bookingId = randomUUID();
  const vin = 'EPAY' + randomBytes(6).toString('hex').toUpperCase();
  const startAt = new Date(Date.UTC(2032, 2, dayOffset, 0, 0, 0));
  const endAt = new Date(Date.UTC(2032, 2, dayOffset + 2, 0, 0, 0));

  await db.$transaction(async (tx) => {
    await tx.vehicle.create({
      data: {
        id: vehicleId,
        providerId,
        providerType: 'C2C',
        vin,
        plate: '51E' + randomBytes(3).toString('hex').toUpperCase(),
        createdById: host.accountId,
        managerId: host.accountId,
        details: {
          brand: 'BonBon',
          model: 'E2E Pay Car',
          year: 2026,
          color: 'Xanh',
          category: 'Sedan',
          seats: 5,
          transmission: 'AT',
          fuel: 'Điện',
          pickupLocation: 'Quận 1, TP.HCM',
        },
        reviewStatus: 'APPROVED',
        listingStatus: 'PUBLISHED',
        operationStatus: 'READY',
      },
    });
    await tx.vehicleOwnershipEvidence.create({
      data: {
        id: evidenceId,
        providerId,
        vehicleRefId: vehicleId,
        normalizedVin: vin,
        legalOwnerName: 'E2E Host',
        operatorType: 'C2C',
        relationType: 'SOLE_OWNER',
        documentKind: 'REGISTRATION_CERT_REF',
        storageKey: 'fixture/' + evidenceId,
        sha256: randomBytes(32).toString('hex'),
        mimeType: 'image/png',
        sizeBytes: 12,
        verificationStatus: 'APPROVED',
        submittedBy: host.accountId,
      },
    });
    await tx.vehicleOperatorRelationship.create({
      data: {
        id: randomUUID(),
        providerId,
        vehicleRefId: vehicleId,
        normalizedVin: vin,
        evidenceId,
        relationType: 'SOLE_OWNER',
        status: 'ACTIVE',
      },
    });
    await tx.vehiclePrice.create({
      data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '600000'},
    });
    await tx.rentalPolicy.create({
      data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId},
    });
    await tx.rentalPolicyVersion.create({
      data: {
        id: policyVersionId,
        policyId,
        version: 1,
        content: 'Synthetic E2E deposit fixture policy',
        status: 'ACTIVE',
        authorId: host.accountId,
        updatedById: staff.accountId,
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
    await tx.booking.create({
      data: {
        id: bookingId,
        code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(),
        requestKey: randomUUID(),
        customerId: customer.accountId,
        vehicleId,
        providerId,
        startAt,
        endAt,
        pickupLocation: 'Quận 1, TP.HCM',
        vehicleLabel: 'BonBon E2E Pay Car',
        status: 'REQUESTED',
        clockStatus: 'NOT_APPLICABLE',
      },
    });
    await tx.bookingPriceSnapshot.create({
      data: {
        bookingId,
        priceVersionId,
        priceVersion: 1,
        priceEffectiveAt: new Date(Date.now() - 1000),
        snapshotAt: new Date(),
        dailyPrice: '600000',
        rentalDays: 2,
        rentAmount: '1200000',
        currency: 'VND',
        depositAmount: '3000000',
        depositPolicyVersionId: policyVersionId,
      },
    });
    await tx.bookingPolicySnapshot.create({
      data: {
        bookingId,
        policyVersionId,
        policyId,
        version: 1,
        category: 'RETURN',
        content: 'Synthetic E2E deposit fixture policy',
        source: 'PROVIDER',
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
    await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
    await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
    await tx.$executeRaw`
      WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
      UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY',
        approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes',
        clock_checked_at=instant.at
      FROM instant WHERE id=${bookingId}::uuid
    `;
  });

  return {customer, bookingId};
}

test('customer pays rent + deposit via mock gateway IPN pipeline and sees CONFIRMED', async ({
  page,
  request,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({connectionString: process.env.DATABASE_URL}),
  });
  try {
    const fx = await createBookingFixture(db, request, 5);
    await signInBrowser(page, fx.customer.contact);
    await page.goto(`/yeu-cau-thue/${fx.bookingId}/thanh-toan`);
    await expect(page.getByText('1.200.000 ₫')).toBeVisible();
    await expect(page.getByText('3.000.000 ₫')).toBeVisible();
    await expect(page.getByText('4.200.000 ₫')).toBeVisible();
    await page.getByRole('button', {name: 'Thanh toán tiền thuê & đặt cọc'}).click();
    await expect(page).toHaveURL(/\/thanh-toan\/mock\/[0-9a-f-]{36}$/);
    await page.getByRole('button', {name: 'Mô phỏng thanh toán thành công đủ 2 khoản'}).click();
    await expect(page).toHaveURL(/\/thanh-toan\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', {name: 'Thanh toán thành công'})).toBeVisible();
    await expect(page.getByText('Đã xác nhận', {exact: true})).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test('partial payment via mock gateway keeps booking unconfirmed and flags reconciliation', async ({
  page,
  request,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({connectionString: process.env.DATABASE_URL}),
  });
  try {
    const fxPartial = await createBookingFixture(db, request, 10);
    await signInBrowser(page, fxPartial.customer.contact);
    await page.goto(`/yeu-cau-thue/${fxPartial.bookingId}/thanh-toan`);
    await page.getByRole('button', {name: 'Thanh toán tiền thuê & đặt cọc'}).click();
    await expect(page).toHaveURL(/\/thanh-toan\/mock\/[0-9a-f-]{36}$/);
    await page.getByRole('button', {name: 'Chỉ tiền thuê thành công'}).click();
    await expect(page).toHaveURL(/\/thanh-toan\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', {name: 'Thanh toán một phần — cần đối soát'})).toBeVisible();
    await expect(page.getByText('Chờ thanh toán', {exact: true})).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
