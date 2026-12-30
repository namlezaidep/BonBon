// Values accepted by the incident API. tests/unit/incident-management.test.mjs compares them with apps/api/src/incidents/incident-state.ts.
export const incidentCategories = ['TRAFFIC_ACCIDENT', 'VEHICLE_COLLISION', 'VEHICLE_DAMAGE', 'MECHANICAL_FAILURE', 'TIRE_OR_WHEEL_ISSUE', 'THEFT_OR_LOSS', 'DOCUMENT_OR_ACCESSORY_ISSUE', 'SAFETY_ISSUE', 'OTHER'] as const;
export const severities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const incidentStatuses = ['REPORTED', 'ACKNOWLEDGED', 'TRIAGED', 'INVESTIGATING', 'WAITING_FOR_EVIDENCE', 'WAITING_FOR_PROVIDER', 'WAITING_FOR_CUSTOMER', 'INSURANCE_REVIEW', 'RESOLUTION_PENDING', 'RESOLVED', 'CLOSED', 'REOPENED', 'CANCELLED'] as const;
export const triState = ['YES', 'NO', 'UNKNOWN'] as const;
export const injuryStatuses = ['NONE_REPORTED', 'REPORTED', 'UNKNOWN'] as const;
export const operationalStates = ['UNDER_INSPECTION', 'TEMPORARILY_UNAVAILABLE', 'REPAIRING', 'SAFETY_REVIEW_REQUIRED'] as const;
export const responsibilityStatuses = ['NOT_ASSESSED', 'UNDER_REVIEW', 'DETERMINED_BY_AUTHORIZED_PARTY', 'DISPUTED'] as const;
export const decisionSources = ['INSURANCE_PROVIDER', 'COMPETENT_AUTHORITY', 'PARTY_AGREEMENT', 'BONBON_CASE_CLOSURE'] as const;
export const insuranceTypes = ['MANDATORY_LIABILITY', 'VOLUNTARY_MOTOR', 'OTHER'] as const;
export const claimStatuses = ['DRAFT', 'READY_TO_SUBMIT', 'SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'PAID', 'CLOSED', 'CANCELLED'] as const;
export const caseEvidenceKinds = ['VEHICLE_PHOTO', 'DAMAGE_PHOTO', 'POLICE_REPORT', 'INSURANCE_DOCUMENT', 'REPAIR_ESTIMATE', 'REPAIR_INVOICE', 'WITNESS_STATEMENT', 'OTHER_DOCUMENT'] as const;
export const costKinds = ['REPAIR_ESTIMATE', 'REPAIR_INVOICE', 'TOWING', 'OTHER_COST'] as const;
export const recoveryKinds = ['CUSTOMER_PAYMENT', 'PROVIDER_CONTRIBUTION'] as const;
export const shareableKinds: readonly string[] = ['VEHICLE_PHOTO', 'DAMAGE_PHOTO', 'REPAIR_ESTIMATE', 'REPAIR_INVOICE'];
