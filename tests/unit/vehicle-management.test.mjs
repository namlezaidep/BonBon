import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleReviewTransition, parseDailyPrice, transferCanProceed} from '../../apps/api/src/vehicles/vehicle-policy.ts';

test('requires an active review before approval and permits resubmission', () => {
 assert.equal(vehicleReviewTransition('PENDING_REVIEW','APPROVE'), null);
 assert.equal(vehicleReviewTransition('PENDING_REVIEW','START'), 'UNDER_REVIEW');
 assert.equal(vehicleReviewTransition('UNDER_REVIEW','REQUEST_CHANGES'), 'NEEDS_RESUBMISSION');
 assert.equal(vehicleReviewTransition('NEEDS_RESUBMISSION','SUBMIT'), 'PENDING_REVIEW');
 assert.equal(vehicleReviewTransition('UNDER_REVIEW','APPROVE'), 'APPROVED');
});
test('daily price is an exact positive integer of VND', () => {
 assert.equal(parseDailyPrice('9007199254740993'), 9007199254740993n);
 for (const input of ['0', '-1', '1.25', '1e6', 'NaN']) assert.throws(() => parseDailyPrice(input));
});
test('transfer requires positive evidence of no obligations', () => {
 assert.equal(transferCanProceed('UNKNOWN'), false);
 assert.equal(transferCanProceed('ACTIVE'), false);
 assert.equal(transferCanProceed('CLEAR'), true);
});
