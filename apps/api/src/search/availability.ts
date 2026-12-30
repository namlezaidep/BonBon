export type RentalWindow = {start: Date; end: Date};
export type Occupancy = {
  vehicleId: string;
  start: Date;
  end: Date;
  status: string;
  releasedAt: Date | null;
};
export type ScheduleSnapshot = {complete: boolean; records: readonly Occupancy[]};
export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';

export interface ScheduleReader {
  read(vehicleIds: readonly string[], window: RentalWindow): Promise<ScheduleSnapshot>;
}

export const RENTAL_SCHEDULE = Symbol('RENTAL_SCHEDULE');
export const unavailableSchedule: ScheduleReader = {
  async read() {
    return {complete: false, records: []};
  },
};

const localDate = /^[1-9]\d{3}-\d{2}-\d{2}$/;

function localMidnight(value: string) {
  if (!localDate.test(value)) throw new RangeError('Invalid local date');
  const utc = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Invalid calendar date');
  }
  return new Date(value + 'T00:00:00+07:00');
}

export function rentalWindow(startDate: string, endDate: string): RentalWindow {
  const start = localMidnight(startDate);
  const end = localMidnight(endDate);
  if (end <= start) throw new RangeError('Return must follow pickup');
  return {start, end};
}

const holdingStates = new Set(['APPROVED_AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS']);
const nonHoldingStates = new Set(['REQUESTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'RETURNED_PENDING_SETTLEMENT', 'COMPLETED']);

export function availabilityFor(vehicleIds: readonly string[], window: RentalWindow, snapshot: ScheduleSnapshot) {
  const status = new Map<string, AvailabilityStatus>(
    vehicleIds.map(id => [id, snapshot.complete ? 'AVAILABLE' : 'UNKNOWN']),
  );
  for (const record of snapshot.records) {
    if (!status.has(record.vehicleId) || record.releasedAt !== null || nonHoldingStates.has(record.status)) continue;
    if (!(record.start < window.end && window.start < record.end)) continue;
    if (holdingStates.has(record.status)) status.set(record.vehicleId, 'UNAVAILABLE');
    else if (status.get(record.vehicleId) !== 'UNAVAILABLE') status.set(record.vehicleId, 'UNKNOWN');
  }
  return status;
}
