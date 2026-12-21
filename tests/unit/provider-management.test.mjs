import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessVehicleIdentityMatch,
  BUSINESS_POSITIONS,
  canAssignPosition,
  canPositionPerform,
  canTransitionVerification,
  normalizeBranchCode,
  normalizeEngineNumber,
  normalizePlate,
  normalizeTaxCode,
  normalizeVin,
} from '../../packages/shared/dist/index.js';

test('exact 5 fixed B2C positions per B1.9', () => {
  assert.deepEqual(BUSINESS_POSITIONS, [
    'OWNER',
    'MANAGER',
    'VEHICLE_MANAGER',
    'BOOKING_STAFF',
    'HANDOVER_STAFF',
  ]);
});

test('VEHICLE_MANAGER cannot create or submit new vehicles (B1.11)', () => {
  assert.equal(canPositionPerform('VEHICLE_MANAGER', 'vehicle:create_or_submit'), false);
  assert.equal(canPositionPerform('VEHICLE_MANAGER', 'vehicle:update_existing'), true);
  assert.equal(canPositionPerform('VEHICLE_MANAGER', 'vehicle:track_status'), true);
  assert.equal(canPositionPerform('VEHICLE_MANAGER', 'vehicle:allocate'), true);
  assert.equal(canPositionPerform('VEHICLE_MANAGER', 'vehicle:transfer_branch'), false);
});

test('OWNER and MANAGER can create/submit vehicles and transfer between branches (B1.13)', () => {
  for (const pos of ['OWNER', 'MANAGER']) {
    assert.equal(canPositionPerform(pos, 'vehicle:create_or_submit'), true);
    assert.equal(canPositionPerform(pos, 'vehicle:transfer_branch'), true);
    assert.equal(canPositionPerform(pos, 'branch:manage'), true);
  }
});

test('BOOKING_STAFF and HANDOVER_STAFF cannot modify finance or approve refunds', () => {
  for (const pos of ['BOOKING_STAFF', 'HANDOVER_STAFF']) {
    assert.equal(canPositionPerform(pos, 'finance:modify'), false);
    assert.equal(canPositionPerform(pos, 'refund:approve'), false);
    assert.equal(canPositionPerform(pos, 'vehicle:create_or_submit'), false);
    assert.equal(canPositionPerform(pos, 'employee:manage_branch'), false);
  }
  assert.equal(canPositionPerform('BOOKING_STAFF', 'booking:process'), true);
  assert.equal(canPositionPerform('HANDOVER_STAFF', 'handover:record'), true);
});

test('MANAGER cannot assign OWNER or MANAGER positions', () => {
  assert.equal(canAssignPosition(false, 'MANAGER', 'OWNER'), false);
  assert.equal(canAssignPosition(false, 'MANAGER', 'MANAGER'), false);
  assert.equal(canAssignPosition(false, 'MANAGER', 'VEHICLE_MANAGER'), true);
  assert.equal(canAssignPosition(false, 'MANAGER', 'BOOKING_STAFF'), true);
  assert.equal(canAssignPosition(false, 'MANAGER', 'HANDOVER_STAFF'), true);
  assert.equal(canAssignPosition(false, 'VEHICLE_MANAGER', 'BOOKING_STAFF'), false);
  assert.equal(canAssignPosition(true, null, 'MANAGER'), true);
});

test('verification state transitions disallow skipping or reviving terminal states', () => {
  assert.equal(canTransitionVerification('DRAFT', 'PENDING'), true);
  assert.equal(canTransitionVerification('DRAFT', 'APPROVED'), false);
  assert.equal(canTransitionVerification('PENDING', 'UNDER_REVIEW'), true);
  assert.equal(canTransitionVerification('PENDING', 'APPROVED'), true);
  assert.equal(canTransitionVerification('PENDING', 'NEEDS_RESUBMISSION'), true);
  assert.equal(canTransitionVerification('UNDER_REVIEW', 'REJECTED'), true);
  assert.equal(canTransitionVerification('REJECTED', 'APPROVED'), false);
  assert.equal(canTransitionVerification('NEEDS_RESUBMISSION', 'APPROVED'), false);
  assert.equal(canTransitionVerification('APPROVED', 'REVOKED'), true);
});

test('provider and vehicle normalizers validate formats cleanly', () => {
  assert.equal(normalizeTaxCode(' 0312 345 678 '), '0312345678');
  assert.throws(() => normalizeTaxCode('12'));
  assert.equal(normalizeBranchCode(' cn q1 '), 'CN-Q1');
  assert.equal(normalizeVin('rlhfe-1520ny 000001'), 'RLHFE1520NY000001');
  assert.throws(() => normalizeVin('BAD'));
  assert.equal(normalizeEngineNumber('l15z-123456'), 'L15Z123456');
  assert.equal(normalizePlate('51a-123.45'), '51A12345');
});

test('vehicle identity match never auto-deduplicates on plate alone (B1.18)', () => {
  assert.equal(
    assessVehicleIdentityMatch({vin: 'RLHFE1520NY000001', plate: '51A12345'}, {vin: 'RLHFE1520NY000001', plate: '51A99999'}),
    'EXACT_VIN_MATCH',
  );
  assert.equal(
    assessVehicleIdentityMatch({engineNo: 'ENG12345', plate: '51A12345'}, {engineNo: 'ENG12345', plate: '51A12345'}),
    'ENGINE_MATCH_REVIEW',
  );
  assert.equal(
    assessVehicleIdentityMatch({vin: 'RLHFE1520NY000001', plate: '51A12345'}, {vin: 'RLHFE1520NY000002', plate: '51A12345'}),
    'PLATE_ONLY_NEEDS_MANUAL_REVIEW',
  );
  assert.equal(
    assessVehicleIdentityMatch({plate: '51A12345'}, {plate: '51B67890'}),
    'NO_MATCH',
  );
});
