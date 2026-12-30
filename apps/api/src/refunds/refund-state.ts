export const refundTypes = [
  'RENTAL_FEE_REFUND',
  'DEPOSIT_REFUND',
  'PARTIAL_PAYMENT_REFUND',
  'LATE_PAYMENT_REFUND',
  'POST_COMPLETION_REFUND',
] as const;
export type RefundType = typeof refundTypes[number];

export const refundStatuses = [
  'REQUESTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'REQUIRES_RECONCILIATION',
  'CANCELLED',
] as const;
export type RefundStatus = typeof refundStatuses[number];

export const activeRefundStatuses: readonly RefundStatus[] = [
  'REQUESTED',
  'PENDING_REVIEW',
  'APPROVED',
  'PROCESSING',
  'SUCCEEDED',
  'REQUIRES_RECONCILIATION',
];

const REFUND_TRANSITIONS: Record<RefundStatus, readonly RefundStatus[]> = {
  REQUESTED: ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'],
  PENDING_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['PROCESSING', 'CANCELLED', 'FAILED', 'REQUIRES_RECONCILIATION'],
  PROCESSING: ['SUCCEEDED', 'FAILED', 'REQUIRES_RECONCILIATION'],
  REQUIRES_RECONCILIATION: ['SUCCEEDED', 'FAILED', 'PROCESSING'],
  REJECTED: [],
  SUCCEEDED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransitionRefund(from: string, to: RefundStatus): boolean {
  const allowed = REFUND_TRANSITIONS[from as RefundStatus];
  return Boolean(allowed?.includes(to));
}

export function computeRefundableRemaining(
  collectedRaw: string | bigint,
  alreadyAllocatedRefundsRaw: readonly (string | bigint)[],
): bigint {
  const collected = typeof collectedRaw === 'bigint' ? collectedRaw : BigInt(collectedRaw);
  if (collected < 0n) throw new Error('INVALID_COLLECTED_AMOUNT');
  let reserved = 0n;
  for (const item of alreadyAllocatedRefundsRaw) {
    const val = typeof item === 'bigint' ? item : BigInt(item);
    if (val < 0n) throw new Error('INVALID_REFUND_AMOUNT');
    reserved += val;
  }
  return collected > reserved ? collected - reserved : 0n;
}

export function assertRefundWithinCeiling(
  amountRaw: string | bigint,
  refundableRemaining: bigint,
): bigint {
  const amount = typeof amountRaw === 'bigint' ? amountRaw : BigInt(amountRaw);
  if (amount <= 0n) throw new Error('INVALID_REFUND_AMOUNT');
  if (amount > refundableRemaining) throw new Error('REFUND_EXCEEDS_COLLECTED');
  return amount;
}

export const refundPolicyStatuses = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'ACTIVE',
  'RETIRED',
] as const;
export type RefundPolicyStatus = typeof refundPolicyStatuses[number];

export function canAutoExecuteRefundPolicy(policy: {
  status: string;
  approvalStatus: string;
}): boolean {
  return policy.status === 'ACTIVE' && policy.approvalStatus === 'APPROVED';
}
