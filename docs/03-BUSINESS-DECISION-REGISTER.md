# Business Decision Register

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


## Confirmed source
| IDs | Status | Source / nội dung |
|---|---|---|
| MP-A01 | CONFIRMED | MP01 IV.1 multi-role, email/phone unique/verified, CCCD+GPLX manual; provider verification |
| MP-A02 | CONFIRMED | IV.2 bảy role, năm positions, multi-branch, chỉ owner/manager đăng B2C |
| MP-A03 | CONFIRMED | IV.3 nhiều xe, từng C2C listing staff review, business verify, third-party rights, trách nhiệm provider, one active physical vehicle listing/branch history |
| MP-A04 | CONFIRMED | IV.4 fixed daily price, provider chọn, snapshot, fee %, same ratio, no customer fee, completion recognition, refund adjustment, payout immediately if qualified/BonBon transfer fee/retry/manual |
| MP-A05 | CONFIRMED | IV.5 BonBon manages deposit by segment, combined checkout, two obligations, independent reconciliation, prompt return, proposal/evidence, independent review/dispute |
| MP-A06 | CONFIRMED | IV.6 24h window, 48/24/24, 24/7, event clock, hold disputed, IC readonly/masked |
| MP-A07 | CONFIRMED | IV.7 notification channels/retry/phone cascade/contact log/no pause |
| LEG A01–05 + MP V | CONFIRMED | inclusive signed paid_at, approval commit, expiry, 409, lookup, dedup, ACK after commit/no revive |
| LEG A06,C01–09,D04–05,E01–07 | DELEGATED_DECISION (historical, retained compatible) | staff scope/evidence/readiness/correction/refund, snapshot/version/legacy proof, case permissions and general reconciliation SLA. C06 and E07 proposal remain not approved. D02/03 purchase-specific parts excluded; E08 sale forfeiture excluded. |
| LEG B01–07,D01, purchase parts | REMOVED/NOT APPLICABLE | no sales in target. Not a confirmed rental decision. |
## New delegated choices
All dated 19/12, actor AI under MP01 III.9; risk and guard prevent these choices from becoming owner confirmation. Reversible except durable logs; financial/legal amounts separate gate.
| ID | Status | Decision | Reason/risk |
|---|---|---|---|
| DD01 | DELEGATED_DECISION | default CUSTOMER, lock/revoke sessions/no auto cancel; recovery with proof | avoid obligations lost; trace BR05 |
| DD02 | DELEGATED_DECISION | verification versioned review, expire/revoke eligibility, separate raw evidence | avoid overwrite, legal retention gate |
| DD03 | DELEGATED_DECISION | local calendar date rental MVP min1/max30, adjacent bookings allowed subject readiness; UTC instants for approvals/actual | inherit old max, no hourly price; exact slot/buffer owner gate |
| DD04 | DELEGATED_DECISION | discovery filters location, date, segment, rate; search advisory; ready eligibility | recheck DB; no false promise |
| DD05 | DELEGATED_DECISION | request does not reserve, provider authorized approves; stale version 409; provider may reject with reason; no auto reject SLA until approved | fair concurrency |
| DD06 | DELEGATED_DECISION | cancel requested no money; others state+release as allowed, capture/unknown goes case, no automatic monetary deduction | protect funds, cancellation policy gate |
| DD07 | DELEGATED_DECISION | amendment reserve old and disjoint additional segments in same tx, immutable version, apply only after consents/finance | no double booking/self overlap |
| DD08 | DELEGATED_DECISION | contract consent bound to version hash, checklist accepted and unique custody; no claim legal validity | proof; legal gate |
| DD09 | DELEGATED_DECISION | C2C Host proposes evidence and assigned platform STAFF confirms; B2C HANDOVER_STAFF plus authorized branch scope; exceptions Admin audit | satisfy no branch paradox |
| DD10 | DELEGATED_DECISION | module Incident/Complaint case, severity escalation and no automatic financial deduction | operational triage, legal gate |
| DD11 | DELEGATED_DECISION | notice event only after independently adjudicated proposal; require verified destination, durable notification proof; accepted method/effective instant legal owner gate; no countdown for invalid notice | avoids wrongful forfeiture |
| DD12 | DELEGATED_DECISION | two separate clocks: general finance reconciliation old business-day SLA, deposit dispute always 24/7; no automatic money action on breach | conflict resolved without changing IV.6 |
| DD13 | DELEGATED_DECISION | one review/completed booking and moderation audit | prevent spam |
| DD14 | DELEGATED_DECISION | audit and private evidence, least privilege, redact, no hard-delete financial records until retention policy | privacy gate |
| DD15 | DELEGATED_DECISION | Internal Control permission profile dedicated readonly, no concurrent decision/finance profile; manager/executive subprofiles admin assigned; highest tier actor distinct | independence, no extra global role |
| DD16 | DELEGATED_DECISION | separate project under BonBon; modular monolith with DB jobs/outbox/inbox, no Redis default; SQL exclusion custom migration; no install/init yet | preserve legacy, keep simple |
| DD17 | DELEGATED_DECISION | booking approval transaction writes immutable marker; finalize UTC deadline from actual commit metadata (track_commit_timestamp), block checkout/expiry if unresolved; prove in DB before use | cannot use pre-commit timestamp as exact, provider availability gate |
| DD18 | DELEGATED_DECISION | session secrets hashed rotate atomic, reauth on migration, Argon2id, rate limits configuration | avoid legacy token imports |
| DD19 | DELEGATED_DECISION | DB unique vehicle identity with normalized plate/VIN and verified docs, no alternate active listing; branch transfer is historical event; blocked if active custody | duplicate vehicle risk still human/legal verify |
| DD20 | DELEGATED_DECISION | financial workflow durable commands, ledger posting + allocation once, no external call under DB lock; one checkout internal group one or multiple gateway attempts per capability, unknown locks retries | provider adapter proof/owner gates |
| DD21 | DELEGATED_DECISION | if dispute filed exactly cutoff, acceptable before expiry commit using server accepted timestamp; same lock; if already final, preserve evidence/case escalation, do not auto alter money; legal confirm boundary | conservative no silent loss |
| DD22 | DELEGATED_DECISION | completion operational return + rent settlement eligible, deposit dispute tracked independently; payout only undisputed eligible rent; if finance-impact case open block payout; separate provider liability, exact policy approval | prevent delaying unrelated custody while funds uncertain; owner gate |
| DD23 | DELEGATED_DECISION | money VND bigint-equivalent NUMERIC(20,0)/Decimal string, no float; rounding fee amount proposed half-up to VND, cumulative proportional adjustments, owner approval before use | deterministic accounting |
| DD24 | DELEGATED_DECISION | pending checkout no duplicate unsettled gateway attempt; known failure may retry before deadline, only uncovered obligations; single total checkout response | no double collect |
| DD25 | DELEGATED_DECISION | settlement reserve refund amount and payout individually, two distinct identities, provider idempotency/manual proof; never report sent as settled | reconcile unknown |
| DD26 | DELEGATED_DECISION | email retry schedule specified, max 3 calls total including first call (MP02 B1.65 CONFIRMED) spaced ≥2h within 24h from first unsuccessful, manual email authorized unlimited reason; no SLA pause | preserve confirmed limits |
## Remaining decisions
All owner/legal/not verified in 10. Old Phase 0 O01–30: O01/02/03/06/08(part)/09/11(part)/16/17/18(part)/21(dispute)/23/25 resolved or partially resolved by MP01; O04/10/12/13/14/15/19/20/22/24/26/27/28/29/30 gates remain for details. Do not silently turn proposal into CONFIRMED.


## MP02 update
- MP02-B1.65 CONFIRMED: tối đa 3 cuộc gọi tổng cộng trong 24h, cách nhau ≥2h, lưu người thực hiện/giờ/kết quả, UNREACHABLE và báo người phụ trách, không pause hoặc extend SLA. Thay phần đếm cuộc gọi DD26; email retry không đổi. DD26 giữ mốc 24h từ lần gọi đầu (DELEGATED_DECISION). B1.1–B1.64 riêng chưa có tài liệu nguồn, không giả định đã xác nhận.
