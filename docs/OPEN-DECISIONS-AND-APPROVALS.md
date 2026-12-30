# Open decisions and approvals
Statuses retained from 10; no rates/amounts invented. Decisions can be versioned configuration disabled by default.
| ID/status | Issue, alternatives → recommendation & reason | DB / API | Financial / legal effects |
|---|---|---|---|
| AP01 OWNER_APPROVAL_REQUIRED | Prompt 11 đã triển khai Platform Fee Policy đồng nhất C2C/B2C (basis points), Snapshot bất biến và Fee Adjustment. Chưa phê duyệt tỷ lệ phí cụ thể production, cơ sở làm tròn/thuế. | platform_fee_policy_version, platform_fee_snapshot / finance/platform-fees | fee/revenue/invoices |
| AP02 OWNER_APPROVAL_REQUIRED | fixed segment vs rate band → approved segment table; owner cannot edit | policy_version/deposit obligations / checkout | deposit liability, cap; legality AP05 |
| AP04a OWNER_APPROVAL_REQUIRED | free vs timed cancellation/no-show → approved matrix, no deduction default | cancellation event/case / cancel | liability/compensation |
| AP04b OWNER_APPROVAL_REQUIRED | full vs partial refund by circumstances → approved matrix, dual finance & verified proof; Prompt 10 đã dựng Refund Module + Policy Versioning + Mock Gateway, chưa kích hoạt chính sách tự động | refund/refund_attempt/refund_policy_version / finance/refunds | customer refund/reversal |
| AP04c OWNER_APPROVAL_REQUIRED | early/late, grace/charge options → legacy C06 internal estimate only until approval | actual return/correction / return, dispute | no auto charge/refund |
| AP04d OWNER_APPROVAL_REQUIRED | immediate initiation once eligible (confirmed) vs holds eligibility details → define eligibility/receiver/offset policy | payout command/journal / payout | transfer fee borne BonBon; liability |
| AP03 LEGAL_REVIEW_REQUIRED | Prompt 10 đã triển khai lưu bằng chứng delivery `notification_delivery` (IN_APP/EMAIL độc lập, retry +5/+10/+15m, phone B1.65) và khóa auto-finalize nếu thiếu chứng cứ. Rà soát pháp lý hiệu lực thông báo/cutoff trước production. | notification_delivery/phone_contact_attempt / dispute | due process, hold disputed amount |
| AP05a LEGAL_REVIEW_REQUIRED | Tai nạn. Xem xét quy trình xử lý theo từng bên hoặc chuyển hồ sơ cho bảo hiểm. Khuyến nghị quy trình có người phụ trách, bằng chứng và đầu mối bảo hiểm vì trách nhiệm tùy vụ việc. | case_record, file_asset / incidents | Bồi thường và phân định nghĩa vụ cần rà soát. |
| AP05b LEGAL_REVIEW_REQUIRED | Bảo hiểm. So sánh bảo hiểm theo xe và theo chuyến. Khuyến nghị xác minh phạm vi, loại trừ và hiệu lực trước khi đăng xe để đối chiếu điều kiện cho thuê. | metadata bảo hiểm, verification / kiểm tra listing và hợp đồng | Chi phí, mức miễn thường và trách nhiệm bảo hiểm cần duyệt. |
| AP05c LEGAL_REVIEW_REQUIRED | Hợp đồng và nghĩa vụ pháp lý. Prompt 12 đã triển khai `rental_contract`, phiên bản bất biến, hash SHA-256 snapshot và chấp thuận trong ứng dụng (`IN_APP_CONFIRMATION`, gắn nhãn `LEGAL_REVIEW_REQUIRED`). Chưa tích hợp chữ ký điện tử thương mại; cần rà soát pháp lý hiệu lực chấp thuận, lưu trữ bằng chứng, trách nhiệm, thu/cầm giữ tiền, giấy phép và thuế trước khi mở production. | rental_contract, rental_contract_acceptance / contracts | Rà soát hợp đồng, hiệu lực chữ ký điện tử và nghĩa vụ pháp lý trước khi mở. |
| AP06 LEGAL_REVIEW_REQUIRED | consent/storage/minimization, retention, data rights/cross-border → purpose-limited private access, legal retention | file/verification/contact, audit / upload/download/subject request | compliance; no real PII |
| AP07 OWNER_APPROVAL_REQUIRED | segments/location/pickup/time buffer & pricing bounds → freeze versioned config | vehicle/quote / search | availability/price |
| AP08 OWNER_APPROVAL_REQUIRED | privileged MFA/provisioning/on-call/IC scope → named independently assigned identities | roles/profile/audit / grants | money separation; privacy |
| AP09 LOCAL_VERIFIED / RESTORE_NOT_VERIFIED | Prompt 09 đã chuyển booking mới sang ghi trực tiếp `approved_at` và `payment_expires_at = approved_at + 30m` trong cùng transaction duyệt (không còn phụ thuộc `pg_xact_commit_timestamp`), đồng bộ hết hạn payment mở và kiểm thử cạnh tranh trên PostgreSQL local. Còn diễn tập restore production. | booking/reservation/payment / approve+checkout+ipn | Chặn xác nhận booking khi chưa thu đủ cả tiền thuê & cọc. |
| AP10 NOT_VERIFIED | Prompt 09 đã triển khai VNPay Adapter v2.1.0 (HMAC-SHA512, IPN `00/01/02/04/97/99`) và kiểm thử Mock Gateway + integration cục bộ. Chưa có credentials để xác minh trực tiếp với VNPay Sandbox thật; chưa triển khai refund/payout sandbox. | payment/attempt/webhook/exception / checkout+ipn | Không mở production khi chưa có sandbox proof & phê duyệt. |
| AP11 OWNER_APPROVAL_REQUIRED | email/storage/callback staffing & verified contact/OTP provider → approve consent/proof & staffing; B1.65 confirmed only | delivery/contact challenge / verify/notice | no SLA extension |
| AP12 OWNER_APPROVAL_REQUIRED | leave legacy archive vs selective migration → separate mapping/consent/reconciliation approval | mapping staging / migration only | financial/PII risk |
| AP13 NOT_VERIFIED | PostgreSQL cục bộ, npm và cấu hình Compose đã xác minh. Còn thử container, backup/restore và phê duyệt RPO/RTO. So sánh diễn tập khôi phục cluster và diễn tập theo bản sao lưu để đo dữ liệu mất và thời gian phục hồi. | infra, backup / readiness | Gate vận hành và khôi phục dữ liệu. |
| AP14 CONFIRMED / SOURCE_RECONSTRUCTION_REQUIRED | Chủ dự án xác nhận đã chốt B1.1–B1.65 và cho phép tiếp tục Prompt 05 từ nguồn hiện có. Danh mục ghi riêng 45 mã thiếu nguồn nội dung. | [Danh mục B1](business-analysis/CONFIRMED-BUSINESS-DECISIONS-B1.md) | Giữ các policy tài chính và pháp lý đang chờ phê duyệt. |
| AP15 OWNER_APPROVAL_REQUIRED | search ranking, support SLA general, review moderation and report precision → scoped/evidence-based defaults only after review | reports/review / search | moderation/privacy |
| AP16 LEGAL_REVIEW_REQUIRED / OWNER_APPROVAL_REQUIRED | legacy 5y proposed vs class-schedule → legal retention & owner approval | legal holds/archive / subject requests | retain evidence until authorized |
| AP17a CONFIRMED | Bằng chứng sự cố Prompt 13: ảnh và PDF, lưu trong DB, tải qua API có kiểm tra quyền. Chủ dự án duyệt 24/12/2026. | case_evidence, evidence_blob / upload, download | dữ liệu nhạy cảm nằm trong DB và bản sao lưu |
| AP17b OWNER_APPROVAL_REQUIRED | Video, signed URL, object storage: **chưa triển khai**, hoãn. Cần chọn nơi lưu, dung lượng, chi phí, thời hạn link. | adapter `EvidenceStorage` | quyền riêng tư, chi phí |
| AP17c OWNER_APPROVAL_REQUIRED | SLA tiếp nhận sự cố nghiêm trọng. Chưa đặt `INCIDENT_CRITICAL_ACK_MINUTES` nên chuyển cấp không chạy. | vehicle_incident.escalated_at / worker | trực và ứng cứu |
| AP17d OWNER_APPROVAL_REQUIRED | Quy tắc tự khóa xe khi CRITICAL hoặc xe không chạy an toàn; khách chỉ tự khóa khi đang giữ xe. Đang dùng làm mặc định an toàn, cần duyệt. | vehicle_safety_flag | mất doanh thu của provider khi xe bị khóa |
| AP17e OWNER_APPROVAL_REQUIRED | Giữ tiền provider khi có sự cố: **chưa triển khai**. | provider_payout | nghĩa vụ giải ngân |
| AP17f OWNER_APPROVAL_REQUIRED | Xử lý booking sắp tới của xe bị khóa: hệ thống chỉ báo STAFF và provider, không tự hủy hay hoàn tiền. | booking / affectedBookings | hoàn tiền, đổi xe |
| AP17g OWNER_APPROVAL_REQUIRED / LEGAL_REVIEW_REQUIRED | Phương pháp định giá hư hỏng, mức bồi thường tối đa, khoản khách phải chịu, khấu trừ bảo hiểm. Hệ thống chỉ ghi số có chứng từ. | incident_cost_record, incident_resolution | trách nhiệm tài chính |
| AP17h LEGAL_REVIEW_REQUIRED | Điều khoản bảo hiểm C2C/B2C, loại bảo hiểm bắt buộc theo mô hình, trách nhiệm pháp lý giữa các bên. `VERIFIED` chỉ là đối chiếu tài liệu. | vehicle_insurance_policy, insurance_claim | phạm vi bồi thường |
| AP17i LEGAL_REVIEW_REQUIRED | Thời hạn lưu hồ sơ tai nạn; chia sẻ cho bảo hiểm hoặc cơ quan chức năng; dữ liệu cá nhân và thương tích. Hiện không xóa, không có luồng chia sẻ ra ngoài. | case_evidence, incident_event | tuân thủ dữ liệu cá nhân |
| AP18a OWNER_APPROVAL_REQUIRED | Bằng chứng Prompt 10 và 12 nay chỉ nhận ảnh và PDF tối đa 4 MB; bỏ `text/plain` và `video/mp4`. Đang dùng làm mặc định an toàn, cần xác nhận. | deposit_deduction_evidence, vehicle_handover_evidence, vehicle_return_evidence | loại bằng chứng khách và provider có thể nộp |
| AP18b OWNER_APPROVAL_REQUIRED | Chính sách khóa đăng nhập và thông báo khi đăng ký trùng liên hệ (SEC15, SEC18). | auth | khách bị khóa tạm, lộ liên hệ tồn tại |
| AP18c OWNER_APPROVAL_REQUIRED | Dịch vụ quét virus: chọn nhà cung cấp, chi phí, và việc tệp của khách có rời hệ thống không (cần LEGAL_REVIEW_REQUIRED). | upload | mã độc trong tệp, quyền riêng tư |
| AP18d OWNER_APPROVAL_REQUIRED | Khấu trừ sau khi cọc đã hoàn; quy tắc hai người duyệt refund (SEC22, SEC23). | deposit_deduction, refund | kiểm soát tài chính |
| AP18e OWNER_APPROVAL_REQUIRED | Khóa mã hóa tài khoản ngân hàng riêng và cách chuyển dữ liệu cũ (SEC16). | provider_bank_account | bắt buộc trước production |
| AP18f OWNER_APPROVAL_REQUIRED | Refund chưa rõ kết quả có được chạy lại trước khi đối soát không (SEC24); hạch toán cọc và hoàn tiền vào sổ cái (SEC28). | refund, finance_ledger | hoàn tiền hai lần, số dư cọc sai |
| AP18g OWNER_APPROVAL_REQUIRED | HANDOVER_STAFF có được xem hợp đồng và chi tiết chuyến không (SEC29). | rentals | quyền xem dữ liệu |
| AP19a OWNER_APPROVAL_REQUIRED | ADMIN đang được duyệt, thực hiện và đối soát hoàn tiền như FINANCE (`REFUND-WORKFLOW.md`), trong khi giải ngân chỉ FINANCE làm được. Prompt 15 yêu cầu ADMIN không vượt FINANCE. Khuyến nghị giới hạn cho FINANCE; hiện chưa đổi. | refund / finance/refunds | kiểm soát tài chính, tách nhiệm vụ |

