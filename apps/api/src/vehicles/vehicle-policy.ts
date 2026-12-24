const workflow: Record<string, Record<string, string>> = {
  DRAFT: {SUBMIT:'PENDING_REVIEW'},
  NEEDS_RESUBMISSION: {SUBMIT:'PENDING_REVIEW'},
  REJECTED: {SUBMIT:'PENDING_REVIEW'},
  PENDING_REVIEW: {START:'UNDER_REVIEW'},
  UNDER_REVIEW: {APPROVE:'APPROVED', REQUEST_CHANGES:'NEEDS_RESUBMISSION', REJECT:'REJECTED'},
};

export const reviewActions = ['START','APPROVE','REQUEST_CHANGES','REJECT','NOTE'] as const;
export function vehicleReviewTransition(state:string, action:string):string|null {
  return Object.hasOwn(workflow,state) && Object.hasOwn(workflow[state],action) ? workflow[state][action] : null;
}

export function parseDailyPrice(value:string) {
  if (!/^[1-9]\d{0,19}$/.test(value)) throw new RangeError('Require positive integer VND representable as numeric(20,0)');
  return BigInt(value);
}

export type ObligationStatus = 'UNKNOWN'|'ACTIVE'|'CLEAR';
export function transferCanProceed(result:ObligationStatus) {
  return result==='CLEAR';
}
