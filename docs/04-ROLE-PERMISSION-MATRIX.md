# Role and permission matrix

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


## Authorization algorithm
JWT identifies subject/session only. DB resolves current account eligibility, global roles, membership/branch position validity and assignment on every mutation/sensitive read; resource owner inferred by joins, never client-supplied. Deny by default; URL ID not authorization. Explicit action and scope must both pass. Read limited DTOs; public no KYC/phone/plate. Stale role is denied immediately.
| Role | Scopes | Allowed | Denied |
|---|---|---|---|
| CUSTOMER | self + own booking | profile, submit KYC, search, request/cancel/amend, checkout, consent, evidence own case, dispute/review | approve own booking, payouts, others' evidence |
| INDIVIDUAL_HOST | verified host + own listings/bookings | submit vehicle/listing, choose price, manage blocks, approve/reject, propose handover/return evidence, propose deduction, earnings own | verify own KYC/listing, decide deduction, see unrelated private evidence |
| BUSINESS_OWNER | specific verified business | manage branches/members, approve scoped booking, register B2C cars/listings, view tenant finance | cross-business, platform finance execute |
| BUSINESS_STAFF | live membership+branch position | position matrix below | cross-branch/tenant if unassigned, self grant, platform refund |
| STAFF | assigned verification/case/booking scope | manual KYC/host/business/listing verification, C2C confirm handover/return/readiness, evidence and proposals, calls | approve own review/own listing, refund approval/execute, arbitrary payout |
| ADMIN | configured platform permissions | role provisioning, assign cases, audit exceptions, adjudicate independent scope, escalation managerial/executive profiles | bypass finance dual identity, access arbitrary full KYC without permission/reason |
| FINANCE | assigned financial case/operation | query/reconciliation, request/approve/execute/verify approved refund/payout actions separately | create booking approval, edit source receipt, same requester/approver, IC scope |
## Business positions (per branch)
| Position | Publish vehicle/listing | Manage fleet/blocks | Booking | Handover/return | Staff management |
|---|---|---|---|---|---|
| OWNER | yes | yes | yes | yes if assigned branch permission | business members/branches |
| MANAGER | yes | yes | yes | yes if assigned | branch assignments delegated explicitly |
| VEHICLE_MANAGER | no, draft/edit evidence only | yes | view required | no unless separate position | no |
| BOOKING_STAFF | no | view availability | approve/reject/cancel proposal/amendment within branch | view schedule | no |
| HANDOVER_STAFF | no | readiness check | view assigned | confirm handover/return/ready/checklist | no |
OWNER can act organization scope for assigned business per verified ownership; branch action must resolve branch scope (owner may have explicit all-branch authority via policy grant, audited). Branch transfers preserve snapshot. Employee may have different position per branch, no cross-scope union granting unrelated vehicle actions. All privileged role/position changes require authorized actor, expiry/revoke, audit and business membership checks.
## Platform permission profiles
Verification reviewer: assigned case, cannot self-review. Operations staff: assigned C2C booking/branch and evidence scope. Deposit adjudicator: independent BonBon reviewer, cannot be provider/renter or financial executor of same case; level 1, level 2 manager/Admin, level 3 executive (different actor). Internal Control profile: view SLA/status/event metadata only, masked identity/documents by default, no adjudication/assignment or monetary action; profile mutually exclusive with dispute decision/finance actions while active. ADMIN cannot bypass IC restriction via another role; split personas only if approved governance.
Finance action keys FIN_REQUEST, FIN_APPROVE, FIN_EXECUTE, FIN_VERIFY, FIN_RECONCILE, PAYOUT_MANUAL; requester user ID != approver user ID, execute separately scoped, independent verifier preferable, never same-person requester+approver even multi-role.
Platform superuser bootstrap gated; no self-elevation. Exception requires evidence/reason, independent approval where sensitive. Audit denied sensitive actions without sensitive payload.
