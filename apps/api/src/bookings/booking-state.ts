export const bookingStates = [
  'REQUESTED','APPROVED_AWAITING_PAYMENT','REJECTED','CANCELLED','EXPIRED','CONFIRMED','IN_PROGRESS','RETURN_PENDING_INSPECTION','COMPLETED',
] as const;

export const decisionStates = {
  APPROVE:'APPROVED_AWAITING_PAYMENT',REJECT:'REJECTED',CANCEL:'CANCELLED',
} as const;
export type BookingDecision = keyof typeof decisionStates;

export function bookingTransition(
  state: string,
  action: BookingDecision | 'EXPIRE' | 'CONFIRM_PAYMENT' | 'START_TRIP' | 'MARK_RETURNED' | 'COMPLETE_TRIP',
) {
  if (action==='EXPIRE') return state==='APPROVED_AWAITING_PAYMENT'?'EXPIRED':null;
  if (action==='CONFIRM_PAYMENT') return state==='APPROVED_AWAITING_PAYMENT'?'CONFIRMED':null;
  if (action==='START_TRIP') return state==='CONFIRMED'?'IN_PROGRESS':null;
  if (action==='MARK_RETURNED') return state==='IN_PROGRESS'?'RETURN_PENDING_INSPECTION':null;
  if (action==='COMPLETE_TRIP') return state==='RETURN_PENDING_INSPECTION'?'COMPLETED':null;
  return state==='REQUESTED'?decisionStates[action]:null;
}

