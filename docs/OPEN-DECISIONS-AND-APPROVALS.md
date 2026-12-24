# Open decisions and approvals
Statuses retained from 10; no rates/amounts invented. Decisions can be versioned configuration disabled by default.
| ID/status | Issue, alternatives → recommendation & reason | DB / API | Financial / legal effects |
|---|---|---|---|
| AP01 OWNER_APPROVAL_REQUIRED | shared fixed % vs tiers → shared % already confirmed; approve numerical rate, eligible base/rounding/tax | policy_version, fee snapshot / quote, fee | fee/revenue/invoices |
| AP02 OWNER_APPROVAL_REQUIRED | fixed segment vs rate band → approved segment table; owner cannot edit | policy_version/deposit obligations / checkout | deposit liability, cap; legality AP05 |
| AP04a OWNER_APPROVAL_REQUIRED | free vs timed cancellation/no-show → approved matrix, no deduction default | cancellation event/case / cancel | liability/compensation |
| AP04b OWNER_APPROVAL_REQUIRED | full vs partial refund by circumstances → approved matrix, dual finance & verified proof | money_command/journal / refund | customer refund/reversal |
| AP04c OWNER_APPROVAL_REQUIRED | early/late, grace/charge options → legacy C06 internal estimate only until approval | actual return/correction / return, dispute | no auto charge/refund |
| AP04d OWNER_APPROVAL_REQUIRED | immediate initiation once eligible (confirmed) vs holds eligibility details → define eligibility/receiver/offset policy | payout command/journal / payout | transfer fee borne BonBon; liability |
| AP03 LEGAL_REVIEW_REQUIRED | inapp/email evidence vs receipt ⇒ legal valid notice, cutoff; no finalize without proof | delivery/dispute / notice, dispute | due process, hold disputed amount |
| AP05a LEGAL_REVIEW_REQUIRED | Tai nạn. Xem xét quy trình xử lý theo từng bên hoặc chuyển hồ sơ cho bảo hiểm. Khuyến nghị quy trình có người phụ trách, bằng chứng và đầu mối bảo hiểm vì trách nhiệm tùy vụ việc. | case_record, file_asset / incidents | Bồi thường và phân định nghĩa vụ cần rà soát. |
| AP05b LEGAL_REVIEW_REQUIRED | Bảo hiểm. So sánh bảo hiểm theo xe và theo chuyến. Khuyến nghị xác minh phạm vi, loại trừ và hiệu lực trước khi đăng xe để đối chiếu điều kiện cho thuê. | metadata bảo hiểm, verification / kiểm tra listing và hợp đồng | Chi phí, mức miễn thường và trách nhiệm bảo hiểm cần duyệt. |
| AP05c LEGAL_REVIEW_REQUIRED | Hợp đồng và nghĩa vụ pháp lý. So sánh mẫu theo nhóm nhà cung cấp và mẫu chung có phụ lục. Khuyến nghị mẫu có phiên bản và phụ lục theo trường hợp để truy vết đồng thuận. | versioned terms, consent, evidence / contract | Rà soát hợp đồng, trách nhiệm, thu/cầm giữ tiền, giấy phép và thuế trước khi mở. |
| AP06 LEGAL_REVIEW_REQUIRED | consent/storage/minimization, retention, data rights/cross-border → purpose-limited private access, legal retention | file/verification/contact, audit / upload/download/subject request | compliance; no real PII |
| AP07 OWNER_APPROVAL_REQUIRED | segments/location/pickup/time buffer & pricing bounds → freeze versioned config | vehicle/quote / search | availability/price |
| AP08 OWNER_APPROVAL_REQUIRED | privileged MFA/provisioning/on-call/IC scope → named independently assigned identities | roles/profile/audit / grants | money separation; privacy |
| AP09 NOT_VERIFIED | marker actual commit & exclusion contention/restore → DB proof mandatory before booking | reservation/marker / approve+checkout | prevent wrongful expiry/double rent |
| AP10 NOT_VERIFIED | signed paidAt + lookup/idempotency/refund/payout sandbox proof → verified partner docs/sandbox | attempt/receipt/commands / webhook | no real funds |
| AP11 OWNER_APPROVAL_REQUIRED | email/storage/callback staffing & verified contact/OTP provider → approve consent/proof & staffing; B1.65 confirmed only | delivery/contact challenge / verify/notice | no SLA extension |
| AP12 OWNER_APPROVAL_REQUIRED | leave legacy archive vs selective migration → separate mapping/consent/reconciliation approval | mapping staging / migration only | financial/PII risk |
| AP13 NOT_VERIFIED | PostgreSQL cục bộ, npm và cấu hình Compose đã xác minh. Còn thử container, backup/restore và phê duyệt RPO/RTO. So sánh diễn tập khôi phục cluster và diễn tập theo bản sao lưu để đo dữ liệu mất và thời gian phục hồi. | infra, backup / readiness | Gate vận hành và khôi phục dữ liệu. |
| AP14 CONFIRMED / SOURCE_RECONSTRUCTION_REQUIRED | Chủ dự án xác nhận đã chốt B1.1–B1.65 và cho phép tiếp tục Prompt 05 từ nguồn hiện có. Danh mục ghi riêng 45 mã thiếu nguồn nội dung. | [Danh mục B1](business-analysis/CONFIRMED-BUSINESS-DECISIONS-B1.md) | Giữ các policy tài chính và pháp lý đang chờ phê duyệt. |
| AP15 OWNER_APPROVAL_REQUIRED | search ranking, support SLA general, review moderation and report precision → scoped/evidence-based defaults only after review | reports/review / search | moderation/privacy |
| AP16 LEGAL_REVIEW_REQUIRED / OWNER_APPROVAL_REQUIRED | legacy 5y proposed vs class-schedule → legal retention & owner approval | legal holds/archive / subject requests | retain evidence until authorized |

Quyết định kỹ thuật `DELEGATED_DECISION` gồm npm workspaces, năm bảng Foundation, PostgreSQL 17 cục bộ, Prisma và không cần Redis. B1.65 `CONFIRMED` theo MP02. Mốc giờ từ lần gọi đầu tiếp tục theo DD26 `DELEGATED_DECISION`. Các đề xuất tài chính và pháp lý trong bảng vẫn chờ phê duyệt hoặc rà soát theo trạng thái từng mục.
