# Database design review — 41 target tables
Target SQL has 41 UUID PK tables, PostgreSQL date/timestamptz, VND numeric(20,0), FK/UNIQUE/CHECK and partial indexes. Prisma draft maps 41 scalar models only; SQL authoritative, never `db push`. Foundation 5 tables only, no import or initialize 36 business tables before approval. Review per table group:
| Table | PK/FK/unique/check/ownership review | gap before activation |
|---|---|---|
| account | UUID, status/version/created_at | status CHECK, no PII public; mutable updated_at |
| verified_contact | account FK; kind+normalized unique, verified nullable | OTP challenge/reset token single use missing; strict normalization |
| session | account FK, token_hash unique, family_id indexed | lock account/family; refresh replay audit/revoke |
| role_grant | account/granted_by FKs, role CHECK | active uniqueness incl nullable scope/expiry; typed permission profile and tenant ownership |
| file_asset | uploader FK, object_key unique, bytes>0 | private storage scan/hash; access history, retention |
| verification | account/file/reviewer FKs, account/kind/version unique | immutable evidence + assigned reviewer and validity |
| provider | owner FK, C2C unique partial | B2C legal proof, explicit status and version |
| branch | provider FK + composite (provider,id) | verified owner/membership scope |
| membership | account/provider/branch FK; composite branch FK; partial unique active position | expiry/effective/revocation and role assignment |
| vehicle | VIN/plate unique (nullable) | verified identity must have proof; check readiness/segment |
| vehicle_right | vehicle/provider/file FKs, active verified unique | transfer lock vehicle; proof status |
| vehicle_branch_event | composite provider branch FK, actor/vehicle | append-only and current branch lookup |
| listing | branch composite FK, positive price, one published per physical car | enforce verified rights, immutable provider; add unique (id,vehicle_id,provider_id) |
| policy_version | kind/version unique, approver FK | approved immutable effective version and config schema |
| quote | customer/listing FK; positive period & non-negative amounts | quote version/expiry/atomic consume or idempotency |
| booking | customer/listing vehicle/provider/branch, deadline checks | composite listing provider FK; valid branch snapshot; state/status and version |
| booking_version | booking/version unique, policy FKs, period/amount checks | preserve snapshots and approved policy immutability |
| approval_marker | unique booking FK | marker xmin commit evidence and retention, never UPDATE |
| amendment | booking FK + version composite | add unique(id,booking_id) and same booking reference from reservation |
| reservation | vehicle+booking composite FK, [start,end) exclusion WHERE released_at IS NULL | partial amendment link belongs to same booking; lock & race test |
| obligation | booking/version composite, unique kind, amount >=0 | server allocation cap under lock |
| checkout | booking FK, business key unique & partial active | state transitions/unknown gating |
| payment_attempt | checkout FK, merchant/gateway/request unique | authenticated merchant ownership; unknown lookup |
| payment_receipt | attempt FK optional, unique namespace+outcome, amount and currency | evidence verified; same attempt merchant consistency |
| allocation | receipt/obligation FK, pair unique, amount>0 | same booking; sum ≤ paid receipt and obligation due; serialize |
| contract | booking/version composite FK | immutable accepted version + individual consent evidence |
| handover_record | booking/actor FK, self supersedes | same booking correction, distinct actor proof |
| custody | vehicle/booking composite FK, unique active each | transactional acquire, vehicle ready, return release |
| case_record | booking & assignee FKs | category, escalation event owner and timing |
| dispute | booking FK, nonnegative held/proposed approved, tier checks | cap and valid notice+event under lock, version |
| dispute_event | dispute/actor FK, time/detail | append-only + permission |
| money_command | booking/receipt/requester/approver FK, kind/check, unique business key | same booking/source, distinct actors (NULL permitted system); refund/payout caps and verified proof |
| journal | source key unique, currency check | immutable posted state, idempotent business key |
| journal_line | journal FK, debit XOR credit | balanced journal under transaction, no app UPDATE/DELETE posted |
| outbox | event key unique | same tx as domain, private payload minimization |
| job | dedup_key unique, run/lease/status | lease expiry atomically acquire (SKIP LOCKED), bounded retry |
| delivery | event/account composite unique | independent channel statuses; contact task deadline/owner |
| contact_attempt | delivery/actor FK, attempt_no unique per delivery | B1.65 lock phone delivery, server clock, cap 3 and >=2h, reject fourth; no client time |
| audit_event | optional actor FK, resource lookup idx | append-only trigger + privileges, correlation redaction, version metadata |
| review | booking unique, author FK, 1-5 | same booking customer, moderation/replies design |
| idempotency_record | unique actor/operation/key, payload_hash | canonical body & result same tx, expiry retention legal |
## Corrections and remaining gates

