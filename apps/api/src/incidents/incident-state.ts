// Pure rules for incidents, claims, evidence and recovery reconciliation. No framework imports: unit tests load this file directly.
export const incidentCategories = [
  'TRAFFIC_ACCIDENT', 'VEHICLE_COLLISION', 'VEHICLE_DAMAGE', 'MECHANICAL_FAILURE', 'TIRE_OR_WHEEL_ISSUE',
  'THEFT_OR_LOSS', 'DOCUMENT_OR_ACCESSORY_ISSUE', 'SAFETY_ISSUE', 'OTHER',
] as const;
export const severities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const incidentStatuses = [
  'REPORTED', 'ACKNOWLEDGED', 'TRIAGED', 'INVESTIGATING', 'WAITING_FOR_EVIDENCE', 'WAITING_FOR_PROVIDER',
  'WAITING_FOR_CUSTOMER', 'INSURANCE_REVIEW', 'RESOLUTION_PENDING', 'RESOLVED', 'CLOSED', 'REOPENED', 'CANCELLED',
] as const;
export const triState = ['YES', 'NO', 'UNKNOWN'] as const;
export const injuryStatuses = ['NONE_REPORTED', 'REPORTED', 'UNKNOWN'] as const;
export const occurredPrecisions = ['EXACT', 'ESTIMATED', 'UNKNOWN'] as const;
export const operationalStates = ['UNDER_INSPECTION', 'TEMPORARILY_UNAVAILABLE', 'REPAIRING', 'SAFETY_REVIEW_REQUIRED'] as const;
export const responsibilityStatuses = ['NOT_ASSESSED', 'UNDER_REVIEW', 'DETERMINED_BY_AUTHORIZED_PARTY', 'DISPUTED'] as const;
export const decisionSources = ['INSURANCE_PROVIDER', 'COMPETENT_AUTHORITY', 'PARTY_AGREEMENT', 'BONBON_CASE_CLOSURE'] as const;
export const insuranceTypes = ['MANDATORY_LIABILITY', 'VOLUNTARY_MOTOR', 'OTHER'] as const;
export const claimStatuses = [
  'DRAFT', 'READY_TO_SUBMIT', 'SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED',
  'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'PAID', 'CLOSED', 'CANCELLED',
] as const;
export const caseEvidenceKinds = [
  'VEHICLE_PHOTO', 'DAMAGE_PHOTO', 'POLICE_REPORT', 'INSURANCE_DOCUMENT', 'REPAIR_ESTIMATE', 'REPAIR_INVOICE',
  'WITNESS_STATEMENT', 'OTHER_DOCUMENT',
] as const;
export const costKinds = ['REPAIR_ESTIMATE', 'REPAIR_INVOICE', 'TOWING', 'OTHER_COST'] as const;
export const recoveryKinds = ['CUSTOMER_PAYMENT', 'PROVIDER_CONTRIBUTION'] as const;

export type IncidentStatus = typeof incidentStatuses[number];
export type Severity = typeof severities[number];
export type ClaimStatus = typeof claimStatuses[number];
export type EvidenceKind = typeof caseEvidenceKinds[number];
export type IncidentRole = 'CUSTOMER' | 'PROVIDER' | 'STAFF' | 'FINANCE' | 'INTERNAL_CONTROL';

const working = [
  'INVESTIGATING', 'WAITING_FOR_EVIDENCE', 'WAITING_FOR_PROVIDER', 'WAITING_FOR_CUSTOMER', 'INSURANCE_REVIEW', 'RESOLUTION_PENDING',
] as const;

// Mirrors incident_guard_update() in migration 202612210013.
const INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  REPORTED: ['ACKNOWLEDGED', 'CANCELLED'],
  ACKNOWLEDGED: ['TRIAGED', 'CANCELLED'],
  TRIAGED: [...working, 'CANCELLED'],
  INVESTIGATING: working,
  WAITING_FOR_EVIDENCE: working,
  WAITING_FOR_PROVIDER: working,
  WAITING_FOR_CUSTOMER: working,
  INSURANCE_REVIEW: working,
  RESOLUTION_PENDING: ['INVESTIGATING', 'WAITING_FOR_EVIDENCE', 'INSURANCE_REVIEW', 'RESOLVED'],
  RESOLVED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: working,
  CANCELLED: [],
};

