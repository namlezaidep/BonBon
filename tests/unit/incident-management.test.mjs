import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canPositionPerform} from '../../packages/shared/src/index.ts';
import {
  canDownloadEvidence, canTransitionClaim, canTransitionIncident, canUploadEvidence, caseEvidenceKinds, claimAmountsValid, claimNeedsDecisionEvidence,
  claimStatuses, deductionShareableKinds, effectivePolicyStatus, incidentStatuses, maskFreeText, needsEscalation, nextClaimStatuses,
  nextIncidentStatuses, policyPeriodContains, reconcileRecovery, shouldAutoLock, vietnamDate,
} from '../../apps/api/src/incidents/incident-state.ts';

const sql = readFileSync(new URL('../../apps/api/prisma/migrations/202612210013_incident_insurance/migration.sql', import.meta.url), 'utf8');

/** Parses the transition guard out of the migration so the TypeScript table and the trigger cannot drift apart. */
function sqlTransitions(fn, statuses) {
  const body = sql.slice(sql.indexOf(`FUNCTION ${fn}`)).split('AND NOT (')[1].split(') THEN RAISE')[0];
  const names = (text) => [...text.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  const table = Object.fromEntries(statuses.map((s) => [s, new Set()]));
  for (const clause of body.split(/\bOR OLD/)) {
    const [from, to] = clause.split('NEW.status');
    for (const a of names(from)) for (const b of names(to)) if (a !== b) table[a].add(b);
  }
  return table;
}

test('incident transitions match the database guard; triage and resolution cannot be skipped', () => {
  const guard = sqlTransitions('incident_guard_update', incidentStatuses);
  for (const from of incidentStatuses) assert.deepEqual([...nextIncidentStatuses(from)].sort(), [...guard[from]].sort(), from);
  assert.equal(canTransitionIncident('REPORTED', 'INVESTIGATING'), false);
  assert.equal(canTransitionIncident('INVESTIGATING', 'CLOSED'), false);
  assert.equal(canTransitionIncident('CLOSED', 'REOPENED'), true);
  assert.equal(canTransitionIncident('CANCELLED', 'REOPENED'), false);
  assert.equal(canTransitionIncident('UNKNOWN', 'CLOSED'), false);
});

test('claim lifecycle matches the database guard; nothing is paid before a decision', () => {
  const guard = sqlTransitions('insurance_claim_guard_update', claimStatuses);
  for (const from of claimStatuses) assert.deepEqual([...nextClaimStatuses(from)].sort(), [...guard[from]].sort(), from);
  assert.equal(canTransitionClaim('SUBMITTED', 'PAID'), false);
  assert.equal(canTransitionClaim('REJECTED', 'PAID'), false);
  assert.equal(canTransitionClaim('APPROVED', 'PAID'), true);
  assert.ok(['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'PAID'].every(claimNeedsDecisionEvidence));
  assert.equal(claimNeedsDecisionEvidence('SUBMITTED'), false);
});

test('claim amounts stay separate: claimed, confirmed and received', () => {
  const a = (claimed, confirmed, received) => ({claimed, confirmed, received});
  assert.equal(claimAmountsValid('DRAFT', a(null, null, null)), true);
  assert.equal(claimAmountsValid('SUBMITTED', a(null, null, null)), false);
  assert.equal(claimAmountsValid('APPROVED', a(100n, null, null)), false);
  assert.equal(claimAmountsValid('APPROVED', a(100n, 101n, null)), false);
  assert.equal(claimAmountsValid('PARTIALLY_APPROVED', a(100n, 100n, null)), false);
  assert.equal(claimAmountsValid('PARTIALLY_APPROVED', a(100n, 60n, null)), true);
  assert.equal(claimAmountsValid('PAID', a(100n, 60n, 61n)), false);
  assert.equal(claimAmountsValid('PAID', a(100n, 60n, 60n)), true);
});

test('automatic safety lock: serious reports lock, but a customer cannot lock a car they do not hold', () => {
  const lock = (role, severity, drivable, bookingStatus = null) => shouldAutoLock({role, severity, drivable, bookingStatus});
  assert.equal(lock('CUSTOMER', 'CRITICAL', 'UNKNOWN', 'IN_PROGRESS'), true);
  assert.equal(lock('CUSTOMER', 'LOW', 'NO', 'RETURN_PENDING_INSPECTION'), true);
  assert.equal(lock('CUSTOMER', 'CRITICAL', 'NO', 'COMPLETED'), false);
  assert.equal(lock('CUSTOMER', 'CRITICAL', 'NO', 'CONFIRMED'), false);
  assert.equal(lock('PROVIDER', 'LOW', 'NO'), true);
  assert.equal(lock('STAFF', 'CRITICAL', 'YES'), true);
  assert.equal(lock('STAFF', 'HIGH', 'UNKNOWN'), false);
});

test('escalation stays off until an acknowledgement time is configured', () => {
  const now = new Date('2026-12-24T10:00:00Z');
  const incident = {status: 'REPORTED', severity: 'CRITICAL', createdAt: new Date('2026-12-24T09:00:00Z'), escalatedAt: null};
  assert.equal(needsEscalation(incident, undefined, now), false);
  assert.equal(needsEscalation(incident, 60, now), true);
  assert.equal(needsEscalation(incident, 61, now), false);
  assert.equal(needsEscalation({...incident, status: 'ACKNOWLEDGED'}, 60, now), false);
  assert.equal(needsEscalation({...incident, severity: 'HIGH'}, 60, now), false);
  assert.equal(needsEscalation({...incident, escalatedAt: now}, 60, now), false);
});

test('evidence permissions: sensitive documents stay internal, Internal Control never downloads, video is not accepted', () => {
  assert.equal(canDownloadEvidence('CUSTOMER', 'DAMAGE_PHOTO', false), true);
  for (const kind of ['POLICE_REPORT', 'WITNESS_STATEMENT', 'INSURANCE_DOCUMENT', 'OTHER_DOCUMENT']) {
    assert.equal(canDownloadEvidence('CUSTOMER', kind, false), false, kind);
    assert.equal(canDownloadEvidence('CUSTOMER', kind, true), true, kind);
    assert.equal(canDownloadEvidence('FINANCE', kind, false), false, kind);
    assert.equal(canDownloadEvidence('INTERNAL_CONTROL', kind, true), false, kind);
    assert.equal(canDownloadEvidence('STAFF', kind, false), true, kind);
    assert.equal(deductionShareableKinds.includes(kind), false, kind);
  }
  assert.equal(canDownloadEvidence('PROVIDER', 'INSURANCE_DOCUMENT', false), true);
  assert.equal(canDownloadEvidence('PROVIDER', 'POLICE_REPORT', false), false);
  assert.equal(caseEvidenceKinds.includes('VIDEO'), false);
  assert.equal(canUploadEvidence('CUSTOMER', 'CLOSED'), false);
  assert.equal(canUploadEvidence('CUSTOMER', 'WAITING_FOR_CUSTOMER'), true);
  assert.equal(canUploadEvidence('FINANCE', 'INVESTIGATING'), false);
  assert.equal(canUploadEvidence('INTERNAL_CONTROL', 'INVESTIGATING'), false);
});

test('insurance dates use the Vietnam calendar day and report no conclusion when the date is unknown', () => {
  const policy = {effectiveDate: new Date('2026-01-01'), expirationDate: new Date('2026-12-24')};
  assert.equal(vietnamDate(new Date('2026-12-24T17:00:00Z')), '2026-12-25');
  assert.equal(effectivePolicyStatus('VERIFIED', policy.expirationDate, '2026-12-24'), 'VERIFIED');
  assert.equal(effectivePolicyStatus('VERIFIED', policy.expirationDate, '2026-12-25'), 'EXPIRED');
  assert.equal(effectivePolicyStatus('PENDING', policy.expirationDate, '2026-12-25'), 'PENDING');
  assert.equal(policyPeriodContains(policy, '2026-12-24'), true);
  assert.equal(policyPeriodContains(policy, '2026-12-25'), false);
  assert.equal(policyPeriodContains(policy, null), null);
});

test('recovery reconciliation counts each source once and replaces estimates with invoices', () => {
  const cost = (id, kind, amount, supersedesId = null) => ({id, kind, amount, supersedesId});
  const empty = reconcileRecovery({costs: [], deductions: [], claims: []});
  assert.equal(empty.lossBasis, 'NONE');
  assert.equal(empty.remaining, 0n);

  const r = reconcileRecovery({
    costs: [cost('e', 'REPAIR_ESTIMATE', 900n), cost('i1', 'REPAIR_INVOICE', 1000n), cost('i2', 'REPAIR_INVOICE', 800n, 'i1'), cost('t', 'TOWING', 200n),
      cost('c', 'CUSTOMER_PAYMENT', 100n)],
    deductions: [
      {id: '1', status: 'FINALIZED', proposedAmount: 300n, approvedAmount: 200n},
      {id: '2', status: 'REJECTED', proposedAmount: 999n, approvedAmount: 0n},
      {id: '3', status: 'SUBMITTED', proposedAmount: 50n, approvedAmount: null},
    ],
    claims: [
      {status: 'PAID', confirmedAmount: 400n, receivedAmount: 350n},
      {status: 'UNDER_REVIEW', confirmedAmount: null, receivedAmount: null},
      {status: 'APPROVED', confirmedAmount: 70n, receivedAmount: null},
    ],
  });
  assert.equal(r.documentedLoss, 1000n);
  assert.equal(r.recovered, 650n);
  assert.equal(r.committed, 770n);
  assert.equal(r.remaining, 230n);
  assert.equal(r.overRecovered, false);
  assert.equal(reconcileRecovery({costs: [cost('i', 'REPAIR_INVOICE', 100n)], deductions: [], claims: [{status: 'PAID', confirmedAmount: 150n, receivedAmount: 150n}]}).overRecovered, true);
});

test('fixed positions: handover staff only report, booking staff have no incident access', () => {
  const can = (position) => ['incident:report', 'incident:read', 'incident:manage', 'insurance:manage'].map((c) => canPositionPerform(position, c));
  assert.deepEqual(can('OWNER'), [true, true, true, true]);
  assert.deepEqual(can('MANAGER'), [true, true, true, true]);
  assert.deepEqual(can('VEHICLE_MANAGER'), [true, true, false, false]);
  assert.deepEqual(can('HANDOVER_STAFF'), [true, false, false, false]);
  assert.deepEqual(can('BOOKING_STAFF'), [false, false, false, false]);
});

test('free text shown to Internal Control hides contacts and long numbers', () => {
  assert.equal(maskFreeText('Gọi 0901 234 567 hoặc a.b@example.invalid, xe đi 120 km'), 'Gọi ****** hoặc ***@***, xe đi 120 km');
  assert.equal(maskFreeText(null), null);
});

test('web select options are the values the API accepts', async () => {
  const api = await import('../../apps/api/src/incidents/incident-state.ts');
  const web = await import('../../apps/web/lib/incident-options.ts');
  for (const [key, values] of Object.entries(web)) assert.deepEqual([...values], [...(api[key] ?? api.deductionShareableKinds)], key);
});
