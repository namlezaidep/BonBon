import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  hashContractSnapshot,
  compareHandoverAndReturn,
} from '../../apps/api/src/rentals/rental-state.ts';
import {bookingTransition, bookingStates} from '../../apps/api/src/bookings/booking-state.ts';

test('hashContractSnapshot is canonical regardless of object key order', () => {
  const h1 = hashContractSnapshot({b: 2, a: 1, nested: {y: 'hi', x: [1, 2]}});
  const h2 = hashContractSnapshot({nested: {x: [1, 2], y: 'hi'}, a: 1, b: 2});
  const h3 = hashContractSnapshot({nested: {x: [1, 3], y: 'hi'}, a: 1, b: 2});
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.length, 64);
});

test('compareHandoverAndReturn distinguishes pre-existing vs new damages and missing accessories', () => {
  const clean = compareHandoverAndReturn(
    {odometerKm: 1000, fuelOrBatteryPct: 80, damages: ['Scratch bumper'], accessories: ['Spare key', 'Jack']},
    {odometerKm: 1250, fuelOrBatteryPct: 75, damages: ['Scratch bumper'], accessories: ['Spare key', 'Jack']},
  );
  assert.equal(clean.odometerDeltaKm, 250);
  assert.equal(clean.fuelDeltaPct, -5);
  assert.deepEqual(clean.preExistingDamages, ['Scratch bumper']);
  assert.deepEqual(clean.newDamages, []);
  assert.deepEqual(clean.missingAccessories, []);
  assert.equal(clean.hasIssues, false);

  const damaged = compareHandoverAndReturn(
    {odometerKm: 1000, fuelOrBatteryPct: 80, damages: ['Scratch bumper'], accessories: ['Spare key', 'Jack']},
    {odometerKm: 990, fuelOrBatteryPct: 50, damages: ['Scratch bumper', 'Crack windshield'], accessories: ['Spare key']},
  );
  assert.equal(damaged.odometerDeltaKm, -10);
  assert.deepEqual(damaged.newDamages, ['Crack windshield']);
  assert.deepEqual(damaged.missingAccessories, ['Jack']);
  assert.equal(damaged.hasIssues, true);
});

test('bookingTransition enforces strict trip lifecycle order', () => {
  for (const state of bookingStates) {
    assert.equal(bookingTransition(state, 'START_TRIP'), state === 'CONFIRMED' ? 'IN_PROGRESS' : null);
    assert.equal(bookingTransition(state, 'MARK_RETURNED'), state === 'IN_PROGRESS' ? 'RETURN_PENDING_INSPECTION' : null);
    assert.equal(bookingTransition(state, 'COMPLETE_TRIP'), state === 'RETURN_PENDING_INSPECTION' ? 'COMPLETED' : null);
  }
});
