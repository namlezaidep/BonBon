export const ROLES = ['CUSTOMER','INDIVIDUAL_HOST','BUSINESS_OWNER','BUSINESS_STAFF','STAFF','ADMIN','FINANCE'] as const;
export type Role = typeof ROLES[number];
export interface HealthResult { status: 'ok' | 'unavailable'; database?: 'up' | 'down' }
export type Contact = {kind:'EMAIL'|'PHONE'; normalized:string};
export function normalizeContact(raw: string): Contact {
  const value = raw.trim();
  if (value.length > 254) throw new Error('INVALID_CONTACT');
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return {kind:'EMAIL',normalized:value.toLowerCase()};
  // VN mobile and international E.164; no inferred invalid numbers
  const compact=value.replace(/[ .()-]/g,'');
  const e164=/^0[1-9]\d{8}$/.test(compact)?'+84'+compact.slice(1):compact;
  if (/^\+[1-9]\d{7,14}$/.test(e164)) return {kind:'PHONE',normalized:e164};
  throw new Error('INVALID_CONTACT');
}
export function allowScopedRead(actor: {accountId:string;active:boolean;memberships:readonly {providerId:string;branchId:string;active:boolean}[]}, resource:{ownerAccountId:string;providerId?:string;branchId?:string}):boolean {
  if (!actor.active) return false;
  if(actor.accountId===resource.ownerAccountId) return true;
  return Boolean(resource.providerId && resource.branchId && actor.memberships.some(m => m.active && m.providerId===resource.providerId && m.branchId===resource.branchId));
}
// Pure policy helper, not live notifications. Caller must lock delivery row and use server UTC.
export type CallAttempt = {at:number;actorId:string;outcome:'REACHED'|'NO_ANSWER'|'FAILED'};
export function phoneCallGate(attempts:readonly CallAttempt[], now:number): 'ALLOW'|'REACHED'|'TOO_SOON'|'UNREACHABLE' {
  if (!Number.isFinite(now) || attempts.some((a,i)=>!Number.isFinite(a.at)||a.at>now||(i>0&&a.at<attempts[i-1].at))) throw new Error('INVALID_ATTEMPTS');
  if(attempts.some(a=>a.outcome==='REACHED')) return 'REACHED';
  if(attempts.length>=3) return 'UNREACHABLE';
  if(attempts.length && now-attempts[0].at>24*3600000) return 'UNREACHABLE';
  if(attempts.length && now-attempts[attempts.length-1].at<2*3600000) return 'TOO_SOON';
  return 'ALLOW';
}
export function assertBonbonDevDatabase(raw:string): URL {
  const url=new URL(raw);
  if (!['postgresql:','postgres:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.port!=='55432' || !['/bonbon_dev','/bonbon_test'].includes(url.pathname) || [...url.searchParams.keys()].some(k=>k!=='schema') || url.searchParams.getAll('schema').some(s=>s!=='public')) throw new Error('BONBON_LOCAL_DB_ONLY');
  if (url.username!=='bonbon_dev') throw new Error('BONBON_DEV_USER_ONLY');
  return url;
}
export function isStrongLocalSecret(secret:string|undefined):boolean {
  return Boolean(secret && secret.length>=32 && !secret.startsWith('REPLACE_'));
}

// --- Prompt 04: Provider, C2C Host, B2C Business, Branch, Employee, Ownership ---

export const PROVIDER_TYPES = ['C2C', 'B2C'] as const;
export type ProviderType = typeof PROVIDER_TYPES[number];

export const PROVIDER_STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'SUSPENDED'] as const;
export type ProviderStatus = typeof PROVIDER_STATUSES[number];

export const VERIFICATION_STATUSES = ['DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED'] as const;
export type VerificationStatus = typeof VERIFICATION_STATUSES[number];

export const BRANCH_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type BranchStatus = typeof BRANCH_STATUSES[number];

export const EMPLOYEE_STATUSES = ['ACTIVE', 'SUSPENDED', 'REVOKED'] as const;
export type EmployeeStatus = typeof EMPLOYEE_STATUSES[number];

export const INVITATION_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED'] as const;
export type InvitationStatus = typeof INVITATION_STATUSES[number];

// Exact 5 fixed B2C positions per B1.9 (no custom roles).
export const BUSINESS_POSITIONS = ['OWNER', 'MANAGER', 'VEHICLE_MANAGER', 'BOOKING_STAFF', 'HANDOVER_STAFF'] as const;
export type BusinessPosition = typeof BUSINESS_POSITIONS[number];

export const HOST_DOCUMENT_KINDS = [
  'IDENTITY_VERIFICATION_REF',
  'VEHICLE_REGISTRATION_REF',
  'OWNERSHIP_OR_RIGHT_TO_RENT_REF',
  'SUPPORTING_EVIDENCE_REF',
] as const;
export type HostDocumentKind = typeof HOST_DOCUMENT_KINDS[number];

export const BUSINESS_DOCUMENT_KINDS = [
  'BUSINESS_REGISTRATION_REF',
  'LEGAL_REPRESENTATIVE_REF',
  'BUSINESS_RIGHT_TO_OPERATE_REF',
  'VEHICLE_EXPLOITATION_RIGHT_REF',
  'SUPPORTING_EVIDENCE_REF',
] as const;
export type BusinessDocumentKind = typeof BUSINESS_DOCUMENT_KINDS[number];

export const OWNERSHIP_RELATION_TYPES = [
  'SOLE_OWNER',
  'CO_OWNER',
  'AUTHORIZED_OPERATOR',
  'LEASED_FROM_THIRD_PARTY',
  'CONSIGNED',
] as const;
export type OwnershipRelationType = typeof OWNERSHIP_RELATION_TYPES[number];

export const OWNERSHIP_DOCUMENT_KINDS = [
  'REGISTRATION_CERT_REF',
  'AUTHORIZATION_LETTER_REF',
  'LEASE_AGREEMENT_REF',
  'CO_OWNER_CONSENT_REF',
  'OTHER_EVIDENCE_REF',
] as const;
export type OwnershipDocumentKind = typeof OWNERSHIP_DOCUMENT_KINDS[number];

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export type AllowedEvidenceMimeType = typeof ALLOWED_EVIDENCE_MIME_TYPES[number];

export const MAX_EVIDENCE_SIZE_BYTES = 10 * 1024 * 1024;

export type BusinessCapability =
  | 'business:read'
  | 'business:update'
  | 'business:manage_owners'
  | 'branch:read'
  | 'branch:manage'
  | 'employee:read'
  | 'employee:manage_business'
  | 'employee:manage_branch'
  | 'employee:grant_owner'
  | 'vehicle:read'
  | 'vehicle:create_or_submit'
  | 'vehicle:update_existing'
  | 'vehicle:manage_price'
  | 'vehicle:manage_policy'
  | 'vehicle:track_status'
  | 'vehicle:allocate'
  | 'vehicle:transfer_branch'
  | 'booking:read'
  | 'booking:process'
  | 'handover:read'
  | 'handover:record'
  | 'incident:report'
  | 'incident:read'
  | 'incident:manage'
  | 'insurance:manage'
  | 'finance:modify'
  | 'refund:approve';

// Fixed capability matrix per B1.9, B1.11, B1.12, B1.13.
export const BUSINESS_POSITION_CAPABILITIES: Record<BusinessPosition, readonly BusinessCapability[]> = {
  OWNER: [
    'business:read', 'business:update', 'business:manage_owners',
    'branch:read', 'branch:manage',
    'employee:read', 'employee:manage_business', 'employee:manage_branch', 'employee:grant_owner',
    'vehicle:read', 'vehicle:create_or_submit', 'vehicle:update_existing', 'vehicle:track_status', 'vehicle:allocate', 'vehicle:transfer_branch',
    'vehicle:manage_price', 'vehicle:manage_policy',
    'booking:read', 'booking:process',
    'handover:read', 'handover:record',
    'incident:report', 'incident:read', 'incident:manage', 'insurance:manage',
  ],
  MANAGER: [
    'business:read',
    'branch:read', 'branch:manage',
    'employee:read', 'employee:manage_branch',
    'vehicle:read', 'vehicle:create_or_submit', 'vehicle:update_existing', 'vehicle:track_status', 'vehicle:allocate', 'vehicle:transfer_branch',
    'vehicle:manage_price', 'vehicle:manage_policy',
    'booking:read', 'booking:process',
    'handover:read', 'handover:record',
    'incident:report', 'incident:read', 'incident:manage', 'insurance:manage',
  ],
  // Per B1.11: VEHICLE_MANAGER CANNOT create or submit new vehicles for approval.
  VEHICLE_MANAGER: [
    'business:read',
    'branch:read',
    'vehicle:read', 'vehicle:update_existing', 'vehicle:track_status', 'vehicle:allocate',
    'incident:report', 'incident:read',
  ],
  // BOOKING_STAFF cannot modify financial data or approve refunds.
  BOOKING_STAFF: [
    'business:read',
    'branch:read',
    'vehicle:read',
    'booking:read', 'booking:process',
  ],
  // HANDOVER_STAFF cannot modify pricing/financial data or approve refunds.
  HANDOVER_STAFF: [
    'business:read',
    'branch:read',
    'vehicle:read',
    'handover:read', 'handover:record',
    // Reports only; reads back their own reports, never decides compensation.
    'incident:report',
  ],
};

export function canPositionPerform(position: BusinessPosition, capability: BusinessCapability): boolean {
  return BUSINESS_POSITION_CAPABILITIES[position]?.includes(capability) ?? false;
}

const MANAGER_ASSIGNABLE_POSITIONS: readonly BusinessPosition[] = ['VEHICLE_MANAGER', 'BOOKING_STAFF', 'HANDOVER_STAFF'];

export function canAssignPosition(actorIsOwner: boolean, actorPosition: BusinessPosition | null, targetPosition: BusinessPosition): boolean {
  if (actorIsOwner) return true;
  if (actorPosition === 'MANAGER') {
    // MANAGER cannot grant OWNER or promote to/above own authority (MANAGER).
    return MANAGER_ASSIGNABLE_POSITIONS.includes(targetPosition);
  }
  return false;
}

const VERIFICATION_TRANSITIONS: Record<VerificationStatus, readonly VerificationStatus[]> = {
  DRAFT: ['PENDING'],
  PENDING: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION'],
  APPROVED: ['REVOKED'],
  REJECTED: [],
  NEEDS_RESUBMISSION: [],
  REVOKED: [],
};

export function canTransitionVerification(from: VerificationStatus, to: VerificationStatus): boolean {
  return VERIFICATION_TRANSITIONS[from]?.includes(to) ?? false;
}

export function normalizeTaxCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[0-9A-Z-]{8,20}$/.test(cleaned)) throw new Error('INVALID_TAX_CODE');
  return cleaned;
}

