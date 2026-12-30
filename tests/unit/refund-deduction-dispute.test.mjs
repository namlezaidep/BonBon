import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  assertRefundWithinCeiling,
  canAutoExecuteRefundPolicy,
  canTransitionRefund,
  computeRefundableRemaining,
  refundStatuses,
} from '../../apps/api/src/refunds/refund-state.ts';
import {
  canAutoFinalizeNoDispute,
  canTransitionDeduction,
  computeDisputeDeadline,
  computeSlaDueAt,
  evaluateDisputeEscalation,
  maskSensitiveId,
  validateDeductionAmount,
} from '../../apps/api/src/deposit-deductions/deduction-dispute-state.ts';
import {nextEmailRetryPlan} from '../../apps/api/src/notifications/notification-policy.ts';

test('refund ceiling prevents over-refunding and enforces exact VND integers', () => {
  const remaining = computeRefundableRemaining('4000000', ['1000000', '500000']);
  assert.equal(remaining, 2500000n);
  assert.equal(assertRefundWithinCeiling('2500000', remaining), 2500000n);
  assert.throws(() => assertRefundWithinCeiling('2500001', remaining), /REFUND_EXCEEDS_COLLECTED/);
  assert.throws(() => assertRefundWithinCeiling('0', remaining), /INVALID_REFUND_AMOUNT/);
});

test('refund state machine protects terminal states and unapproved policies cannot auto-run', () => {
  assert.equal(canTransitionRefund('REQUESTED', 'PENDING_REVIEW'), true);
  assert.equal(canTransitionRefund('APPROVED', 'PROCESSING'), true);
  assert.equal(canTransitionRefund('PROCESSING', 'REQUIRES_RECONCILIATION'), true);
  assert.equal(canTransitionRefund('REQUIRES_RECONCILIATION', 'SUCCEEDED'), true);
  for (const target of refundStatuses) {
    assert.equal(canTransitionRefund('SUCCEEDED', target), false);
    assert.equal(canTransitionRefund('REJECTED', target), false);
    assert.equal(canTransitionRefund('FAILED', target), false);
    assert.equal(canTransitionRefund('CANCELLED', target), false);
  }
  assert.equal(canAutoExecuteRefundPolicy({status: 'ACTIVE', approvalStatus: 'APPROVED'}), true);
  assert.equal(canAutoExecuteRefundPolicy({status: 'ACTIVE', approvalStatus: 'OWNER_APPROVAL_REQUIRED'}), false);
  assert.equal(canAutoExecuteRefundPolicy({status: 'DRAFT', approvalStatus: 'APPROVED'}), false);
});

test('deduction caps amount and requires confirmed delivery before finalizing', () => {
  assert.equal(validateDeductionAmount('500000', '3000000'), 500000n);
  assert.throws(() => validateDeductionAmount('3000001', '3000000'), /DEDUCTION_EXCEEDS_DEPOSIT/);
  assert.throws(() => validateDeductionAmount('0', '3000000'), /INVALID_DEDUCTION_AMOUNT/);
  assert.equal(canTransitionDeduction('FINALIZED', 'DISPUTED'), false);

  const t0 = new Date('2030-01-01T00:00:00.000Z');
  const deadline = computeDisputeDeadline(t0);
  assert.equal(deadline.toISOString(), '2030-01-02T00:00:00.000Z');

  // Without delivery proof -> MUST NOT auto-finalize even after 48h!
  assert.equal(
    canAutoFinalizeNoDispute({
      status: 'APPROVED',
      notifiedAt: null,
      notificationDeliveryId: null,
      disputeDeadlineAt: deadline,
      now: new Date('2030-01-03T00:00:00.000Z'),
    }),
    false,
  );
  // With confirmed delivery proof after 24h -> allowed
  assert.equal(
    canAutoFinalizeNoDispute({
      status: 'APPROVED',
      notifiedAt: t0,
      notificationDeliveryId: '00000000-0000-0000-0000-000000000001',
      disputeDeadlineAt: deadline,
      now: new Date('2030-01-02T00:00:01.000Z'),
    }),
    true,
  );
});

test('dispute SLA escalates 48h -> +24h -> +24h -> SERIOUSLY_OVERDUE and email retries +5/+10/+15m', () => {
  const start = new Date('2030-02-01T00:00:00.000Z');
  const due1 = computeSlaDueAt(start, 1);
  assert.equal(due1.toISOString(), '2030-02-03T00:00:00.000Z'); // 48h

  assert.equal(
    evaluateDisputeEscalation({status: 'OPEN', escalationLevel: 1, currentSlaDueAt: due1, now: new Date('2030-02-02T23:59:59Z')}).action,
    'NONE',
  );
  const esc2 = evaluateDisputeEscalation({status: 'OPEN', escalationLevel: 1, currentSlaDueAt: due1, now: due1});
  assert.equal(esc2.action, 'ESCALATE');
  assert.equal(esc2.nextLevel, 2);
  assert.equal(esc2.slaHours, 24);

  const esc3 = evaluateDisputeEscalation({status: 'ESCALATED', escalationLevel: 2, currentSlaDueAt: esc2.dueAt, now: esc2.dueAt});
  assert.equal(esc3.action, 'ESCALATE');
  assert.equal(esc3.nextLevel, 3);
  assert.equal(esc3.roleTier, 'EXECUTIVE');

  const overdue = evaluateDisputeEscalation({status: 'ESCALATED', escalationLevel: 3, currentSlaDueAt: esc3.dueAt, now: esc3.dueAt});
  assert.equal(overdue.action, 'MARK_SERIOUSLY_OVERDUE');

  // Email retry schedule B1.57-B1.62
  const r1 = nextEmailRetryPlan(1, start);
  assert.equal(r1.nextRetryAt.toISOString(), '2030-02-01T00:05:00.000Z');
  const r2 = nextEmailRetryPlan(2, start);
  assert.equal(r2.nextRetryAt.toISOString(), '2030-02-01T00:10:00.000Z');
  const r3 = nextEmailRetryPlan(3, start);
  assert.equal(r3.nextRetryAt.toISOString(), '2030-02-01T00:15:00.000Z');
  const r4 = nextEmailRetryPlan(4, start);
  assert.equal(r4.exhausted, true);
  assert.equal(r4.nextStatus, 'FAILED');

  assert.equal(maskSensitiveId('012345678912'), '********8912');
});
