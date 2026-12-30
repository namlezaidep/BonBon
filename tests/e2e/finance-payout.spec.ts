import {test, expect, type APIRequestContext, type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import path from 'node:path';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
const password = 'Synthetic fin e2e 9912';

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

test('provider adds bank, finance verifies & executes payout, IC audits ledger read-only', async ({page, request}) => {
  const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
  try {
    const host = await registerVerifiedUser(request, 'e2e-fp-host');
    const staff = await registerVerifiedUser(request, 'e2e-fp-staff');
    const admin = await registerVerifiedUser(request, 'e2e-fp-admin');
    const finance = await registerVerifiedUser(request, 'e2e-fp-fin');
    const ic = await registerVerifiedUser(request, 'e2e-fp-ic');
    const customer = await registerVerifiedUser(request, 'e2e-fp-cust');

    await db.roleGrant.createMany({
      data: [
        {id: randomUUID(), accountId: staff.accountId, role: 'STAFF', effectiveAt: new Date(Date.now() - 1000)},
        {id: randomUUID(), accountId: admin.accountId, role: 'ADMIN', effectiveAt: new Date(Date.now() - 1000)},
        {id: randomUUID(), accountId: finance.accountId, role: 'FINANCE', effectiveAt: new Date(Date.now() - 1000)},
        {id: randomUUID(), accountId: ic.accountId, role: 'STAFF', profile: 'INTERNAL_CONTROL', effectiveAt: new Date(Date.now() - 1000)},
      ],
    });

    const reg = await request.post('http://127.0.0.1:4100/v1/hosts/register', {
      data: {legalFullName: 'E2E Finance Host'},
      headers: {Authorization: `Bearer ${host.accessToken}`},
    });
    const {providerId} = await reg.json();
    const hostRow = await db.c2CHost.update({where: {providerId}, data: {registrationStatus: 'APPROVED', verificationStatus: 'APPROVED'}});
    await db.provider.update({where: {id: providerId}, data: {status: 'APPROVED'}});
    await db.hostVerification.create({data: {id: randomUUID(), hostId: hostRow.id, version: 1, status: 'APPROVED', reviewerId: staff.accountId, decidedAt: new Date(), expiresAt: new Date(Date.now() + 86400_000)}});

    // 1. Provider adds bank account via browser
    await signIn(page, host.contact);
    await page.goto('/nha-cung-cap/tai-khoan-ngan-hang');
    await page.getByLabel('Provider ID').fill(providerId);
    await page.getByLabel('Ngân hàng', {exact: true}).fill('Vietcombank');
    await page.getByLabel('Mã ngân hàng').fill('VCB');
    await page.getByLabel('Số tài khoản').fill('012345678999');
    await page.getByLabel('Chủ tài khoản').fill('NGUYEN E2E HOST');
    await page.getByRole('button', {name: 'Lưu tài khoản'}).click();
    await expect(page.getByText('**** **** 8999').first()).toBeVisible();
    await expect(page.getByText('Chờ xác minh')).toBeVisible();

    // 2. Finance verifies bank account via browser
    await signIn(page, finance.contact);
    await page.goto('/finance/provider-payouts');
    await expect(page.getByText('**** **** 8999').first()).toBeVisible();
    await page.getByRole('button', {name: 'Xác minh'}).first().click();
    await expect(page.getByText('Đã xác minh').first()).toBeVisible();

    // 3. Create completed booking fixture + fee policy + recognize + prepare payout
    const vehicleId = randomUUID();
    const evidenceId = randomUUID();
    const priceVersionId = randomUUID();
    const policyId = randomUUID();
    const policyVersionId = randomUUID();
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const vin = 'EFPB' + randomBytes(6).toString('hex').toUpperCase();
    const startAt = new Date(Date.UTC(2034, 6, 1, 0, 0, 0));
    const endAt = new Date(Date.UTC(2034, 6, 3, 0, 0, 0));

    await db.$transaction(async (tx) => {
      await tx.vehicle.create({data: {id: vehicleId, providerId, providerType: 'C2C', vin, plate: '51G' + randomBytes(3).toString('hex').toUpperCase(), createdById: host.accountId, managerId: host.accountId, details: {brand: 'BonBon', model: 'E2E Payout', year: 2026, color: 'Trắng', category: 'Sedan', seats: 5, transmission: 'AT', fuel: 'Điện', pickupLocation: 'HCM'}, reviewStatus: 'APPROVED', listingStatus: 'PUBLISHED', operationStatus: 'READY'}});
      await tx.vehicleOwnershipEvidence.create({data: {id: evidenceId, providerId, vehicleRefId: vehicleId, normalizedVin: vin, legalOwnerName: 'Host', operatorType: 'C2C', relationType: 'SOLE_OWNER', documentKind: 'REGISTRATION_CERT_REF', storageKey: 'fixture/' + evidenceId, sha256: randomBytes(32).toString('hex'), mimeType: 'image/png', sizeBytes: 12, verificationStatus: 'APPROVED', submittedBy: host.accountId}});
      await tx.vehicleOperatorRelationship.create({data: {id: randomUUID(), providerId, vehicleRefId: vehicleId, normalizedVin: vin, evidenceId, relationType: 'SOLE_OWNER', status: 'ACTIVE'}});
      await tx.vehiclePrice.create({data: {id: priceVersionId, vehicleId, actorId: host.accountId, version: 1, dailyPrice: '1000000'}});
      await tx.rentalPolicy.create({data: {id: policyId, vehicleId, providerId, category: 'RETURN', createdById: host.accountId}});
      await tx.rentalPolicyVersion.create({data: {id: policyVersionId, policyId, version: 1, content: 'E2E', status: 'ACTIVE', authorId: host.accountId, updatedById: staff.accountId, effectiveAt: new Date(Date.now() - 1000)}});
      await tx.booking.create({data: {id: bookingId, code: 'BB-' + bookingId.replaceAll('-', '').toUpperCase(), requestKey: randomUUID(), customerId: customer.accountId, vehicleId, providerId, startAt, endAt, pickupLocation: 'HCM', vehicleLabel: 'BonBon E2E Payout', status: 'REQUESTED', clockStatus: 'NOT_APPLICABLE'}});
      await tx.bookingPriceSnapshot.create({data: {bookingId, priceVersionId, priceVersion: 1, priceEffectiveAt: new Date(Date.now() - 1000), snapshotAt: new Date(), dailyPrice: '1000000', rentalDays: 2, rentAmount: '2000000', currency: 'VND', depositAmount: '5000000', depositPolicyVersionId: policyVersionId}});
      await tx.bookingPolicySnapshot.create({data: {bookingId, policyVersionId, policyId, version: 1, category: 'RETURN', content: 'E2E', source: 'PROVIDER', effectiveAt: new Date(Date.now() - 1000)}});
      await tx.bookingApprovalMarker.create({data: {bookingId, actorId: host.accountId}});
      await tx.bookingReservation.create({data: {bookingId, vehicleId, startAt, endAt}});
      await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at) UPDATE booking SET status='APPROVED_AWAITING_PAYMENT', clock_status='READY', approved_at=instant.at, payment_expires_at=instant.at+interval '30 minutes', clock_checked_at=instant.at FROM instant WHERE id=${bookingId}::uuid`;
      await tx.payment.create({data: {id: paymentId, bookingId, paymentCode: 'PAY-' + randomBytes(5).toString('hex').toUpperCase(), idempotencyKey: randomUUID(), totalAmount: '7000000', paidAmount: '7000000', currency: 'VND', gateway: 'MOCK', depositPolicyVersionId: policyVersionId, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + 1800_000), paidAt: new Date(), allocations: {create: [{id: randomUUID(), componentType: 'RENTAL_FEE', expectedAmount: '2000000', paidAmount: '2000000', status: 'SUCCEEDED', paidAt: new Date()}, {id: randomUUID(), componentType: 'DEPOSIT', expectedAmount: '5000000', paidAmount: '5000000', status: 'SUCCEEDED', paidAt: new Date()}]}}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'CONFIRMED'}});
    });
    await db.$transaction(async (tx) => {
      const contractId = randomUUID();
      const handoverId = randomUUID();
      const returnId = randomUUID();
      const now = new Date();
      const fakeHash = randomBytes(32).toString('hex');
      await tx.rentalContract.create({data: {id: contractId, contractCode: 'CTR-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, version: 1, status: 'PENDING_CUSTOMER_ACCEPTANCE', snapshotJson: {bookingId}, snapshotHash: fakeHash, legalReviewStatus: 'LEGAL_REVIEW_REQUIRED', createdBy: host.accountId, issuedAt: now}});
      await tx.rentalContractAcceptance.create({data: {id: randomUUID(), contractId, acceptedBy: customer.accountId, snapshotHash: fakeHash, method: 'IN_APP_CONFIRMATION', legalStatus: 'LEGAL_REVIEW_REQUIRED', acceptedAt: now}});
      await tx.rentalContract.update({where: {id: contractId}, data: {status: 'ACTIVE'}});
      await tx.vehicleHandover.create({data: {id: handoverId, handoverCode: 'HND-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, contractId, status: 'HANDOVER_COMPLETED', actualAt: now, location: 'HCM', handedOverBy: host.accountId, receivedBy: customer.accountId, odometerKm: 1000, fuelOrBatteryPct: 90, checklistJson: {}, providerConfirmedAt: now, customerConfirmedAt: now, completedAt: now}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'IN_PROGRESS'}});
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await tx.vehicleReturn.create({data: {id: returnId, returnCode: 'RET-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, handoverId, status: 'RETURN_COMPLETED', actualAt: now, location: 'HCM', returnedBy: customer.accountId, receivedBy: host.accountId, odometerKm: 1100, fuelOrBatteryPct: 85, checklistJson: {}, comparisonJson: {hasIssues: false}, providerConfirmedAt: now, customerConfirmedAt: now, completedAt: now}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'RETURN_PENDING_INSPECTION'}});
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await tx.rentalCompletionEvent.create({data: {id: randomUUID(), completionCode: 'CMP-' + randomBytes(5).toString('hex').toUpperCase(), bookingId, handoverId, returnId, confirmedBy: host.accountId, completedAt: now, feeSyncStatus: 'PENDING', payoutSyncStatus: 'PENDING'}});
      await tx.rentalContract.update({where: {id: contractId}, data: {status: 'COMPLETED'}});
      await tx.booking.update({where: {id: bookingId}, data: {status: 'COMPLETED'}});
    });

    const pDraft = await request.post('http://127.0.0.1:4100/v1/admin/platform-fee-policies', {
      data: {code: 'E2E_FEE_' + randomBytes(3).toString('hex').toUpperCase(), feeRateBps: 1000, description: 'E2E test-only policy'},
      headers: {Authorization: `Bearer ${admin.accessToken}`},
    });
    const policy = await pDraft.json();
    await request.post(`http://127.0.0.1:4100/v1/admin/platform-fee-policies/${policy.id}/activate`, {
      headers: {Authorization: `Bearer ${admin.accessToken}`},
    });
    await request.post('http://127.0.0.1:4100/v1/finance/platform-fees/recognize', {
      data: {bookingId, completionEventRef: 'E2E-TRIP-COMPLETE'},
      headers: {Authorization: `Bearer ${finance.accessToken}`},
    });
    const poRes = await request.post('http://127.0.0.1:4100/v1/finance/provider-payouts/prepare', {
      data: {bookingId},
      headers: {Authorization: `Bearer ${finance.accessToken}`},
    });
    const po = await poRes.json();

    // 4. Finance executes Mock Payout on browser
    await page.goto(`/finance/provider-payouts/${po.id}`);
    await page.getByRole('button', {name: 'Thực hiện giải ngân (Mock)'}).click();
    await expect(page.getByText('Đã giải ngân', {exact: true})).toBeVisible();

    // 5. Provider views payout status
    await signIn(page, host.contact);
    await page.goto('/nha-cung-cap/tai-chinh');
    await expect(page.getByText(po.payoutCode)).toBeVisible();
    await expect(page.getByText('Đã giải ngân').first()).toBeVisible();

    // 6. Internal Control views read-only financial audit
    await signIn(page, ic.contact);
    await page.goto('/internal-control/financial-audit');
    await expect(page.getByRole('heading', {name: 'Kiểm toán tài chính (Internal Control)'})).toBeVisible();
    await expect(page.getByText('PROVIDER_PAYABLE').first()).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
