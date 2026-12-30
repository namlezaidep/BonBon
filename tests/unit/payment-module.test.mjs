import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  areAllAllocationsPaid,
  buildAllocations,
  canTransitionPayment,
  computeCheckoutTotals,
  parseVndInteger,
  paymentStatuses,
  sanitizePayload,
} from '../../apps/api/src/payments/payment-state.ts';
import {
  formatVnpayDate,
  signVnpayParams,
  sortAndEncodeVnpayParams,
  verifyVnpaySignature,
} from '../../apps/api/src/payments/gateways/vnpay/vnpay-crypto.ts';
import {
  signMockWebhook,
  verifyMockWebhookSignature,
} from '../../apps/api/src/payments/gateways/mock/mock-crypto.ts';

test('checkout totals use exact VND integers beyond JS safe range and require approved deposit', () => {
  const totals = computeCheckoutTotals('9007199254740993', '5000000', 'VND');
  assert.equal(totals.totalAmount, 9007199259740993n);
  assert.equal(totals.currency, 'VND');

  assert.throws(() => computeCheckoutTotals('900000', null, 'VND'), /OWNER_APPROVAL_REQUIRED/);
  assert.throws(() => computeCheckoutTotals('900000', undefined, 'VND'), /OWNER_APPROVAL_REQUIRED/);
  assert.throws(() => computeCheckoutTotals('900000.5', '100000', 'VND'), /INVALID_VND_AMOUNT/);
  assert.throws(() => computeCheckoutTotals('0', '100000', 'VND'), /INVALID_RENT_AMOUNT/);
  assert.throws(() => computeCheckoutTotals('900000', '100000', 'USD'), /UNSUPPORTED_CURRENCY/);
  assert.throws(() => parseVndInteger(-1), /INVALID_VND_AMOUNT/);
  assert.throws(() => parseVndInteger('1e5'), /INVALID_VND_AMOUNT/);
});

test('allocations separate rental fee and deposit and require both paid before confirmation', () => {
  const totals = computeCheckoutTotals('1200000', '3000000');
  const allocs = buildAllocations(totals);
  assert.equal(allocs.length, 2);
  assert.deepEqual(
    allocs.map((a) => [a.componentType, a.expectedAmount]),
    [
      ['RENTAL_FEE', 1200000n],
      ['DEPOSIT', 3000000n],
    ],
  );
  assert.equal(areAllAllocationsPaid(allocs), false);
  assert.equal(
    areAllAllocationsPaid([
      {componentType: 'RENTAL_FEE', expectedAmount: '1200000', paidAmount: '1200000', status: 'SUCCEEDED'},
      {componentType: 'DEPOSIT', expectedAmount: '3000000', paidAmount: '0', status: 'FAILED'},
    ]),
    false,
  );
  assert.equal(
    areAllAllocationsPaid([
      {componentType: 'RENTAL_FEE', expectedAmount: '1200000', paidAmount: '1200000', status: 'SUCCEEDED'},
      {componentType: 'DEPOSIT', expectedAmount: '3000000', paidAmount: '3000000', status: 'SUCCEEDED'},
    ]),
    true,
  );
  assert.equal(
    areAllAllocationsPaid([
      {componentType: 'RENTAL_FEE', expectedAmount: '1200000', paidAmount: '1200000', status: 'SUCCEEDED'},
    ]),
    false,
  );
});

test('payment state machine guards terminal states and late payment transitions safely', () => {
  assert.equal(canTransitionPayment('PENDING', 'SUCCEEDED'), true);
  assert.equal(canTransitionPayment('PENDING', 'PARTIALLY_PAID'), true);
  assert.equal(canTransitionPayment('PENDING', 'REQUIRES_RECONCILIATION'), true);
  assert.equal(canTransitionPayment('EXPIRED', 'REFUND_REQUIRED'), true);
  assert.equal(canTransitionPayment('EXPIRED', 'REQUIRES_RECONCILIATION'), true);
  assert.equal(canTransitionPayment('EXPIRED', 'SUCCEEDED'), false);
  for (const target of paymentStatuses) {
    assert.equal(canTransitionPayment('SUCCEEDED', target), false);
    assert.equal(canTransitionPayment('FAILED', target), false);
    assert.equal(canTransitionPayment('REFUND_REQUIRED', target), false);
  }
});

test('payload sanitizer redacts secrets, signatures, and card fields', () => {
  const safe = sanitizePayload({
    vnp_TxnRef: 'PAY123',
    vnp_SecureHash: 'abc',
    vnp_HashSecret: 'supersecret',
    cardNumber: '4111111111111111',
    nested: {cvv: '123', amount: '1000'},
  });
  assert.equal(safe.vnp_TxnRef, 'PAY123');
  assert.equal(safe.vnp_SecureHash, '[REDACTED]');
  assert.equal(safe.vnp_HashSecret, '[REDACTED]');
  assert.equal(safe.cardNumber, '[REDACTED]');
  assert.equal(safe.nested.cvv, '[REDACTED]');
  assert.equal(safe.nested.amount, '1000');
});

test('VNPay v2.1.0 signs sorted params with %20->+ and verifies HMAC-SHA512 strictly', () => {
  const secret = 'UNITTESTHASHSECRET0123456789ABCDEF';
  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: 'BONBON01',
    vnp_Amount: '420000000',
    vnp_OrderInfo: 'Thanh toan don thue xe BonBon',
    vnp_TxnRef: 'PAY123A1',
    vnp_CurrCode: 'VND',
    vnp_ResponseCode: '00',
    vnp_TransactionStatus: '00',
  };
  const encoded = sortAndEncodeVnpayParams(params);
  assert.ok(encoded.includes('Thanh+toan+don+thue+xe+BonBon'));
  assert.ok(encoded.startsWith('vnp_Amount='));
  const hash = signVnpayParams(params, secret);
  assert.equal(hash.length, 128);
  assert.equal(verifyVnpaySignature({...params, vnp_SecureHash: hash}, secret).valid, true);
  assert.equal(
    verifyVnpaySignature({...params, vnp_Amount: '100', vnp_SecureHash: hash}, secret).valid,
    false,
  );
  assert.equal(
    verifyVnpaySignature({...params, vnp_SecureHash: 'deadbeef'}, secret).valid,
    false,
  );
  assert.equal(formatVnpayDate(new Date('2030-05-10T00:00:00.000Z')), '20300510070000');
});

test('mock webhook HMAC-SHA256 verifies exact body and rejects tampering', () => {
  const secret = 'a'.repeat(64);
  const body = JSON.stringify({eventId: 'evt-1', gatewayOrderId: 'PAY1A1', amountVnd: '1000000'});
  const sig = signMockWebhook(body, secret);
  assert.equal(verifyMockWebhookSignature(body, sig, secret), true);
  assert.equal(
    verifyMockWebhookSignature(body.replace('1000000', '999999'), sig, secret),
    false,
  );
});
