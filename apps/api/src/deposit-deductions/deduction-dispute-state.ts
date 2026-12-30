export const deductionStatuses = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PARTIALLY_APPROVED',
  'REJECTED',
  'DISPUTED',
  'FINALIZED',
] as const;
export type DeductionStatus = typeof deductionStatuses[number];

export const evidenceKinds = [
  'BEFORE_HANDOVER_PHOTO',
  'AFTER_RETURN_PHOTO',
  'DAMAGE_PHOTO',
  'VIDEO_DOC',
  'HANDOVER_MINUTES',
  'INSPECTION_NOTE',
] as const;

const DEDUCTION_TRANSITIONS: Record<DeductionStatus, readonly DeductionStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'],
  APPROVED: ['DISPUTED', 'FINALIZED'],
  PARTIALLY_APPROVED: ['DISPUTED', 'FINALIZED'],
  REJECTED: ['FINALIZED'],
  DISPUTED: ['FINALIZED'],
  FINALIZED: [],
};

export function canTransitionDeduction(from: string, to: DeductionStatus): boolean {
  const allowed = DEDUCTION_TRANSITIONS[from as DeductionStatus];
  return Boolean(allowed?.includes(to));
}

/** While the case is still being argued. After a decision the evidence it was based on stays as it was. */
export const providerCanAddEvidence = (status: string) => ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DISPUTED'].includes(status);

/** Deposit already claimed by other deductions: the final amount once finalized, otherwise the full proposal. */
export function committedDeposit(rows: readonly {status: string; proposedAmount: {toString(): string}; approvedAmount: {toString(): string} | null}[]) {
  return rows.reduce((sum, row) => sum + (row.status === 'REJECTED' ? 0n
    : BigInt((row.status === 'FINALIZED' ? row.approvedAmount ?? 0 : row.proposedAmount).toString())), 0n);
}

export function validateDeductionAmount(
  proposedRaw: string | bigint,
  depositHeldRaw: string | bigint,
): bigint {
  const proposed = typeof proposedRaw === 'bigint' ? proposedRaw : BigInt(proposedRaw);
  const depositHeld = typeof depositHeldRaw === 'bigint' ? depositHeldRaw : BigInt(depositHeldRaw);
  if (proposed <= 0n) throw new Error('INVALID_DEDUCTION_AMOUNT');
  if (proposed > depositHeld) throw new Error('DEDUCTION_EXCEEDS_DEPOSIT');
  return proposed;
}

export function computeDisputeDeadline(notifiedAt: Date): Date {
  // B1.39: exactly 24 hours from confirmed successful delivery/receipt.
  return new Date(notifiedAt.getTime() + 24 * 3600_000);
}

export function canAutoFinalizeNoDispute(input: {
  status: string;
  notifiedAt: Date | null;
  notificationDeliveryId: string | null;
  disputeDeadlineAt: Date | null;
  now: Date;
}): boolean {
  if (!['APPROVED', 'PARTIALLY_APPROVED'].includes(input.status)) return false;
  if (!input.notifiedAt || !input.notificationDeliveryId || !input.disputeDeadlineAt) return false;
  return input.now.getTime() >= input.disputeDeadlineAt.getTime();
}

export const disputeStatuses = [
  'OPEN',
  'UNDER_REVIEW',
  'WAITING_FOR_EVIDENCE',
  'ESCALATED',
  'RESOLVED',
  'CLOSED',
  'SERIOUSLY_OVERDUE',
] as const;
export type DisputeStatus = typeof disputeStatuses[number];

export const DISPUTE_SLA_HOURS = {
  1: 48, // Level 1: BonBon initial handling (continuous 24/7)
  2: 24, // Level 2: Senior Management / Admin (+24h)
  3: 24, // Level 3: Highest Executive (+24h)
} as const;

export const DISPUTE_TIER_ROLES = {
  1: 'STAFF',
  2: 'SENIOR_ADMIN',
  3: 'EXECUTIVE',
} as const;

export function computeSlaDueAt(startedAt: Date, level: 1 | 2 | 3): Date {
  return new Date(startedAt.getTime() + DISPUTE_SLA_HOURS[level] * 3600_000);
}

export function evaluateDisputeEscalation(input: {
  status: string;
  escalationLevel: number;
  currentSlaDueAt: Date;
  now: Date;
}):
  | {action: 'NONE'}
  | {action: 'ESCALATE'; nextLevel: 2 | 3; roleTier: 'SENIOR_ADMIN' | 'EXECUTIVE'; slaHours: 24; dueAt: Date}
  | {action: 'MARK_SERIOUSLY_OVERDUE'} {
  if (['RESOLVED', 'CLOSED', 'SERIOUSLY_OVERDUE'].includes(input.status)) {
    return {action: 'NONE'};
  }
  if (input.now.getTime() < input.currentSlaDueAt.getTime()) {
    return {action: 'NONE'};
  }
  if (input.escalationLevel === 1) {
    return {
      action: 'ESCALATE',
      nextLevel: 2,
      roleTier: 'SENIOR_ADMIN',
      slaHours: 24,
      dueAt: computeSlaDueAt(input.now, 2),
    };
  }
  if (input.escalationLevel === 2) {
    return {
      action: 'ESCALATE',
      nextLevel: 3,
      roleTier: 'EXECUTIVE',
      slaHours: 24,
      dueAt: computeSlaDueAt(input.now, 3),
    };
  }
  return {action: 'MARK_SERIOUSLY_OVERDUE'};
}

export function maskSensitiveId(raw: string | null | undefined): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return '****';
  return '*'.repeat(Math.max(4, trimmed.length - 4)) + trimmed.slice(-4);
}

/** The same data with one account id masked wherever it appears: reporter, confirmer, event actor. For Internal Control. */
export function hideAccount<T>(view: T, accountId: string): T {
  return JSON.parse(JSON.stringify(view).replaceAll(accountId, maskSensitiveId(accountId)));
}
