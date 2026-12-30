import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availabilityFor, rentalWindow, unavailableSchedule} from '../../apps/api/src/search/availability.ts';

const window = rentalWindow('2028-04-10', '2028-04-12');
const occupancy = (status, start, end, releasedAt = null) => ({
  vehicleId: 'v1', status, start: new Date(start), end: new Date(end), releasedAt,
});
const evaluate = (records, complete = true) => availabilityFor(['v1'], window, {complete, records}).get('v1');
const record = (status) => occupancy(status, '2028-04-09T20:00:00Z', '2028-04-10T20:00:00Z');

test('interprets ISO calendar dates as local midnight and rejects invalid dates', () => {
  assert.equal(window.start.toISOString(), '2028-04-09T17:00:00.000Z');
  assert.equal(window.end.toISOString(), '2028-04-11T17:00:00.000Z');
  assert.doesNotThrow(() => rentalWindow('2028-02-29', '2028-03-01'));
  for (const [start, end] of [['2027-02-29','2027-03-01'],['2028-04-12','2028-04-10'],
    ['2028-04-10','2028-04-10'], ['2028-04-10T00:00:00Z','2028-04-12']]) {
    assert.throws(() => rentalWindow(start, end), RangeError);
  }
});

test('confirmed, in-progress and effective approval overlap block lookup', () => {
  for (const status of ['APPROVED_AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS']) {
    assert.equal(evaluate([record(status)]), 'UNAVAILABLE');
  }
});

test('requested, cancelled, rejected, expired and released records do not hold', () => {
  const inactive = ['REQUESTED', 'CANCELLED', 'REJECTED', 'EXPIRED'].map(record);
  assert.equal(evaluate(inactive), 'AVAILABLE');
  assert.equal(evaluate([{...record('CONFIRMED'), releasedAt: new Date()}]), 'AVAILABLE');
});

test('both interval boundaries use half-open comparisons', () => {
  assert.equal(evaluate([occupancy('CONFIRMED', '2028-04-09T16:00:00Z', window.start)]), 'AVAILABLE');
  assert.equal(evaluate([occupancy('CONFIRMED', window.end, '2028-04-12T18:00:00Z')]), 'AVAILABLE');
  assert.equal(evaluate([occupancy('CONFIRMED', window.start, window.end)]), 'UNAVAILABLE');
  assert.equal(evaluate([occupancy('CONFIRMED', new Date(+window.end - 1), '2028-04-12T18:00:00Z')]), 'UNAVAILABLE');
});

test('missing and incomplete schedules never return an unproven available status', async () => {
  const snapshot = await unavailableSchedule.read(['v1'], window);
  assert.equal(availabilityFor(['v1'], window, snapshot).get('v1'), 'UNKNOWN');
  assert.equal(evaluate([record('CONFIRMED')], false), 'UNAVAILABLE');
  assert.equal(evaluate([record('CANCELLED')], false), 'UNKNOWN');
  assert.equal(evaluate([record('UNMAPPED_STATE')]), 'UNKNOWN');
  assert.equal(evaluate([record('CONFIRMED'), record('UNMAPPED_STATE')]), 'UNAVAILABLE');
});
