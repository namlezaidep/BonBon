import {test, expect, type APIRequestContext, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import path from 'node:path';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
const password = 'Synthetic aftercare e2e 9912';
const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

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

test('full deduction -> partial approve -> customer dispute -> staff resolve -> finance refund -> IC SLA', async ({
  page,
  request,
}) => {
  const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
  try {
    const host = await registerVerifiedUser(request, 'e2e-aft-host');
    const staff = await registerVerifiedUser(request, 'e2e-aft-staff');
    const finance = await registerVerifiedUser(request, 'e2e-aft-fin');
    const ic = await registerVerifiedUser(request, 'e2e-aft-ic');
    const customer = await registerVerifiedUser(request, 'e2e-aft-cust');

    await db.roleGrant.createMany({
      data: [
        {id: randomUUID(), accountId: staff.accountId, role: 'STAFF', effectiveAt: new Date(Date.now() - 1000)},
        {id: randomUUID(), accountId: finance.accountId, role: 'FINANCE', effectiveAt: new Date(Date.now() - 1000)},
        {id: randomUUID(), accountId: ic.accountId, role: 'STAFF', profile: 'INTERNAL_CONTROL', effectiveAt: new Date(Date.now() - 1000)},
      ],
    });

    const reg = await request.post('http://127.0.0.1:4100/v1/hosts/register', {
      data: {legalFullName: 'E2E Aftercare Host'},
      headers: {Authorization: `Bearer ${host.accessToken}`},
    });
    const {providerId} = await reg.json();
    const hostRow = await db.c2CHost.update({
      where: {providerId},
      data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'},
    });
    await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
    await db.hostVerification.create({
      data: {id: randomUUID(), hostId: hostRow.id, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: new Date(Date.now() + 86400_000)},
    });

    const vehicleId = randomUUID();
    const evidenceId = randomUUID();
    const priceVersionId = randomUUID();
    const policyId = randomUUID();
    const policyVersionId = randomUUID();
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const vin = 'EAFT' + randomBytes(6).toString('hex').toUpperCase();
    const startAt = new Date(Date.UTC(2033, 5, 1, 0, 0, 0));
    const endAt = new Date(Date.UTC(2033, 5, 3, 0, 0, 0));

    await db.$transaction(async (tx) => {
      await tx.vehicle.create({data: {id: vehicleId, providerId, providerType: 'C2C', vin, plate: '51Z' + randomBytes(3).toString('hex').toUpperCase(), createdById: host.accountId, managerId: host.accountId, details: {brand: 'BonBon', model: 'E2E Dispute', year: 2026, color: 'Đen', category: 'Sedan', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
      await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'Host', operatorType: 'C2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: randomBytes(32).toString('hex'), mimeType: 'image/png', sizeBytes: 12, verificationStatus: 'APPROVED', submittedBy: host.accountId}});
      await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
      await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '500000'}});
      await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId}});
      await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'E2E', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
      await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon E2E Dispute', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
      await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '500000', rentalDays: 2, rentAmount: '1000000', currency: 'VND', depositAmount: '3000000', depositPolicyVersionId: policyVersionId}});
      await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'E2E', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
      await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
      await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
      await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
      await tx.payment.create({data: {id: paymentId, bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '4000000', paidAmount: '4000000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '1000000', paidAmount: '1000000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '3000000', paidAmount: '3000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
    });

    // 1. Host creates proposal, attaches evidence, submits via API
    const draft = await request.post('http://127.0.0.1:4100/v1/provider/deposit-deductions', {
      data: {bookingId, proposedAmount: '900000', reason: 'Xước gương chiếu hậu'},
      headers: {Authorization: `Bearer ${host.accessToken}`},
    });
    expect(draft.status()).toBe(201);
    const ded = await draft.json();
    expect((await request.post(`http://127.0.0.1:4100/v1/deposit-deductions/${ded.id}/evidence`, {
      multipart: {kind: 'INSPECTION_NOTE', label: 'Biên bản', file: {name: 'x.png', mimeType: 'image/png', buffer: ONE_PIXEL_PNG}},
      headers: {Authorization: `Bearer ${host.accessToken}`},
    })).status()).toBe(201);
    expect((await request.post(`http://127.0.0.1:4100/v1/provider/deposit-deductions/${ded.id}/submit`, {
      headers: {Authorization: `Bearer ${host.accessToken}`},
    })).status()).toBe(201);

    // 2. Staff partially approves on /staff/khau-tru-tien-coc
    await signIn(page, staff.contact);
    await page.goto('/staff/khau-tru-tien-coc');
    await expect(page.getByText(ded.deductionCode)).toBeVisible();
    await request.post(`http://127.0.0.1:4100/v1/staff/deposit-deductions/${ded.id}/review`, {
      data: {decision: 'PARTIALLY_APPROVE', approvedAmount: '500000', reviewNote: 'Duyệt một phần sau đối chiếu'},
      headers: {Authorization: `Bearer ${staff.accessToken}`},
    });

    // 3. Customer opens dispute from /tai-khoan/khau-tru-tien-coc
    await signIn(page, customer.contact);
    await page.goto('/tai-khoan/khau-tru-tien-coc');
    await expect(page.getByText(ded.deductionCode)).toBeVisible();
    await page.getByPlaceholder('Lý do khiếu nại (tối thiểu 10 ký tự)').fill('Vết xước đã có từ trước khi giao xe');
    await page.getByRole('button', {name: 'Gửi khiếu nại'}).click();
    await expect(page).toHaveURL(/\/tai-khoan\/tranh-chap\/[0-9a-f-]{36}$/);
    const disputeId = new URL(page.url()).pathname.split('/').pop()!;

    // 4. Staff resolves dispute on /staff/tranh-chap/[id]
    await signIn(page, staff.contact);
    await page.goto(`/staff/tranh-chap/${disputeId}`);
    await page.getByLabel('Số tiền khấu trừ cuối cùng (VND)').fill('200000');
    await page.getByLabel('Ghi chú quyết định').fill('Chốt khấu trừ 200.000 VND theo bằng chứng');
    await page.getByRole('button', {name: 'Chốt giải quyết tranh chấp'}).click();
    await expect(page.getByText('Đã giải quyết', {exact: true})).toBeVisible();

    // 5. Finance approves & executes refund on /finance/hoan-tien
    await signIn(page, finance.contact);
    await page.goto('/finance/hoan-tien');
    // The finance queue is shared: earlier runs leave refunds of the same amount, so act on this booking's row only.
    const row = page.getByRole('listitem').filter({hasText: 'BB-' + bookingId.replaceAll('-', '').toUpperCase()});
    await expect(row.getByText('2.800.000 ₫')).toBeVisible();
    await row.getByRole('button', {name: 'Duyệt'}).click();
    await row.getByRole('button', {name: 'Thực hiện hoàn tiền (Mock)'}).click();
    await expect(row.getByText('Hoàn tiền thành công')).toBeVisible();

    // 6. Customer verifies refund result
    await signIn(page, customer.contact);
    await page.goto('/tai-khoan/hoan-tien');
    await expect(page.getByText('2.800.000 ₫')).toBeVisible();
    await expect(page.getByText('Hoàn tiền thành công')).toBeVisible();

    // 7. Internal Control views SLA dashboard
    await signIn(page, ic.contact);
    await page.goto('/internal-control/sla');
    await expect(page.getByRole('heading', {name: 'Giám sát SLA tranh chấp (Internal Control)'})).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