export function normalizeBranchCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '-');
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(cleaned)) throw new Error('INVALID_BRANCH_CODE');
  return cleaned;
}

export function normalizeVin(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  // Standard ISO 3779 VIN length 11-17 alphanumeric (excluding I, O, Q for 17-char VINs)
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/.test(cleaned)) throw new Error('INVALID_VIN');
  return cleaned;
}

export function normalizeEngineNumber(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  if (!/^[A-Z0-9]{5,30}$/.test(cleaned)) throw new Error('INVALID_ENGINE_NUMBER');
  return cleaned;
}

export function normalizePlate(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[\s.-]+/g, '');
  if (!/^[A-Z0-9]{5,15}$/.test(cleaned)) throw new Error('INVALID_PLATE');
  return cleaned;
}

export type VehicleIdentityDescriptor = {
  vin?: string | null;
  engineNo?: string | null;
  plate?: string | null;
};

export type VehicleIdentityMatchOutcome =
  | 'EXACT_VIN_MATCH'
  | 'ENGINE_MATCH_REVIEW'
  | 'PLATE_ONLY_NEEDS_MANUAL_REVIEW'
  | 'NO_MATCH';

// Per B1.18: never rely solely on license plate to determine duplicate physical vehicles.
export function assessVehicleIdentityMatch(
  left: VehicleIdentityDescriptor,
  right: VehicleIdentityDescriptor,
): VehicleIdentityMatchOutcome {
  if (left.vin && right.vin && left.vin === right.vin) return 'EXACT_VIN_MATCH';
  if (left.engineNo && right.engineNo && left.engineNo === right.engineNo) return 'ENGINE_MATCH_REVIEW';
  if (left.plate && right.plate && left.plate === right.plate) return 'PLATE_ONLY_NEEDS_MANUAL_REVIEW';
  return 'NO_MATCH';
}
