import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  canActivateFeePolicy,
  canRecognizePlatformFee,
  computeFeeAdjustment,
  computePlatformFee,
} from '../../apps/api/src/platform-fees/platform-fee-state.ts';
import {
  canRetryPayout,
  canTransitionPayout,
  computeProviderNetAmount,
  evaluatePayoutEligibility,
} from '../../apps/api/src/provider-payouts/payout-state.ts';
import {
  decryptBankAccountNumber,
  encryptBankAccountNumber,
  maskBankAccountNumber,
} from '../../apps/api/src/provider-payouts/bank-crypto.ts';
import {assertBalancedLedgerEntries} from '../../apps/api/src/finance/ledger-balance.ts';

test('platform fee computes exact VND integer basis points, excludes deposit, and requires COMPLETED', () => {
  const calc = computePlatformFee({grossEligibleRentalRaw: '1000000', feeRateBps: 750}); // 7.50% test-only
  assert.equal(calc.netEligibleRentalAmount, 1000000n);
  assert.equal(calc.feeAmount, 75000n);
  assert.equal(computeFeeAdjustment('400000', 750), 30000n);
  assert.equal(canRecognizePlatformFee('CONFIRMED'), false);
  assert.equal(canRecognizePlatformFee('IN_PROGRESS'), false);
  assert.equal(canRecognizePlatformFee('COMPLETED'), true);
  assert.equal(canActivateFeePolicy({status: 'APPROVED', approvalStatus: 'APPROVED', applicableProviderTypes: ['C2C', 'B2C']}), true);
  assert.equal(canActivateFeePolicy({status: 'APPROVED', approvalStatus: 'OWNER_APPROVAL_REQUIRED', applicableProviderTypes: ['C2C', 'B2C']}), false);
  assert.equal(canActivateFeePolicy({status: 'APPROVED', approvalStatus: 'APPROVED', applicableProviderTypes: ['C2C']}), false);
});

test('payout eligibility, net calculation, retry safety, and bank encryption', () => {
  const net = computeProviderNetAmount({eligibleRentalRaw: '1000000', platformFeeRaw: '75000'});
  assert.equal(net, 925000n);
  assert.equal(canRetryPayout('FAILED'), true);
  assert.equal(canRetryPayout('UNKNOWN'), false);
  assert.equal(canRetryPayout('PROCESSING'), false);
  assert.equal(canTransitionPayout('SUCCEEDED', 'FAILED'), false);

  const blocked = evaluatePayoutEligibility({
    bookingStatus: 'CONFIRMED',
    hasCompletionEvent: false,
    paymentSucceeded: true,
    hasFeeSnapshot: false,
    hasBlockingDispute: false,
    hasBlockingExceptionOrRefund: false,
    hasVerifiedPrimaryBank: true,
    hasExistingActivePayout: false,
    netAmount: net,
  });
  assert.equal(blocked.eligible, false);
  assert.equal(blocked.suggestedStatus, 'WAITING_FOR_COMPLETION');

  const secret = 'unit-test-bank-encryption-key-0123456789';
  const enc = encryptBankAccountNumber('0123456789012', secret);
  assert.notEqual(enc, '0123456789012');
  assert.equal(decryptBankAccountNumber(enc, secret), '0123456789012');
  assert.equal(maskBankAccountNumber('9012'), '**** **** 9012');
});

test('ledger balance checker enforces exact double-entry equality', () => {
  assert.deepEqual(
    assertBalancedLedgerEntries([
      {accountCode: 'RENTAL_SETTLEMENT', direction: 'DEBIT', amount: '1000000'},
      {accountCode: 'PLATFORM_FEE_REVENUE', direction: 'CREDIT', amount: '100000'},
      {accountCode: 'PROVIDER_PAYABLE', direction: 'CREDIT', amount: '900000'},
    ]),
    {debitTotal: 1000000n, creditTotal: 1000000n},
  );
  assert.throws(
    () =>
      assertBalancedLedgerEntries([
        {accountCode: 'RENTAL_SETTLEMENT', direction: 'DEBIT', amount: '1000000'},
        {accountCode: 'PROVIDER_PAYABLE', direction: 'CREDIT', amount: '999999'},
      ]),
    /LEDGER_UNBALANCED/,
  );
});
