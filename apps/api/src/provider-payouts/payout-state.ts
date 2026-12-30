export const payoutStatuses = [
  'WAITING_FOR_COMPLETION',
  'PENDING_RECONCILIATION',
  'READY',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'MANUAL_REVIEW_REQUIRED',
  'ON_HOLD',
  'CANCELLED',
] as const;
export type PayoutStatus = typeof payoutStatuses[number];

const PAYOUT_TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  WAITING_FOR_COMPLETION: ['PENDING_RECONCILIATION', 'READY', 'ON_HOLD', 'CANCELLED'],
  PENDING_RECONCILIATION: ['READY', 'ON_HOLD', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'],
  ON_HOLD: ['READY', 'PENDING_RECONCILIATION', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'],
  READY: ['PROCESSING', 'ON_HOLD', 'CANCELLED', 'MANUAL_REVIEW_REQUIRED'],
  PROCESSING: ['SUCCEEDED', 'FAILED', 'UNKNOWN'],
  FAILED: ['PROCESSING', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'],
  UNKNOWN: ['SUCCEEDED', 'FAILED', 'MANUAL_REVIEW_REQUIRED'],
  MANUAL_REVIEW_REQUIRED: ['PROCESSING', 'SUCCEEDED', 'FAILED', 'ON_HOLD', 'CANCELLED'],
  SUCCEEDED: [],
  CANCELLED: [],
};

export function canTransitionPayout(from: string, to: PayoutStatus): boolean {
  return Boolean(PAYOUT_TRANSITIONS[from as PayoutStatus]?.includes(to));
}

export function canRetryPayout(status: string): boolean {
  // B1.27-B1.29: NEVER retry when previous attempt is UNKNOWN or PROCESSING!
  return status === 'FAILED';
}

/**
 * Provider Net Amount = Eligible Rental Amount - Platform Fee - Valid Adjustments.
 * Never includes DEPOSIT; never deducts bank transfer fee (BonBon bears it per B1.28).
 */
export function computeProviderNetAmount(input: {
  eligibleRentalRaw: string | bigint;
  platformFeeRaw: string | bigint;
  validAdjustmentRaw?: string | bigint;
  holdRaw?: string | bigint;
}): bigint {
  const eligible =
    typeof input.eligibleRentalRaw === 'bigint' ? input.eligibleRentalRaw : BigInt(input.eligibleRentalRaw);
  const fee =
    typeof input.platformFeeRaw === 'bigint' ? input.platformFeeRaw : BigInt(input.platformFeeRaw);
  const adj =
    input.validAdjustmentRaw === undefined
      ? 0n
      : typeof input.validAdjustmentRaw === 'bigint'
        ? input.validAdjustmentRaw
        : BigInt(input.validAdjustmentRaw);
  const hold =
    input.holdRaw === undefined
      ? 0n
      : typeof input.holdRaw === 'bigint'
        ? input.holdRaw
        : BigInt(input.holdRaw);
  const net = eligible - fee - adj - hold;
  return net > 0n ? net : 0n;
}

export interface PayoutEligibilityInput {
  bookingStatus: string;
  hasCompletionEvent: boolean;
  paymentSucceeded: boolean;
  hasFeeSnapshot: boolean;
  hasBlockingDispute: boolean;
  hasBlockingExceptionOrRefund: boolean;
  hasVerifiedPrimaryBank: boolean;
  hasExistingActivePayout: boolean;
  netAmount: bigint;
}

export function evaluatePayoutEligibility(input: PayoutEligibilityInput): {
  eligible: boolean;
  reasons: string[];
  suggestedStatus: PayoutStatus;
} {
  const reasons: string[] = [];
  if (input.bookingStatus !== 'COMPLETED' || !input.hasCompletionEvent) {
    reasons.push('WAITING_FOR_COMPLETION');
  }
  if (!input.paymentSucceeded) reasons.push('PAYMENT_NOT_RECONCILED');
  if (!input.hasFeeSnapshot) reasons.push('FEE_SNAPSHOT_MISSING');
  if (input.hasBlockingDispute) reasons.push('BLOCKED_BY_OPEN_DISPUTE');
  if (input.hasBlockingExceptionOrRefund) reasons.push('BLOCKED_BY_UNRESOLVED_EXCEPTION');
  if (!input.hasVerifiedPrimaryBank) reasons.push('VERIFIED_BANK_ACCOUNT_REQUIRED');
  if (input.hasExistingActivePayout) reasons.push('DUPLICATE_PAYOUT_EXISTS');
  if (input.netAmount <= 0n) reasons.push('NON_POSITIVE_NET_AMOUNT');

  if (reasons.length === 0) return {eligible: true, reasons: [], suggestedStatus: 'READY'};
  if (reasons.includes('WAITING_FOR_COMPLETION')) {
    return {eligible: false, reasons, suggestedStatus: 'WAITING_FOR_COMPLETION'};
  }
  if (reasons.includes('BLOCKED_BY_OPEN_DISPUTE') || reasons.includes('BLOCKED_BY_UNRESOLVED_EXCEPTION')) {
    return {eligible: false, reasons, suggestedStatus: 'ON_HOLD'};
  }
  return {eligible: false, reasons, suggestedStatus: 'PENDING_RECONCILIATION'};
}
