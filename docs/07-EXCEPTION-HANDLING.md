# Xử lý ngoại lệ
Baseline thiết kế 19/12/2026. Liên kết 02 (BR), 05 (UC), 06 (state), 11 (AC). Không tự động đảo tiền khi không đủ bằng chứng.

| Ngoại lệ | Xử lý / trạng thái | Chủ xử lý / dấu vết |
|---|---|---|
| Concurrent approval, overlap, stale version | Rollback toàn bộ, 409 BOOKING_CONFLICT hoặc VERSION_CONFLICT; không tạo orphan hold | Provider; booking/version/request ID |
| Approval marker thiếu commit timestamp | CLOCK_EXCEPTION, giữ hold, chặn checkout, alert khẩn; không phỏng đoán giờ hoặc tự hết hạn | Ops + DB maintainer; marker/proof/case |
| Expiry vs IPN | Serialize booking lock; terminal không revive; receipt đã capture vào reconciliation | FINANCE; gateway txn/paidAt/deadline/outcome |
| Partial rent/deposit, sai currency/amount | Capture verified là fact độc lập; allocate phần chứng minh được, không CONFIRMED nếu thiếu một nghĩa vụ; excess case | FINANCE; receipt + allocation + outstanding |
| Gateway timeout, unknown | Không coi thất bại/success; lookup theo stable key, bounded query ngoài lock, retry có backoff; case khi vượt budget | FINANCE; attempt, request/ref, next retry |
| Webhook replay/forgery | signature invalid 401/403, không trusted receipt; valid replay ACK sau durable commit, duplicate key | System; redacted ingress log/receipt |
| Cancel/amend có tiền/unknown | Hold/custody theo state machine; không hủy cuộc thuê đang diễn ra; điều chỉnh ledger theo approval; case tiền độc lập | Booking staff, FINANCE |
| Handover missing proof/license/vehicle not ready | 409 HANDOVER_BLOCKED, ghi checklist thiếu; no custody | Assigned staff; failed guard reason |
| Late return, booking kế tiếp | thông báo provider/customer/staff; không tự cancel; estimate nội bộ, cần consent/review | Ops; actual/expected/readiness |
| Accident/damage | safety triage, case; evidence version; không tự xác định trách nhiệm | Ops; incident, severity |
| Deposit notice invalid | NOTICE_PENDING, không chạy 24h; retry/escalate contact; no auto deduct | Reviewer; notification proof |
| Deposit dispute breach | escalations 48/24/24 từ mốc deadline; severe breach giữ disputed; IC alert | Reviewer / manager / executive |
| Refund/payout double, unknown, overspend | lock obligation/payable; reserve cap; stable key; verify only using proof; timeout case | FINANCE two-person audit |
| Notification channels fail | email initial+3 retry 5m; both failed -> verified phone call, tối đa 3 cuộc gọi tổng cộng/24h (kể cả lần đầu) cách nhau ≥2h; UNREACHABLE | Assigned staff; call UTC/outcome/reason |
| Upload unavailable/malware/expired link | fail closed; quarantine; allow reupload version; no public data | Storage service/STAFF |
| Worker crash/retry | DB durable lease, reclaim expired lease, unique event/business key; delivery at-least-once; no external side effects without idempotency | On-call; DLQ/manual retry logged |
| Permission revoke/change | recheck at every command, 403/404 scope; preserve records and ongoing obligations | ADMIN, audit |
| DB/storage unavailable | 503, request retry only with same idem key; no false ACK; restore/PITR drills | Ops |
| Legacy incomplete/duplicate | import staging quarantined; no fabricated payment/rent/license | Migration owner, FINANCE review |

Error contract: HTTP 400 malformed, 401 unauthenticated/invalid signature, 403 denied, 404 absent or masked out-of-scope, 409 state/version/constraint, 422 policy/validation, 429 throttled, 503 transient. Response {code,message,correlationId,details?}; details omit raw PII/vendor secret. Never return SQL trace. Audit denied sensitive actions; request replay different payload => 409 IDEMPOTENCY_MISMATCH. Manual overrides require reason, scope, before/after and distinct approver when specified; never bypass DB constraints or legal gates.
