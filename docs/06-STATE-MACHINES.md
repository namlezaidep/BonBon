# State machines and time semantics

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


Only listed transitions, guarded by same transaction + version; terminal never revive. Domain event outbox committed with transition. Financial facts never drive arbitrary booking status.
## Booking
```mermaid
stateDiagram-v2
 [*] --> REQUESTED
 REQUESTED --> APPROVED_AWAITING_PAYMENT: reserve and commit approval
 REQUESTED --> REJECTED
 REQUESTED --> CANCELLED
 APPROVED_AWAITING_PAYMENT --> CONFIRMED: verified full rent + deposit
 APPROVED_AWAITING_PAYMENT --> EXPIRED: clock ready and past deadline
 APPROVED_AWAITING_PAYMENT --> CANCELLED
 CONFIRMED --> CANCELLED: before custody, allowed policy
 CONFIRMED --> IN_PROGRESS: handover and custody
 IN_PROGRESS --> RETURNED_PENDING_SETTLEMENT: verified actual receipt, release
 RETURNED_PENDING_SETTLEMENT --> COMPLETED: operational complete and eligible settlement
```
REQUESTED no reservation. APPROVED_AWAITING_PAYMENT, CONFIRMED, IN_PROGRESS hold reservation; expiry/cancel/return release only at commit. A late callback never reactivates EXPIRED/CANCELLED/REJECTED. CONFIRMED cancel only before handover and permitted workflow. After return, financial/case tracking independent; completion/payout separately check rent-impact unresolved. No auto refund for early return. Legacy missing proof stays external migration quarantine, not runtime booking.
## Approval clock substate
PENDING_COMMIT_TIMESTAMP → READY once actual commit timestamp read/stored; unavailable → CLOCK_EXCEPTION + assigned case; recovery only from proof. Transaction approval inserts immutable marker + reservation; worker/read lazy resolver reads pg_xact_commit_timestamp(xmin) (requires track_commit_timestamp, retention caveat) then CAS stores approvedAt/deadline = +30 min. No checkout until READY; no expiry without proof; fail closed + alert. Public shows pending clock rather than inaccurate countdown. Resolved clock can already be expired; backend blocks. Proof with real PostgreSQL required. Do not substitute precommit UtcNow.
Payment accepted if signed paid_at <= deadline and still eligible at lock commit. At exact deadline checkout allowed if backend time <= deadline; expiry only now > deadline. If expiry commits first—even verified on-time money—open case, no revival. Unknown query outside lock, revalidate lock, don't extend clock.
## Others
| Entity | Allowed transitions / guards |
|---|---|
| Account | PENDING_CONTACT→ACTIVE after verified contact; ACTIVE→LOCKED/SUSPENDED→ACTIVE reviewed; ARCHIVED by policy, obligations retained |
| Verification | DRAFT→SUBMITTED→UNDER_REVIEW→APPROVED/REJECTED; APPROVED→EXPIRED/REVOKED; reject/resubmit new version |
| Provider | PENDING→VERIFIED/REJECTED; VERIFIED→SUSPENDED→VERIFIED with review; no publish/unverified |
| Listing | DRAFT→SUBMITTED→APPROVED→PUBLISHED; SUBMITTED→REJECTED; PUBLISHED→PAUSED→PUBLISHED or ARCHIVED; version re-review material ownership/docs; B2C approval by authorized owner/manager only after verified business & rights |
| Vehicle readiness | NOT_READY→READY after review; READY→INSPECTION_REQUIRED on actual return/incident; INSPECTION_REQUIRED→READY or MAINTENANCE; MAINTENANCE→READY after check; physical custody separate |
| Amendment | DRAFT→PROPOSED→ACCEPTED (both consents)→SETTLEMENT_PENDING→APPLIED (finance satisfied/availability); ACCEPTED→APPLIED if no delta; PROPOSED/ACCEPTED/SETTLEMENT_PENDING→REJECTED/CANCELLED/EXPIRED with case for money/release extra only; never mutate old snapshot |
| Checkout attempt | CREATED→PENDING→VERIFIED_CAPTURE/FAILED/UNKNOWN; UNKNOWN→VERIFIED_CAPTURE/FAILED only verified; no retry unknown; receipt separate from allocation |
| Obligation | OPEN→PARTIALLY_PAID→PAID (or OPEN→PAID); OPEN/PARTIAL→CLOSED_UNFULFILLED on invalid booking, partial captured remains ledger; later receipt recorded case, no allocation into closed |
| Deposit | EXPECTED→HELD when captured; HELD→REFUND_PENDING (no issues) OR PROPOSAL_PENDING→NOTICE_PENDING→DISPUTE_WINDOW→FINAL_DECISION (no dispute, approved evidence) or DISPUTED_L1→DISPUTED_L2→DISPUTED_L3→FINAL_DECISION; L3 overdue→SLA_BREACHED (hold); final→SETTLEMENT_PENDING→SETTLED after verified allocation/refund; deposit balance explicit, not solely state |
| Refund | REQUESTED→APPROVED/REJECTED; APPROVED→EXECUTING→VERIFIED/FAILED/UNKNOWN; UNKNOWN→VERIFIED/FAILED based proof; known FAILED→EXECUTING authorized safe retry; verified terminal; refund partial individual amounts; aggregate based on ledger |
| Payout | ELIGIBLE→QUEUED→EXECUTING→VERIFIED/FAILED/UNKNOWN; known failure safe retry queue, unknown lookup only; manual authorized proof; verified terminal |
| Incident/complaint | OPEN→INVESTIGATING→RESOLVED→CLOSED, reopen via new event; compensation separate approved finance request |
| Reconciliation | OPEN→ASSIGNED→INVESTIGATING→RESOLVED/CLOSED; evidence and linked payment immutable; reopened explicit new event |
| Contract | DRAFT→ISSUED→CONSENTED after both authorized parties same version; supersede via new version before applicable, never edit accepted terms |
| Handover/return | DRAFT→CONFIRMED with checklist/evidence; correction event proposal→APPROVED/REJECTED by different actor, old record retained |
| Notification delivery | QUEUED→SENT/FAILED/NOT_ELIGIBLE; email failed→retry queued within 3; manual attempt separate; call task OPEN→ATTEMPTED→REACHED/UNREACHABLE |
## Deposit dispute time
Notice evidence + valid delivery event according to approved policy sets T0 UTC; dispute cutoff T0+24h inclusive. If no dispute when now>cutoff and under lock, final decision based on previously adjudicated proposal and valid proof. Dispute accepted at T1 UTC → L1 deadline T1+48h; L2 starts from L1 deadline (not delayed worker time), L3 from L2 deadline, severe breach at L3 deadline+24h. Worker may advance multiple elapsed tiers atomically with separate events, never loses timer. Notice policy requires legal/owner approval; invalid notice does not start window. Once valid dispute event recorded, contact/worker delay does not pause. Late evidence after final triggers review, not automated reversal. For exact boundary see DD21 + AP03.