**Cập nhật Prompt 15 (30/12/2026), chưa mục nào được duyệt.** AP02 chặn mọi thanh toán thật: đã có điểm nối `DEPOSIT_POLICY`, chưa có mức cọc. AP06, AP08, AP16 chặn luồng nộp và duyệt CCCD/GPLX. AP04d và AP18f cần chốt bên chịu phần hoàn tiền thuê sau khi hoàn thành chuyến. [Báo cáo](implementation/PROMPT-15-REPORT.md).

**Cập nhật Prompt 14.1 (24/12/2026), chưa mục nào được duyệt:**

| Mục | Trạng thái | Đã làm | Tài liệu |
|---|---|---|---|
| AP18a | PENDING_OWNER_APPROVAL | Rà soát mọi endpoint; phát hiện WebP nằm ngoài đề xuất JPEG, PNG, PDF | [Tệp](security/FILE-UPLOAD-SECURITY.md) |
| AP18b | PENDING_OWNER_APPROVAL | Phân tích, audit khi bị khóa, chống làm đầy bộ đếm | [Đăng nhập](security/AUTHENTICATION-SESSION.md) |
| AP18c | PENDING_OWNER_APPROVAL, PENDING_LEGAL_REVIEW, BLOCKED_EXTERNAL_DEPENDENCY | Thiết kế | [Quét virus](security/VIRUS-SCANNING.md) |
| AP18d | PENDING_OWNER_APPROVAL | Tái hiện rủi ro; sửa lỗi tính trùng SEC25 | [Hoàn tiền](security/REFUND-DEDUCTION-REVIEW.md) |
| AP18e | PENDING_OWNER_APPROVAL | Thiết kế, cảnh báo khi thiếu khóa | [Khóa](security/BANK-KEY-MANAGEMENT.md) |
| AP17b–AP17i | Không đổi | | |

