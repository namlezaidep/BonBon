# Business rules traceability — baseline + MP02
Master Prompt 03 xác nhận B1.1–B1.4. B1.1 đối chiếu BR01/BR02, B1.2 đối chiếu BR01, B1.3 đối chiếu BR01/BR11 và B1.4 đối chiếu BR06. Luồng liên hệ và phân quyền chạy ở chế độ synthetic. Review giấy tờ mới có mô hình dữ liệu và chính sách trạng thái. AP14 tiếp tục áp dụng cho B1.5–B1.64.

Cross-check all 25 UC against 02,03,04,06,09,11, design schema + API. AC number same as UC; no business acceptance tests claimed. Every operation references one or more UC via x-use-cases; all 31 BR covered by flow mappings/rule review. B1.1–B1.64 original distinct B1 document NOT_VERIFIED (AP14), B1.65 CONFIRMED per MP02; do not conflate BR numbering with B1.

| UC / AC | BR | APIs in contract | SQL tables | gap / gate |
|---|---|---|---|---|
| UC01 / AC01 | BR01,05,30 | POST /auth/register; POST /auth/verify; POST /auth/login; POST /auth/refresh; POST /auth/logout; POST /auth/password-reset | account, verified_contact, session, role_grant, audit_event | OTP challenge/reset not modelled; account registration/verification blocked AP06/AP11 |
| UC02 / AC02 | BR05,06,30 | GET /me; PATCH /me; POST /admin/accounts/{id}/lock | account, session, audit_event | profile fields/lock recovery contract incomplete |
| UC03 / AC03 | BR01,06 | POST /verifications; POST /verifications/{id}/review; POST /files/upload-url | verification, file_asset, account | versioned evidence; file storage/expiry/assignments not implemented |
| UC04 / AC04 | BR03,06 | POST /providers/individual; POST /providers/{id}/verify | provider, verification, file_asset | provider review case assignment remains |
| UC05 / AC05 | BR02–06 | POST /providers/{id}/verify; POST /providers/business; POST /providers/{id}/branches; POST /branches/{id}/memberships | provider, branch, membership, verification | tenant isolation, membership validity |
| UC06 / AC06 | BR03,04,06,19 | POST /vehicles; POST /vehicles/{id}/transfer; POST /files/upload-url | vehicle, vehicle_right, vehicle_branch_event, listing | identity normalization/right transfer review |
| UC07 / AC07 | BR03,04,07,08 | POST /listings; POST /listings/{id}/submit; POST /listings/{id}/review; POST /listings/{id}/publish | listing, vehicle_right, provider, policy_version | publication scope and verification check |
| UC08 / AC08 | BR09,10 | GET /listings; GET /listings/{id} | listing, vehicle, reservation, provider | location fields/filter/sort unspecified |
| UC09 / AC09 | BR07–13 | POST /quotes; POST /bookings; GET /bookings/{id} | quote, booking, booking_version, policy_version | price/deposit gate; quote replay/expiry |
| UC10 / AC10 | BR11,12 | POST /bookings/{id}/approve; POST /bookings/{id}/reject | booking, approval_marker, reservation | AP09 actual commit proof and contention test |
| UC11 / AC11 | BR12,13,26 | POST /bookings/{id}/checkout; GET /checkouts/{id}; POST /webhooks/payment/{gateway} | checkout, obligation, payment_attempt, payment_receipt, allocation, journal | AP10 merchant evidence and caps |
| UC12 / AC12 | BR14 | POST /bookings/{id}/cancel | booking, reservation, case_record, money_command | AP04 cancel/refund |
| UC13 / AC13 | BR15 | POST /bookings/{id}/amendments; POST /amendments/{id}/consent | amendment, booking_version, reservation, obligation | same-booking FK, dual consent, extra hold |
| UC14 / AC14 | BR16,17 | POST /bookings/{id}/contract; POST /contracts/{id}/consent; POST /bookings/{id}/handover; POST /files/upload-url | contract, handover_record, custody, booking | party consent / checklist schema |
| UC15 / AC15 | BR17–19,21 | POST /bookings/{id}/return; POST /vehicles/{id}/inspection | handover_record, custody, reservation, vehicle, case_record | return ledger/time evidence |
| UC16 / AC16 | BR20 | POST /bookings/{id}/incidents | case_record, file_asset, audit_event | accident legal gate |
| UC17 / AC17 | BR21–23,26 | POST /bookings/{id}/deposit-proposals; POST /deposit-proposals/{id}/adjudicate | dispute, dispute_event, obligation, money_command | cap, valid notice legal |
| UC18 / AC18 | BR20–23,31 | POST /disputes/{id}/file; POST /disputes/{id}/decision | dispute, dispute_event, case_record | independent escalation and time proof |
| UC19 / AC19 | BR26,27 | POST /bookings/{id}/refunds; POST /refunds/{id}/approve | money_command, journal, journal_line, payment_receipt, case_record | finance dual identity, cap |
| UC20 / AC20 | BR08,24 | GET /bookings/{id}/fee | booking_version, policy_version, journal, journal_line | fee rate not approved |
| UC21 / AC21 | BR25,26 | GET /payouts/{id}; POST /payouts/{id}/manual-review | money_command, journal, case_record | payout eligibility AP04/AP10 |
| UC22 / AC22 | BR29,30 | POST /bookings/{id}/review; GET /reports | review, booking, audit_event | reply/moderation DTO/model incomplete |
| UC23 / AC23 | BR02,05,31 | POST /admin/role-grants; POST /admin/cases/{id}/assign | role_grant, membership, case_record, audit_event | role assignment/IC separation |
| UC24 / AC24 | BR28,22 | GET /notifications; POST /deliveries/{id}/retry; POST /deliveries/{id}/calls | outbox, delivery, contact_attempt, job | B1.65 corrected; window + transaction/call owner |
| UC25 / AC25 | BR30 | GET /audit; POST /files/upload-url; POST /files/{id}/finalize; GET /files/{id}/download-url | audit_event, file_asset, idempotency_record | append-only/storage safeguards |

## B1.65 executable requirement
3 phone calls TOTAL within inclusive 24h of first call (DD26 clock origin delegated), ≥2h between calls; verify phone only, staff assignment. Persist each actor/server UTC/result + dedup; if exhausted or time window closed without reachable result mark UNREACHABLE and notify owner; do not mutate dispute SLA. Email initial+3 retries remains unchanged. Design rule test not delivery integration; parallel call recording requires same delivery row lock and unique sequence.