DG06: SQL hiện hành đã có `UNIQUE(id,vehicle_id,provider_id)` ở listing và FK tương ứng ở booking. Amendment có `UNIQUE(id,booking_id)` và reservation tham chiếu cặp đó. Kiểm tra DB đã xác nhận từ chối provider khác và amendment khác booking. API vẫn cần kiểm tra quyền hiện hành khi tạo hoặc truy cập dữ liệu. Lịch sử booking giữ provider/branch gốc. Provider mới tạo listing mới và dùng cùng ID xe vật lý. Bằng chứng cùng booking của receipt/obligation và quyền truy cập tenant/branch vẫn mở.

DG04: `REQUESTED` không giữ lịch. Reservation chưa release áp dụng cho `APPROVED_AWAITING_PAYMENT`, `CONFIRMED`, `IN_PROGRESS` và phần lịch bổ sung đã được giữ theo amendment. Dùng ngày Việt Nam `[start,end)`. Trong một giao dịch, khóa xe trước rồi khóa booking theo UUID ổn định, kiểm tra scope/KYC/version, chèn reservation và approval marker. Ánh xạ SQLSTATE `23P01` sang 409. Khi hủy, hết hạn hoặc trả xe, ghi `released_at` trong cùng giao dịch chuyển trạng thái. Lịch chỉ khả dụng lại sau commit. Checkout và expiry dùng cùng thứ tự khóa. Custody chưa kết thúc chặn handover khi xe trả trễ. Amendment giữ khoảng cũ và chỉ thêm phần rời nhau, sau đó thay thế nguyên tử khi đủ điều kiện. Exclusion theo ID xe vật lý xuyên qua chuyển branch/provider. Đã chạy DDL 41 bảng, thử biên liền kề, overlap cùng xe khác provider, nhả lịch và composite FK. Thử hai kết nối độc lập cho thấy yêu cầu thứ hai chờ rồi nhận `23P01` sau commit của yêu cầu đầu. Marker cung cấp timestamp commit thực khi bật `track_commit_timestamp`. Khi truy xuất `pg_xact_commit_timestamp(xmin)`, lưu ngay bằng chứng commit. Nếu mất metadata, giữ trạng thái chờ và báo vận hành. Còn đường đi hủy/expiry, ánh xạ HTTP, tình huống giao dịch đầu rollback và phục hồi marker. AP09 vẫn `NOT_VERIFIED` cho booking runtime.
DG05: receipt locks + obligation rows consistent order; durable external idempotency key; sum allocations and refund holds verified under lock; no money commands until approved; immutable journal lines and balance check; source amount VND Decimal string at API boundary. No JS float.
Audit timestamps UTC, updated_at for mutable foundation account via application when mutating (initial phase exposes no update); immutable versions, timestamp event history instead of blanket soft-delete. No hard delete KYC/finance prior legal retention. FK restrict, not cascade evidence.
Official references: https://www.postgresql.org/docs/17/rangetypes.html ; https://www.postgresql.org/docs/17/ddl-constraints.html ; https://www.postgresql.org/docs/current/functions-info.html ; https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/unsupported-database-features . Runtime NOT_VERIFIED.