Quyết định kỹ thuật `DELEGATED_DECISION` gồm npm workspaces, năm bảng Foundation, PostgreSQL 17 cục bộ, Prisma và không cần Redis. B1.65 `CONFIRMED` theo MP02. Mốc giờ từ lần gọi đầu tiếp tục theo DD26 `DELEGATED_DECISION`. Các đề xuất tài chính và pháp lý trong bảng vẫn chờ phê duyệt hoặc rà soát theo trạng thái từng mục.

## Backlog bảo mật

| ID | Vấn đề | Phạm vi | Trạng thái |
|---|---|---|---|
| SEC01 | API lưu MIME do client khai mà không kiểm tra nội dung tệp. | Bằng chứng khấu trừ cọc và khiếu nại (Prompt 10), bàn giao và trả xe (Prompt 12) | **RESOLVED** 24/12/2026: mọi endpoint đã kiểm tra nội dung và quyền theo hồ sơ, có test. [Chi tiết](security/FILE-UPLOAD-SECURITY.md) |
| SEC02–SEC13 | Phát hiện trong Prompt 14 | [Danh sách](security/SECURITY-BASELINE.md) | RESOLVED |
| SEC19, SEC25–SEC27 | Xử lý trong Prompt 14.1 | [Danh sách](security/SECURITY-BASELINE.md) | RESOLVED |
| SEC14–SEC18, SEC20–SEC24, SEC28, SEC29 | Phát hiện trong Prompt 14 và 14.1 | [Danh sách](security/SECURITY-BASELINE.md) | Chờ quyết định hoặc hạ tầng |
