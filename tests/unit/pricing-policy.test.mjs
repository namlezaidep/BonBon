import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rentalWindow} from '../../apps/api/src/search/availability.ts';
import {rentalSubtotal} from '../../apps/api/src/pricing/quote-money.ts';
import {approvalRequirement,operationalClauses} from '../../apps/api/src/rental-policies/policy-rules.ts';
import {canPositionPerform} from '../../packages/shared/src/index.ts';

test('calendar-based quote uses exact VND integers beyond the safe JS integer range',()=>{
  const window=rentalWindow('2028-02-27','2028-03-01');
  assert.deepEqual(rentalSubtotal('9007199254740993',window),{
    numberOfDays:3,subtotal:'27021597764222979',currency:'VND',
  });
  assert.equal(rentalSubtotal('1',rentalWindow('2028-06-01','2028-07-01')).numberOfDays,30);
});

test('quote rejects invalid money, overflow and periods outside the MVP term',()=>{
  const window=rentalWindow('2028-04-10','2028-04-12');
  for(const value of ['0','-1','1.5','1e4','99999999999999999999','100000000000000000000']) {
    assert.throws(()=>rentalSubtotal(value,window),RangeError);
  }
  assert.throws(()=>rentalSubtotal('1',rentalWindow('2028-06-01','2028-07-02')),RangeError);
});

test('only enumerated operational content may activate',()=>{
  assert.equal(approvalRequirement('PICKUP',operationalClauses.PICKUP),null);
  assert.equal(approvalRequirement('PICKUP',operationalClauses.PICKUP+' Phí riêng.'),'OWNER_APPROVAL_REQUIRED');
  assert.equal(approvalRequirement('CANCELLATION','Mức phí đề xuất'),'OWNER_APPROVAL_REQUIRED');
  assert.equal(approvalRequirement('INSURANCE','Trách nhiệm đề xuất'),'LEGAL_REVIEW_REQUIRED');
});

test('price and policy write rights are distinct from editing existing vehicles',()=>{
  for(const capability of ['vehicle:manage_price','vehicle:manage_policy']) {
    assert.equal(canPositionPerform('OWNER',capability),true);
    assert.equal(canPositionPerform('MANAGER',capability),true);
    assert.equal(canPositionPerform('VEHICLE_MANAGER',capability),false);
    assert.equal(canPositionPerform('BOOKING_STAFF',capability),false);
    assert.equal(canPositionPerform('HANDOVER_STAFF',capability),false);
  }
});
