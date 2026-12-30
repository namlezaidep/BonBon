import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bookingTransition,bookingStates} from '../../apps/api/src/bookings/booking-state.ts';

test('request can be approved, refused or canceled without entering a confirmed state',()=>{
  assert.equal(bookingTransition('REQUESTED','APPROVE'),'APPROVED_AWAITING_PAYMENT');
  assert.equal(bookingTransition('REQUESTED','REJECT'),'REJECTED');
  assert.equal(bookingTransition('REQUESTED','CANCEL'),'CANCELLED');
});

test('only payment-pending bookings can expire or confirm payment and terminal requests cannot be revived',()=>{
  for (const state of bookingStates) {
    assert.equal(bookingTransition(state,'EXPIRE'),state==='APPROVED_AWAITING_PAYMENT'?'EXPIRED':null);
    assert.equal(bookingTransition(state,'CONFIRM_PAYMENT'),state==='APPROVED_AWAITING_PAYMENT'?'CONFIRMED':null);
    if(state!=='REQUESTED') for(const action of ['APPROVE','REJECT','CANCEL']) assert.equal(bookingTransition(state,action),null);
  }
});