export function nextIncidentStatuses(from: string): readonly IncidentStatus[] {
  return (INCIDENT_TRANSITIONS[from as IncidentStatus] ?? []).filter((to) => to !== from);
}
export function canTransitionIncident(from: string, to: IncidentStatus) {
  return nextIncidentStatuses(from).includes(to);
}

const CLAIM_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  DRAFT: ['READY_TO_SUBMIT', 'CANCELLED'],
  READY_TO_SUBMIT: ['DRAFT', 'SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['ACKNOWLEDGED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED', 'CANCELLED'],
  ACKNOWLEDGED: ['UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED', 'CANCELLED'],
  UNDER_REVIEW: ['MORE_INFORMATION_REQUIRED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED'],
  MORE_INFORMATION_REQUIRED: ['UNDER_REVIEW', 'CANCELLED'],
  APPROVED: ['UNDER_REVIEW', 'PAID', 'CLOSED'],
  PARTIALLY_APPROVED: ['UNDER_REVIEW', 'PAID', 'CLOSED'],
  REJECTED: ['UNDER_REVIEW', 'CLOSED'],
  PAID: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

export function nextClaimStatuses(from: string): readonly ClaimStatus[] {
  return CLAIM_TRANSITIONS[from as ClaimStatus] ?? [];
}
export function canTransitionClaim(from: string, to: ClaimStatus) {
  return nextClaimStatuses(from).includes(to);
}
export const claimNeedsDecisionEvidence = (to: string) => ['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'PAID'].includes(to);

export function claimAmountsValid(
  to: ClaimStatus,
  amounts: {claimed: bigint | null; confirmed: bigint | null; received: bigint | null},
): boolean {
  const {claimed, confirmed, received} = amounts;
  if (!['DRAFT', 'CANCELLED'].includes(to) && claimed === null) return false;
  if (to === 'APPROVED') return confirmed !== null && confirmed > 0n && confirmed <= claimed!;
  if (to === 'PARTIALLY_APPROVED') return confirmed !== null && confirmed > 0n && confirmed < claimed!;
  if (to === 'PAID') return confirmed !== null && received !== null && received > 0n && received <= confirmed;
  return true;
}

/** Customers may report on their own trip from confirmation on. */
export const customerReportableBookings = ['CONFIRMED', 'IN_PROGRESS', 'RETURN_PENDING_INSPECTION', 'COMPLETED'];

/**
 * A CRITICAL report or a vehicle reported as not drivable stops new bookings at once.
 * Customers trigger this only while they physically hold or are returning the car, so a
 * report on a past or future trip cannot take a provider's vehicle offline by itself.
 */
export function shouldAutoLock(input: {role: string; severity: string; drivable: string; bookingStatus: string | null}) {
  if (input.severity !== 'CRITICAL' && input.drivable !== 'NO') return false;
  return input.role !== 'CUSTOMER' || ['IN_PROGRESS', 'RETURN_PENDING_INSPECTION'].includes(input.bookingStatus ?? '');
}

export function needsEscalation(
  incident: {status: string; severity: string; createdAt: Date; escalatedAt: Date | null},
  ackMinutes: number | undefined,
  now: Date,
) {
  return ackMinutes !== undefined && incident.status === 'REPORTED' && incident.severity === 'CRITICAL' &&
    incident.escalatedAt === null && now.getTime() - incident.createdAt.getTime() >= ackMinutes * 60_000;
}

// ---- Evidence ----

const customerKinds: readonly EvidenceKind[] = ['VEHICLE_PHOTO', 'DAMAGE_PHOTO', 'REPAIR_ESTIMATE', 'REPAIR_INVOICE'];
const readableKinds: Record<IncidentRole, readonly EvidenceKind[]> = {
  CUSTOMER: customerKinds,
  PROVIDER: [...customerKinds, 'INSURANCE_DOCUMENT'],
  STAFF: caseEvidenceKinds,
  FINANCE: ['REPAIR_ESTIMATE', 'REPAIR_INVOICE'],
  INTERNAL_CONTROL: [],
};

/** Uploaders always read back their own files, except Internal Control, which sees metadata only. */
export function canDownloadEvidence(role: IncidentRole, kind: string, isUploader: boolean) {
  if (role === 'INTERNAL_CONTROL') return false;
  return isUploader || readableKinds[role].includes(kind as EvidenceKind);
}
export function canUploadEvidence(role: IncidentRole, status: string) {
  return ['CUSTOMER', 'PROVIDER', 'STAFF'].includes(role) && !['CLOSED', 'CANCELLED'].includes(status);
}
/** Only these kinds may be copied into a deduction file, which the customer can read. */
export const deductionShareableKinds: readonly string[] = customerKinds;

// ---- Insurance policy ----

export function effectivePolicyStatus(status: string, expirationDate: Date, today: string) {
  return status === 'VERIFIED' && expirationDate.toISOString().slice(0, 10) < today ? 'EXPIRED' : status;
}
/** Date comparison only. It never says that a loss is covered. */
export function policyPeriodContains(policy: {effectiveDate: Date; expirationDate: Date}, localDate: string | null) {
  if (!localDate) return null;
  return policy.effectiveDate.toISOString().slice(0, 10) <= localDate && localDate <= policy.expirationDate.toISOString().slice(0, 10);
}
export function vietnamDate(at: Date) {
  return new Date(at.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

// ---- Recovery reconciliation ----

export type RecoveryInput = {
  costs: readonly {id: string; kind: string; amount: bigint; supersedesId: string | null}[];
  deductions: readonly {id: string; status: string; proposedAmount: bigint; approvedAmount: bigint | null}[];
  claims: readonly {status: string; confirmedAmount: bigint | null; receivedAmount: bigint | null}[];
};

/** Counts each source once so one loss cannot be compensated twice. Amounts are case records, not receivables or revenue. */
export function reconcileRecovery(input: RecoveryInput) {
  const replaced = new Set(input.costs.map((row) => row.supersedesId));
  const active = input.costs.filter((row) => !replaced.has(row.id));
  const sum = (kinds: readonly string[]) =>
    active.reduce((total, row) => (kinds.includes(row.kind) ? total + row.amount : total), 0n);
  const invoices = sum(['REPAIR_INVOICE']);
  const estimates = sum(['REPAIR_ESTIMATE']);
  const others = sum(['TOWING', 'OTHER_COST']);
  const documentedLoss = (invoices > 0n ? invoices : estimates) + others;

  let depositFinal = 0n;
  let depositPending = 0n;
  for (const row of input.deductions) {
    if (row.status === 'REJECTED') continue;
    if (row.status === 'FINALIZED') depositFinal += row.approvedAmount ?? 0n;
    else depositPending += row.approvedAmount ?? row.proposedAmount;
  }
  let insuranceReceived = 0n;
  let insurancePending = 0n;
  for (const row of input.claims) {
    if (row.receivedAmount !== null) insuranceReceived += row.receivedAmount;
    else if (['APPROVED', 'PARTIALLY_APPROVED'].includes(row.status)) insurancePending += row.confirmedAmount ?? 0n;
  }
  const customerPayments = sum(['CUSTOMER_PAYMENT']);
  const providerContributions = sum(['PROVIDER_CONTRIBUTION']);
  const recovered = depositFinal + insuranceReceived + customerPayments + providerContributions;
  const committed = recovered + depositPending + insurancePending;
  return {
    lossBasis: documentedLoss === 0n ? ('NONE' as const) : invoices > 0n || estimates === 0n ? ('DOCUMENTED' as const) : ('ESTIMATE' as const),
    documentedLoss, depositFinal, depositPending, insuranceReceived, insurancePending, customerPayments, providerContributions,
    recovered, committed,
    remaining: committed >= documentedLoss ? 0n : documentedLoss - committed,
    overRecovered: recovered > documentedLoss,
    overCommitted: committed > documentedLoss,
  };
}

// ---- Masking for Internal Control ----

export function maskFreeText(value: string | null) {
  return value === null ? null : value
    .replace(/[^\s@]+@[\w-]+(?:\.[\w-]+)+/g, '***@***')
    .replace(/\+?\d(?:[\s.-]?\d){5,}/g, '******');
}
