export const paymentStatuses = [
  'CREATED',
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'PARTIALLY_PAID',
  'REQUIRES_RECONCILIATION',
  'REFUND_REQUIRED',
] as const;
export type PaymentStatus = typeof paymentStatuses[number];

export const openOrSettledPaymentStatuses: readonly PaymentStatus[] = [
  'CREATED',
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'PARTIALLY_PAID',
  'REQUIRES_RECONCILIATION',
  'REFUND_REQUIRED',
];

export const paymentGateways = ['VNPAY', 'MOCK'] as const;
export type PaymentGateway = typeof paymentGateways[number];

export const allocationComponents = ['RENTAL_FEE', 'DEPOSIT'] as const;
export type AllocationComponent = typeof allocationComponents[number];

export const allocationStatuses = [
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'REFUND_REQUIRED',
] as const;
export type AllocationStatus = typeof allocationStatuses[number];

export const attemptStatuses = [
  'CREATED',
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'UNKNOWN',
] as const;
export type AttemptStatus = typeof attemptStatuses[number];

export const exceptionTypes = [
  'LATE_PAYMENT_AFTER_EXPIRY',
  'PARTIAL_PAYMENT',
  'AMOUNT_MISMATCH',
  'CURRENCY_MISMATCH',
  'MERCHANT_MISMATCH',
  'DUPLICATE_TRANSACTION',
  'UNKNOWN_OUTCOME',
  'MISSING_CALLBACK',
  'INVALID_SIGNATURE',
  'OVERPAYMENT',
  'SCHEDULE_CONFLICT_ON_PAYMENT',
] as const;
export type PaymentExceptionType = typeof exceptionTypes[number];

const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: ['PENDING', 'FAILED', 'EXPIRED', 'REQUIRES_RECONCILIATION'],
  PENDING: [
    'PROCESSING',
    'SUCCEEDED',
    'FAILED',
    'EXPIRED',
    'PARTIALLY_PAID',
    'REQUIRES_RECONCILIATION',
    'REFUND_REQUIRED',
  ],
  PROCESSING: [
    'SUCCEEDED',
    'FAILED',
    'EXPIRED',
    'PARTIALLY_PAID',
    'REQUIRES_RECONCILIATION',
    'REFUND_REQUIRED',
  ],
  PARTIALLY_PAID: ['REQUIRES_RECONCILIATION', 'REFUND_REQUIRED', 'SUCCEEDED'],
  REQUIRES_RECONCILIATION: [
    'SUCCEEDED',
    'FAILED',
    'PARTIALLY_PAID',
    'REFUND_REQUIRED',
    'EXPIRED',
  ],
  EXPIRED: ['REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'],
  SUCCEEDED: [],
  FAILED: [],
  REFUND_REQUIRED: [],
};

export function canTransitionPayment(from: string, to: PaymentStatus): boolean {
  const allowed = PAYMENT_TRANSITIONS[from as PaymentStatus];
  return Boolean(allowed?.includes(to));
}

export function parseVndInteger(raw: unknown): bigint {
  if (typeof raw === 'bigint') {
    if (raw < 0n) throw new Error('INVALID_VND_AMOUNT');
    return raw;
  }
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 0) throw new Error('INVALID_VND_AMOUNT');
    return BigInt(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) throw new Error('INVALID_VND_AMOUNT');
    return BigInt(trimmed);
  }
  throw new Error('INVALID_VND_AMOUNT');
}

export interface CheckoutTotals {
  rentAmount: bigint;
  depositAmount: bigint;
  totalAmount: bigint;
  currency: 'VND';
}

export function computeCheckoutTotals(
  rentRaw: unknown,
  depositRaw: unknown,
  currency = 'VND',
): CheckoutTotals {
  if (currency !== 'VND') throw new Error('UNSUPPORTED_CURRENCY');
  if (depositRaw === null || depositRaw === undefined) {
    throw new Error('OWNER_APPROVAL_REQUIRED');
  }
  const rentAmount = parseVndInteger(rentRaw);
  const depositAmount = parseVndInteger(depositRaw);
  if (rentAmount <= 0n) throw new Error('INVALID_RENT_AMOUNT');
  return {
    rentAmount,
    depositAmount,
    totalAmount: rentAmount + depositAmount,
    currency: 'VND',
  };
}

export function buildAllocations(totals: CheckoutTotals) {
  return [
    {
      componentType: 'RENTAL_FEE' as const,
      expectedAmount: totals.rentAmount,
      paidAmount: 0n,
      status: 'PENDING' as const,
    },
    {
      componentType: 'DEPOSIT' as const,
      expectedAmount: totals.depositAmount,
      paidAmount: 0n,
      status: 'PENDING' as const,
    },
  ];
}

export interface AllocationCheckRow {
  componentType: string;
  expectedAmount: string | bigint | {toString(): string};
  paidAmount: string | bigint | {toString(): string};
  status: string;
}

export function areAllAllocationsPaid(rows: readonly AllocationCheckRow[]): boolean {
  const byType = new Map(rows.map((row) => [row.componentType, row]));
  for (const required of allocationComponents) {
    const row = byType.get(required);
    if (!row) return false;
    if (row.status !== 'SUCCEEDED') return false;
    if (parseVndInteger(row.paidAmount.toString()) !== parseVndInteger(row.expectedAmount.toString())) {
      return false;
    }
  }
  return true;
}

const SENSITIVE_KEY_PATTERN =
  /secret|securehash|signature|card|pan|cvv|cvc|pin|password|token|authorization|cookie/i;

export function sanitizePayload(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return value.length > 512 ? value.slice(0, 512) + '…' : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizePayload(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizePayload(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}
