# Business Rules Specification

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


Quy ước: C=CONFIRMED MP01/LEG trực tiếp; D=DELEGATED_DECISION (03); G=gate (10). Tất cả thiết kế được đọc cùng 04/05/06/09/11; những lựa chọn tài chính/pháp lý chưa có hiệu lực production.
## Identity / roles / providers
| ID | Quy tắc | Nguồn |
|---|---|---|
| BR01 | User đa vai trò; đăng ký email hoặc phone; cả email và phone normalized unique khi có; liên hệ verify trước nghiệp vụ yêu cầu; CCCD+GPLX approved còn hạn trước gửi request; STAFF review thủ công. | C MP01 IV.1 |
| BR02 | 7 global roles CUSTOMER, INDIVIDUAL_HOST, BUSINESS_OWNER, BUSINESS_STAFF, STAFF, ADMIN, FINANCE; positions OWNER/MANAGER/VEHICLE_MANAGER/BOOKING_STAFF/HANDOVER_STAFF per branch, một người nhiều branch khác position; chỉ OWNER/MANAGER đăng B2C. | C IV.2 |
| BR03 | C2C nhiều xe, không cứng limit; identity & quyền sở hữu/khai thác verified; STAFF duyệt từng listing, quyền riêng host. B2C được BonBon xác minh trước hoạt động, xe third-party có proof hợp pháp, doanh nghiệp/host chịu trách nhiệm chính với khách. | C IV.3 |
| BR04 | Một xe vật lý có một listing hoạt động và đơn vị khai thác tại một thời điểm. Chuyển branch có lịch sử, không đổi provider/branch snapshot cam kết hiện tại, không tự đổi đón–trả đơn cũ. | C IV.3 |
| BR05 | Tạm khóa account chặn mutation mới/session; giữ nghĩa vụ/financial history, giao nhận qua assignment/admin có audit, không tự hủy/hoàn; appeal/review. Chỉ quyền admin riêng có lý do. | D DD01 |
| BR06 | Form draft→submitted→under_review→approved/rejected; hồ sơ mới tạo version, tài liệu cũ bất biến; hết hạn/revoke chặn yêu cầu/đăng mới, không hủy booking tự động. | D DD02; G privacy/legal |
## Catalog, price, booking
| ID | Quy tắc | Nguồn |
|---|---|---|
| BR07 | BonBon đề xuất giá; provider chọn giá cuối cùng; một fixed daily rate, không weekend/season/holiday price. Khóa giá khi khách tạo booking; catalog update không sửa snapshot. | C IV.4 + LEG D04 |
| BR08 | Deposit policy theo phân khúc BonBon, provider không sửa. Fee percentage chung C2C/B2C trên rent eligible; không tính thêm customer fee. Snapshot policy/rate/amount/provider/branch ở booking. | C IV.4–5; G amount/rate |
| BR09 | Ngày thuê local VN, [pickupDate,returnDate); days là hiệu 2 ngày, không hourly price; price positive, kết thúc > bắt đầu. Giữ min1/max30 ngày cũ cho MVP, chỉnh qua config review; search không giữ chỗ. | C V interval, D DD03 |
| BR10 | Search only verified published active listing/provider, xe ready/khả dụng đúng khoảng; kết quả là advisory, revalidate khi request/approve; private evidence không public. | D DD04 |
| BR11 | APPROVE-FIRST mọi loại. REQUESTED chưa giữ lịch; customer approved KYC/license, actor đúng provider/branch; approve giữ reservation nguyên tử; cạnh tranh loser HTTP 409. Pending request có thể reject/cancel; chưa chốt approve SLA được công bố. | C V; D DD05 |
| BR12 | Payment deadline 30 phút từ commit duyệt UTC; inclusive paid_at <= deadline, backend tự kiểm ngay cả worker chậm. Release expired chỉ sau commit, expiry/receipt cùng lock. Không dùng timestamp callback thay paid time. | C LEG A01–03/V |
| BR13 | Checkout server tổng tiền thuê và cọc, một checkout session/obligation group; 100% verified từng component mới CONFIRMED. Unknown query hữu hạn rồi case, no retry charge unknown; callback idempotent, ACK sau commit, late paid on inactive booking → case, không revive. | C IV.5/V/LEG A04–05 |
| BR14 | Cancel request trước approve không tiền. Sau approve: hủy và nhả lịch theo transition, lưu reason/actor; nếu đã thu hoặc UNKNOWN → reconciliation; chưa chốt phí hủy/no-show, chỉ tính/hoàn tiền khi policy được phê duyệt. | D DD06, G owner/legal |
| BR15 | Amendment versioned quote + khách/provider consent, validate schedule; không overwrite original snapshot; tăng/giảm là nghĩa vụ/adjustment riêng; old interval giữ tới commit apply, giữ extra disjoint if needed; no self-overlap. No auto-refund trả sớm. | LEG D04/C09 + D DD07; G finance |
## Handover / return / incident
| ID | Quy tắc | Nguồn |
|---|---|---|
| BR16 | Handover khi CONFIRMED, hợp đồng version có consent đúng parties, thanh toán verified đầy đủ, driver documents valid, vehicle ready; checklist ảnh, ngoại/nội thất, km, nhiên liệu/sạc, phụ kiện, giấy tờ, hư hỏng; custody unique. | LEG C01–02, D DD08; G contract legal |
| BR17 | B2C staff đúng branch assignment khi action; C2C platform STAFF được assignment, Host ghi chứng cứ xác nhận; admin cross-scope exception có lý do/evidence. Trả sớm/muộn xác nhận thực nhận, không auto thay giá. | LEG C01–05/C09 + D DD09 |
| BR18 | Return confirmed transaction nhả reservation/custody, vehicle trạng thái INSPECTION_REQUIRED tách booking; kiểm READY sau xử lý hư hỏng. Actual return và staff confirmedAt riêng, nếu thiếu chứng cứ dùng confirmedAt đánh dấu. | LEG C03–05 |
| BR19 | Trễ: cảnh báo khách kế tiếp/ops, không tự hủy/đổi contract; C06 estimate 60 phút/ceil hourly prorate/round thousand chỉ nội bộ, không thu trước gate. Correction requester≠approver, event mới bất biến. | LEG C06–08 |
| BR20 | Incident/complaint có category, severity, case owner, evidence, status; tai nạn/hư hỏng cần vận hành hỗ trợ; không tự khấu trừ hoặc kết luận trách nhiệm. | D DD10; G legal |
## Finance / deposit dispute
| ID | Quy tắc | Nguồn |
|---|---|---|
| BR21 | BonBon thu/quản lý cọc bảo đảm. Trả xe không vấn đề → khởi tạo hoàn cọc ngay (verified actual refund async); provider chỉ đề xuất khấu trừ có proof, BonBon thẩm định độc lập, khách có quyền dispute trước quyết toán. Hold chỉ disputed portion, xử lý undisputed nếu approved rule/gateway. | C IV.5; G legal/owner |
| BR22 | Sau thông báo hợp lệ, 24h dispute. Không dispute đúng hạn: auto-finalize quyết định đã qua BonBon thẩm định, có đầy đủ evidence thông báo; không tự finalize khi notice invalid. | C IV.6, D DD11 (valid notice gate) |
| BR23 | Dispute submitted valid → 48h; overdue tự chuyển Admin/manager thêm 24h; overdue lên executive thêm 24h; cuối vi phạm SLA nghiêm trọng, tiếp tục hold phần tranh chấp. SLA 24/7, starts event, không pause do contact. Internal Control độc lập readonly/masked, không xử tiền hoặc quyết định. | C IV.6 |
| BR24 | Platform fee cùng rate trên eligible rent; ghi nhận khi đơn COMPLETED; customer không trả thêm, khấu trừ provider payable. Refund sau complete điều chỉnh phí proportionate, immutable journal reversal. | C IV.4 |
| BR25 | Payout command khởi tạo ngay khi completion + finance eligibility; BonBon chịu transfer fee, retry idempotent, FINANCE manual authorized/audit. Không gửi payout thật trước gate. | C IV.4 |
| BR26 | Refund request amount <= verified refund-eligible captured minus prior/held refund, currency exact; requester≠approver, executor permission và audit, actual success phải verified proof, partial/full; Staff chỉ đề xuất. | LEG E01–04 |
| BR27 | Reconciliation chung theo E05 một ngày làm việc lịch VN configured, alert 75%, overdue Admin. Không đổi tiền/booking tự động. Dispute có clock riêng BR23. | LEG E05–06; D DD12 |
## Notification / review / governance
| ID | Quy tắc | Nguồn |
|---|---|---|
| BR28 | In-app và email verified; independent status/log. Email initial + tối đa 3 retries mỗi 5 phút; manual resend unlimited có reason/log. Cả hai fail → gọi verified phone; không answer → tối đa 3 lần gọi tổng cộng (gồm lần đầu) trong 24h, >=2h giữa các lần; UNREACHABLE + báo owner; không pause/extend SLA. | C IV.7 |
| BR29 | Review 1 per completed booking/customer; provider reply, report abuse, staff moderation with reason; reports chỉ scoped facts, không public private PII. | D DD13 |
| BR30 | Audit append-only actor/resource/action/UTC/reason/correlation/version; retention và access policy chờ legal, no hard delete money/evidence. Least privilege; private KYC; no production finance/KYC before approval. | C III/VII + LEG E07; DD14 |
| BR31 | Tách Internal Control, manager/executive escalation profiles khỏi role functional; active time-bounded assignment; không quyền edit money/dispute; manager decisions audit, executive separate identity; platform finance scope. | C IV.6 + D DD15 |
## Common invariants
Source transition/lifecycle trong 06; version/Idempotency-Key bắt buộc mutation thao tác nhạy cảm; 409 stale/concurrent; permission checked server at action. Không tự giả nguồn chứng cứ, policy amounts, role, ownership hoặc paidAt. Data time UTC, calendar VN local, VND integer Decimal. Every production money command blocked until owner/legal/merchant gates.
