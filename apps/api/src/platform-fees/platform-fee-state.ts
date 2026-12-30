export const feePolicyStatuses = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'ACTIVE',
  'RETIRED',
] as const;
export type FeePolicyStatus = typeof feePolicyStatuses[number];

export function canActivateFeePolicy(policy: {
  status: string;
  approvalStatus: string;
  applicableProviderTypes: readonly string[];
}): boolean {
  const hasBoth =
    policy.applicableProviderTypes.length === 2 &&
    policy.applicableProviderTypes.includes('C2C') &&
    policy.applicableProviderTypes.includes('B2C');
  return (
    hasBoth &&
    ['APPROVED', 'ACTIVE'].includes(policy.status) &&
    policy.approvalStatus === 'APPROVED'
  );
}

/**
 * Computes platform fee using integer basis points (100 bps = 1.00%).
 * Strictly excludes deposit amounts; never uses floating-point arithmetic.
 */
export function computePlatformFee(input: {
  grossEligibleRentalRaw: string | bigint;
  adjustmentRaw?: string | bigint;
  feeRateBps: number;
}): {
  grossEligibleRentalAmount: bigint;
  adjustmentAmount: bigint;
  netEligibleRentalAmount: bigint;
  feeAmount: bigint;
} {
  if (!Number.isInteger(input.feeRateBps) || input.feeRateBps < 0 || input.feeRateBps > 10000) {
    throw new Error('INVALID_FEE_RATE_BPS');
  }
  const gross =
    typeof input.grossEligibleRentalRaw === 'bigint'
      ? input.grossEligibleRentalRaw
      : BigInt(input.grossEligibleRentalRaw);
  const adj =
    input.adjustmentRaw === undefined
      ? 0n
      : typeof input.adjustmentRaw === 'bigint'
        ? input.adjustmentRaw
        : BigInt(input.adjustmentRaw);
  if (gross < 0n || adj < 0n || adj > gross) {
    throw new Error('INVALID_ELIGIBLE_RENTAL_AMOUNT');
  }
  const net = gross - adj;
  // Integer floor division — deterministic VND integer with zero rounding drift
  const feeAmount = (net * BigInt(input.feeRateBps)) / 10000n;
  return {
    grossEligibleRentalAmount: gross,
    adjustmentAmount: adj,
    netEligibleRentalAmount: net,
    feeAmount,
  };
}

export function computeFeeAdjustment(refundedRentalRaw: string | bigint, feeRateBps: number): bigint {
  if (!Number.isInteger(feeRateBps) || feeRateBps < 0 || feeRateBps > 10000) {
    throw new Error('INVALID_FEE_RATE_BPS');
  }
  const refunded = typeof refundedRentalRaw === 'bigint' ? refundedRentalRaw : BigInt(refundedRentalRaw);
  if (refunded <= 0n) throw new Error('INVALID_REFUND_AMOUNT');
  return (refunded * BigInt(feeRateBps)) / 10000n;
}

export function canRecognizePlatformFee(bookingStatus: string): boolean {
  // B1.24: recognize revenue strictly ONLY when trip is validly COMPLETED.
  return bookingStatus === 'COMPLETED';
}
