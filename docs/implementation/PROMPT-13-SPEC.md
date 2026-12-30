> **Phạm vi đã điều chỉnh, chủ dự án duyệt ngày 24/12/2026:** bằng chứng chỉ gồm ảnh và PDF, lưu trong PostgreSQL, tải qua API có kiểm tra quyền. Video, signed URL và object storage (các mục nhắc tới bên dưới) hoãn sang giai đoạn sau và **chưa được triển khai**.

# MASTER PROMPT 13 — ACCIDENT, INCIDENT & INSURANCE MANAGEMENT + TOKEN-EFFICIENT CLAUDE SKILLS

Bạn đang tiếp tục phát triển:

**BonBon — C2C + B2C Self-drive Car Rental Marketplace**

Workspace:

`C:\Users\Nam\Downloads\ShowroomXe\BonBon`

Stack:
- Next.js App Router + TypeScript
- NestJS REST API
- PostgreSQL + Prisma
- Modular Monolith
- JWT + RBAC
- Docker Compose
- Unit / PostgreSQL Integration / Playwright E2E

Đã hoàn thành theo báo cáo:
- Prompt 06: Search, Availability, Vehicle Detail.
- Prompt 07: Pricing & Rental Policies.
- Prompt 08: Booking & Approve-first.
- Prompt 09: Payment & Gateway.
- Prompt 10: Refund, Deposit Deduction & Dispute.
- Prompt 11: Platform Fee, Provider Payout & Finance.
- Prompt 12: Contract, Vehicle Handover & Return.

Không được giả định các module hoạt động đúng chỉ dựa trên báo cáo. Phải đọc code thực tế trước khi tích hợp.

---

# PART A — INSTALL CLAUDE CODE SKILLS

## A1. Mục tiêu

Trước khi triển khai Prompt 13, thiết lập project-level skills để:
- Giảm việc phải đọc lại tài liệu dài ở mỗi phiên Claude.
- Tái sử dụng quy tắc dự án.
- Giảm prompt lặp lại.
- Tăng tính nhất quán khi triển khai.
- Không nạp toàn bộ tài liệu vào context khi không cần thiết.

Skills phải được cài trong:

`.claude/skills/`

Không cài vào thư mục global của người dùng.

## A2. Nguồn GitHub

Chỉ sử dụng repository chính thức:

`https://github.com/anthropics/skills`

Skill upstream cần lấy:

`skills/webapp-testing/`

Đây là skill phục vụ Playwright và kiểm thử ứng dụng web.

Quy trình:

1. Kiểm tra skill đã tồn tại chưa.
2. Clone repository vào thư mục tạm bên ngoài workspace BonBon.
3. Đọc README, SKILL.md và LICENSE của skill cần dùng.
4. Kiểm tra nội dung và script đi kèm trước khi sử dụng.
5. Chỉ copy đúng thư mục `skills/webapp-testing/`.
6. Giữ nguyên LICENSE và các file cần thiết.
7. Không cài toàn bộ marketplace.
8. Không chạy script từ repository trước khi hiểu tác dụng và kiểm tra tính an toàn.

Nếu GitHub không truy cập được, báo rõ và không tự tạo bản giả rồi ghi là đã cài.

## A3. Tạo skill bonbon-project-guardrails

Tạo:

`.claude/skills/bonbon-project-guardrails/SKILL.md`

Mục đích: áp dụng khi làm việc với bất kỳ module nào của BonBon.

Nội dung phải ngắn, có thể tái sử dụng, không sao chép nguyên văn toàn bộ tài liệu dự án.

Các quy tắc bắt buộc:

- Không chỉnh sửa dự án ShowroomXe cũ.
- Không reset, clean hoặc ghi đè thay đổi chưa commit.
- Không tự động commit.
- Trước khi sửa code phải kiểm tra git status và diff.
- Đọc đúng module liên quan, không đọc lại toàn bộ dự án.
- Dùng service/module hiện có, tránh duplicate implementation.
- Không tạo migration sửa ngược migration đã áp dụng.
- Mọi migration mới phải tương thích bonbon_dev và bonbon_test.
- Kiểm tra RBAC theo role, resource ownership, Business ID và Branch ID.
- Không tin dữ liệu tài chính từ client.
- Không lưu secret trong source code.
- Không tự bật tích hợp production.
- Không tự quyết định nội dung pháp lý, tài chính, bảo hiểm chưa được duyệt.
- Kiểm thử bằng PostgreSQL thật khi yêu cầu integration test.
- Không báo PASS nếu chưa có kết quả thực tế.

Bổ sung hướng dẫn tiết kiệm token:

1. Đọc `PHASE-3-PROGRESS.md` trước để biết trạng thái tổng thể.
2. Chỉ đọc README và tài liệu module liên quan đến task.
3. Dùng `rg`, `grep` hoặc công cụ tìm kiếm để tìm đúng symbol, API, service, enum.
4. Không đọc toàn bộ `node_modules`, generated files, build artifacts hoặc lockfile nếu không cần.
5. Không in toàn bộ file dài ra context.
6. Ưu tiên diff ngắn và kết quả test dạng summary.
7. Khi cần ngữ cảnh từ prompt cũ, dùng báo cáo và tài liệu đã lưu thay vì yêu cầu người dùng gửi lại.
8. Khi kết thúc một giai đoạn, cập nhật tài liệu trạng thái để phiên sau chỉ cần đọc phần thay đổi.

## A4. Tạo skill bonbon-incident-ops

Tạo:

`.claude/skills/bonbon-incident-ops/SKILL.md`

Chỉ kích hoạt khi làm việc với Accident, Incident, Insurance, Vehicle Safety hoặc Damage Claim.

Skill phải nêu:

- Không tự kết luận lỗi thuộc Customer, Host, Business hoặc BonBon.
- Không tự quyết định bảo hiểm phải bồi thường.
- Không tự khấu trừ tiền đặt cọc.
- Không tự tạo mức bồi thường.
- Không tự thay đổi trạng thái tài chính.
- Không tự công khai bằng chứng hoặc hồ sơ nhạy cảm.
- Phân biệt Incident Report, Investigation và Insurance Claim.
- Bảo toàn evidence và audit trail.
- Ưu tiên an toàn con người trước việc xử lý tài chính.
- Sự cố nghiêm trọng cần chuyển người phụ trách xử lý.
- Chỉ dùng các trạng thái và policy đã được duyệt.
- Liên kết đúng Booking, Contract, Handover, Return và Finance.
- Tích hợp Deposit Deduction qua module Prompt 10, không tạo workflow song song.

Skill cần tham chiếu các tài liệu module liên quan thay vì sao chép toàn bộ nội dung của chúng.

## A5. Skill validation

Sau khi tạo:

- Kiểm tra YAML frontmatter.
- Kiểm tra tên skill hợp lệ.
- Kiểm tra description có trigger rõ.
- Kiểm tra đường dẫn.
- Kiểm tra skill có thể được Claude Code nhận diện.
- Không tạo skill trùng lặp nếu đã có skill tương đương.
- Ghi nguồn GitHub, phiên bản hoặc commit hash của upstream skill vào tài liệu quản lý skill.

Tạo:

`docs/engineering/CLAUDE-SKILLS.md`

Ghi:
- Danh sách skill.
- Nguồn.
- Mục đích.
- Khi nào kích hoạt.
- File tham chiếu.
- Cách cập nhật.
- Ước lượng phạm vi context và nguyên tắc không nạp tài liệu thừa.

Không tuyên bố đã tiết kiệm một tỷ lệ token cụ thể nếu chưa đo được.

---

# PART B — PROMPT 13: ACCIDENT, INCIDENT & INSURANCE MANAGEMENT

## B1. Mục tiêu nghiệp vụ

Triển khai module quản lý:

1. Tai nạn giao thông trong thời gian thuê xe.
2. Va chạm và hư hỏng xe.
3. Sự cố kỹ thuật.
4. Xe không an toàn để tiếp tục vận hành.
5. Mất cắp hoặc thất lạc tài sản.
6. Sự cố liên quan đến giấy tờ, thiết bị hoặc phụ kiện xe.
7. Hồ sơ yêu cầu bảo hiểm.
8. Quy trình điều tra và xử lý sự cố.
9. Theo dõi chi phí, chứng từ và quyết định xử lý.
10. Liên kết với Booking, Contract, Handover, Return, Deposit Deduction và Finance.

Phạm vi triển khai ban đầu là **incident management và insurance case management**.

Không biến BonBon thành đơn vị điều tra tai nạn, đơn vị giám định bảo hiểm hoặc cơ quan kết luận trách nhiệm pháp lý.

## B2. Nguyên tắc an toàn

Ưu tiên số một là an toàn con người.

Nếu khách hàng báo tai nạn nghiêm trọng:
- Hướng dẫn họ ưu tiên đưa người đến nơi an toàn nếu có thể.
- Khuyến nghị liên hệ cơ quan cứu hộ hoặc dịch vụ khẩn cấp chính thức phù hợp.
- Không khuyến khích tự di chuyển xe nếu có nguy cơ mất an toàn.
- Không hướng dẫn che giấu hiện trường, sửa bằng chứng hoặc thỏa thuận gian dối.
- Không bắt khách hoàn thành form dài trước khi có thể gửi cảnh báo sự cố khẩn cấp.

Ứng dụng chỉ hỗ trợ ghi nhận và điều phối thông tin. Không tuyên bố BonBon có dịch vụ cứu hộ hoặc điều phối khẩn cấp nếu chưa thực sự tích hợp.

Không thu thập dữ liệu sức khỏe hoặc thông tin cá nhân nhạy cảm vượt quá nhu cầu xử lý sự cố.

## B3. Phân loại sự cố

Thiết kế Incident Category:

- `TRAFFIC_ACCIDENT`
- `VEHICLE_COLLISION`
- `VEHICLE_DAMAGE`
- `MECHANICAL_FAILURE`
- `TIRE_OR_WHEEL_ISSUE`
- `THEFT_OR_LOSS`
- `DOCUMENT_OR_ACCESSORY_ISSUE`
- `SAFETY_ISSUE`
- `OTHER`

Thiết kế mức độ:

- `LOW`
- `MEDIUM`
- `HIGH`
- `CRITICAL`

Quy tắc:

- Người báo cáo có thể chọn mức độ sơ bộ.
- STAFF có quyền đánh giá lại mức độ.
- Mọi thay đổi mức độ phải có lý do và audit log.
- `CRITICAL` cần cảnh báo ngay đến nhóm phụ trách.
- Không tự động kết luận trách nhiệm theo mức độ sự cố.

## B4. Incident lifecycle

Thiết kế state machine phù hợp:

- `REPORTED`
- `ACKNOWLEDGED`
- `TRIAGED`
- `INVESTIGATING`
- `WAITING_FOR_EVIDENCE`
- `WAITING_FOR_PROVIDER`
- `WAITING_FOR_CUSTOMER`
- `INSURANCE_REVIEW`
- `RESOLUTION_PENDING`
- `RESOLVED`
- `CLOSED`
- `REOPENED`
- `CANCELLED`

Có thể bổ sung trạng thái nếu cần nhưng phải có transition guard.

Mọi chuyển trạng thái:
- Kiểm tra quyền.
- Kiểm tra trạng thái hiện tại.
- Lưu người thực hiện.
- Lưu timestamp.
- Lưu reason.
- Ghi event/audit.
- Chống thao tác trùng.

Không cho phép sửa lịch sử sự kiện đã ghi.

## B5. Incident reporting

Ai có thể báo cáo:

- CUSTOMER.
- C2C HOST.
- B2C OWNER/MANAGER.
- VEHICLE_MANAGER.
- HANDOVER_STAFF.
- STAFF theo quyền được cấp.

Một Incident cần liên kết nếu có thể:

- Booking.
- Contract.
- Vehicle.
- Customer.
- Provider.
- Business.
- Branch.
- Handover record.
- Return record.

Thông tin tối thiểu:

- Mã Incident.
- Người báo cáo.
- Thời gian xảy ra (ước tính hoặc chính xác).
- Thời gian báo cáo.
- Địa điểm xảy ra.
- Loại sự cố.
- Mức độ sơ bộ.
- Mô tả.
- Xe có thể tiếp tục vận hành hay không.
- Có người bị thương hay không (chỉ ghi nhận trạng thái tối thiểu cần thiết).
- Có cơ quan chức năng hoặc bảo hiểm được liên hệ hay chưa.
- Bằng chứng.
- Trạng thái xử lý.

Không bắt buộc người dùng phải biết chính xác thời điểm hoặc địa chỉ nếu họ không thể cung cấp. Cho phép ghi nhận thông tin chưa xác định.

## B6. Evidence Management

Thiết kế Evidence Management riêng, có thể tái sử dụng.

Loại evidence:

- `VEHICLE_PHOTO`
- `DAMAGE_PHOTO`
- `VIDEO`
- `POLICE_REPORT`
- `INSURANCE_DOCUMENT`
- `REPAIR_ESTIMATE`
- `REPAIR_INVOICE`
- `WITNESS_STATEMENT`
- `OTHER_DOCUMENT`

Yêu cầu:

- File phải liên kết với Incident hoặc Insurance Claim.
- Lưu uploader, timestamp, file hash, MIME type, size.
- Kiểm tra MIME type thật, không chỉ dựa vào extension.
- Giới hạn dung lượng.
- Private storage.
- Signed URL có thời hạn.
- Kiểm tra quyền trước khi tải.
- Không public URL cho CCCD, GPLX, hồ sơ bảo hiểm hoặc tài liệu nhạy cảm.
- Không cho phép sửa âm thầm evidence đã được sử dụng.
- Bổ sung evidence mới phải tạo event mới.
- Lưu audit log mọi lần xem/tải hồ sơ nhạy cảm theo chính sách phù hợp.

Không cần xây dựng hệ thống lưu trữ phức tạp nếu codebase đã có upload/storage module. Tái sử dụng module hiện có.

## B7. Vehicle Safety & Availability

Sau sự cố, xe có thể cần ngừng khai thác.

Thiết kế trạng thái vận hành phù hợp, ví dụ:

- `AVAILABLE`
- `UNDER_INSPECTION`
- `TEMPORARILY_UNAVAILABLE`
- `REPAIRING`
- `SAFETY_REVIEW_REQUIRED`

Không phá vỡ vehicle lifecycle hiện tại.

Yêu cầu:

- Incident nghiêm trọng có thể tạo safety flag.
- Xe không an toàn phải bị chặn tạo booking mới.
- Việc khóa xe phải được ghi nhận người thực hiện và lý do.
- Chỉ người có quyền phù hợp mới được mở khóa sau khi có căn cứ.
- Không tự động mở khóa chỉ vì Incident chuyển `CLOSED`.
- Nếu xe đang có booking khác, phải kiểm tra ảnh hưởng và thông báo người phụ trách.
- Không tự ý hủy booking khác hoặc tự hoàn tiền nếu chưa có quyết định phù hợp.

Đảm bảo không tạo race condition giữa Vehicle Management, Booking và Incident.

## B8. Insurance Management

Triển khai hồ sơ bảo hiểm theo xe.

Thông tin policy có thể gồm:

- Insurance provider.
- Policy number.
- Insurance type.
- Insured party.
- Covered vehicle.
- Effective date.
- Expiration date.
- Coverage summary.
- Document evidence.
- Verification status.
- Người xác minh.
- Thời điểm xác minh.

Phân loại:

- `MANDATORY_LIABILITY`
- `VOLUNTARY_MOTOR`
- `OTHER`

Verification status:

- `PENDING`
- `VERIFIED`
- `REJECTED`
- `EXPIRED`
- `REQUIRES_REVIEW`

Không tự kết luận một policy có đủ điều kiện bảo hiểm hay không chỉ dựa vào tên tài liệu.

STAFF có thể xác minh tài liệu theo quy trình nội bộ được cấp quyền.

Thông tin bảo hiểm cần được quản lý theo đúng Provider và Vehicle.

C2C:
- Host chịu trách nhiệm cung cấp và duy trì giấy tờ theo chính sách BonBon.

B2C:
- Business chịu trách nhiệm theo vai trò Provider và phải cung cấp tài liệu xe hợp lệ.

BonBon là nền tảng trung gian, không tự nhận vai trò doanh nghiệp bảo hiểm.

## B9. Insurance Claim

Tạo workflow hồ sơ yêu cầu bảo hiểm:

- `DRAFT`
- `READY_TO_SUBMIT`
- `SUBMITTED`
- `ACKNOWLEDGED`
- `UNDER_REVIEW`
- `MORE_INFORMATION_REQUIRED`
- `APPROVED`
- `PARTIALLY_APPROVED`
- `REJECTED`
- `PAID`
- `CLOSED`
- `CANCELLED`

Thông tin:
- Incident liên quan.
- Insurance policy.
- Insurance provider.
- Claim reference.
- Người tạo hồ sơ.
- Ngày gửi.
- Số tiền yêu cầu.
- Số tiền được xác nhận.
- Số tiền đã nhận.
- Currency.
- Evidence.
- Ghi chú.
- Lịch sử trạng thái.
- Quyết định và bằng chứng quyết định.

Lưu ý:
- Claim amount là số tiền đề xuất/yêu cầu, không phải khoản tiền đã được bảo hiểm chấp thuận.
- Không ghi nhận doanh thu khi mới tạo claim.
- Không tự động ghi nhận khoản bảo hiểm phải thu nếu chưa có căn cứ.
- Không tự động chuyển tiền bảo hiểm vào tài khoản BonBon.
- Ban đầu hỗ trợ theo dõi thủ công.
- Không tích hợp API hãng bảo hiểm thật nếu chưa có credentials và phê duyệt.

## B10. Responsibility & Resolution

Hệ thống chỉ ghi nhận các bên liên quan:

- CUSTOMER.
- C2C_HOST.
- B2C_BUSINESS.
- BONBON.
- INSURANCE_PROVIDER.
- THIRD_PARTY.

Có thể ghi nhận:
- Bên được yêu cầu cung cấp thông tin.
- Bên đang phụ trách xử lý.
- Bên đã gửi bằng chứng.
- Bên có quyết định hoặc văn bản xác nhận.

Không tạo field mặc định `at_fault = CUSTOMER` hoặc tự động kết luận lỗi.

Nếu cần trường trách nhiệm, dùng trạng thái:

- `NOT_ASSESSED`
- `UNDER_REVIEW`
- `DETERMINED_BY_AUTHORIZED_PARTY`
- `DISPUTED`

Mọi quyết định phải có:
- Người hoặc đơn vị ra quyết định.
- Căn cứ.
- Evidence.
- Thời điểm.
- Nguồn quyết định.
- Audit trail.

Các quy tắc pháp lý và trách nhiệm bồi thường cần `LEGAL_REVIEW_REQUIRED`.

## B11. Deposit Deduction Integration

Tích hợp module Prompt 10.

Không tạo hệ thống khấu trừ tiền đặt cọc mới.

Nếu sự cố dẫn đến đề xuất khấu trừ:
- Provider tạo đề xuất theo workflow hiện tại.
- Phải liên kết Incident.
- Có evidence.
- Có lý do.
- Có số tiền đề xuất.
- BonBon xử lý theo Deposit Deduction workflow.
- Customer vẫn có quyền dispute theo chính sách hiện tại.

Không tự động trừ tiền chỉ vì Incident được báo cáo hoặc Insurance Claim bị từ chối.

Không tính trùng cùng một khoản thiệt hại từ:
- Deposit.
- Insurance compensation.
- Customer payment.
- Provider contribution.

Cần có cơ chế đối chiếu các khoản thu hồi/chi trả để tránh bồi thường kép.

## B12. Finance Integration

Tích hợp với FinanceModule từ Prompt 11.

Ban đầu chỉ cung cấp:
- Incident cost records.
- Repair estimate.
- Repair invoice.
- Insurance claim tracking.
- Approved compensation records.
- Payment/reimbursement references.

Không tự động tạo doanh thu.
Không tự động ghi nhận khoản phải thu bảo hiểm.
Không tự động thực hiện payout.
Không tự ý giữ toàn bộ payout của Provider.

Nếu cần financial hold:
- Phải xác định chính xác khoản tiền và booking liên quan.
- Có lý do.
- Có người phê duyệt.
- Có thời hạn hoặc điều kiện giải phóng.
- Có audit log.
- Không áp dụng hold vô thời hạn bằng logic mặc định.

Những quy tắc hold và bồi thường chưa được duyệt phải được ghi `OWNER_APPROVAL_REQUIRED`.

## B13. Notification & Escalation

Tích hợp NotificationsModule từ Prompt 10.

Các sự kiện cần thông báo:

- Incident mới.
- Incident mức HIGH/CRITICAL.
- Incident được tiếp nhận.
- Yêu cầu bổ sung bằng chứng.
- Thay đổi trạng thái.
- Insurance Claim được gửi.
- Insurance Claim cần bổ sung thông tin.
- Insurance Claim có kết quả.
- Xe bị khóa khai thác.
- Xe được phép khai thác lại.

Sử dụng IN_APP và EMAIL theo hệ thống hiện có.

Không tạo notification engine thứ hai.

Với `CRITICAL`:
- Tạo cảnh báo ưu tiên cao.
- Gửi đến nhóm chịu trách nhiệm.
- Ghi nhận delivery status.
- Escalate khi không được tiếp nhận theo SLA cấu hình.
- Không tự đặt SLA pháp lý hoặc SLA tài chính chưa được duyệt.

## B14. RBAC

Phân quyền theo role và resource scope.

CUSTOMER:
- Tạo Incident thuộc booking của mình.
- Xem Incident của mình.
- Bổ sung evidence theo yêu cầu.
- Xem tiến trình phù hợp.

C2C HOST:
- Tạo và xử lý thông tin Incident liên quan xe của mình.
- Xem hồ sơ theo phạm vi được phép.
- Cung cấp evidence.
- Theo dõi insurance case.

B2C OWNER/MANAGER:
- Quản lý Incident của Business.
- Quản lý tài liệu bảo hiểm theo quyền.
- Phân công nhân viên.

VEHICLE_MANAGER:
- Xem và cập nhật thông tin vận hành xe được giao.

HANDOVER_STAFF:
- Báo cáo sự cố khi bàn giao/nhận lại xe.
- Không tự quyết định bồi thường.

STAFF:
- Tiếp nhận và phân loại Incident.
- Yêu cầu bổ sung bằng chứng.
- Xử lý theo quyền được cấp.

ADMIN:
- Quản trị theo permission hiện có.
- Không tự động có quyền thực hiện payout hoặc thay đổi ledger.

FINANCE:
- Xem dữ liệu tài chính liên quan.
- Xử lý các nghiệp vụ Finance đã được cấp.
- Không sửa bằng chứng hoặc tự kết luận Incident.

INTERNAL_CONTROL:
- Chỉ đọc và giám sát.
- Mask dữ liệu nhạy cảm.
- Không thay đổi kết quả xử lý.
- Không xử lý claim hoặc chuyển tiền.

Mọi API phải kiểm tra ownership, Business ID, Branch ID và resource scope.

Không chỉ kiểm tra role.

## B15. UI

Triển khai responsive.

Customer Portal:
- Báo cáo sự cố.
- Upload ảnh/video.
- Theo dõi Incident.
- Bổ sung bằng chứng.
- Xem thông báo và kết quả.

Provider Portal:
- Danh sách sự cố liên quan xe.
- Tiếp nhận thông báo.
- Cập nhật hồ sơ.
- Upload tài liệu bảo hiểm.
- Theo dõi claim.
- Quản lý tình trạng khai thác xe.

Staff Portal:
- Incident dashboard.
- Filter theo mức độ, trạng thái, thời gian, Provider.
- Incident detail.
- Evidence viewer có kiểm soát.
- Triaging.
- Investigation.
- Yêu cầu bổ sung bằng chứng.
- Quản lý Insurance Claim.
- Theo dõi xe đang bị khóa vì sự cố.

Finance Portal:
- Chi phí sửa chữa.
- Hồ sơ bồi thường.
- Các khoản đã được phê duyệt.
- Đối chiếu với Finance Ledger.

Internal Control:
- Chỉ đọc.
- Mask dữ liệu nhạy cảm.
- Audit trail.

Không tạo UI chỉ hiển thị dữ liệu giả trong production.

## B16. Database

Thiết kế schema phù hợp codebase thực tế.

Có thể cân nhắc:

- `vehicle_incident`
- `incident_event`
- `incident_assignment`
- `incident_evidence`
- `vehicle_safety_flag`
- `vehicle_insurance_policy`
- `insurance_claim`
- `insurance_claim_event`
- `incident_cost_record`
- `incident_resolution`

Không nhất thiết tạo đủ bảng nếu đã có bảng tương đương.

Yêu cầu:
- Foreign keys.
- Index.
- Unique constraints.
- State transition guard.
- Idempotency.
- Immutable audit events.
- Private evidence storage.
- Transaction.
- Concurrency protection.
- Không hard-delete hồ sơ đã có bằng chứng hoặc quyết định.

Migration mới phải chạy được trên `bonbon_dev` và `bonbon_test`.

Không sửa trực tiếp migration cũ đã áp dụng.

## B17. API

Tổ chức module theo convention hiện tại.

Nhóm API:

Incident:
- Create Incident.
- Get Incident.
- List Incidents.
- Update permitted information.
- Assign Incident.
- Triage.
- Change status.
- Request evidence.
- Upload evidence.
- View evidence with authorization.

Vehicle Safety:
- Create safety flag.
- Update operational status.
- Release safety flag.
- View vehicle incident history.

Insurance:
- Create/update insurance policy.
- Verify policy.
- List policies.
- Create claim.
- Update claim.
- Submit claim record.
- Record provider response.
- Close claim.

Resolution:
- Record approved resolution.
- Link Deposit Deduction.
- Link Finance reference.
- View resolution history.

Không nhận các trường status, amount, approval hoặc responsibility từ client nếu đó là dữ liệu phải được server kiểm soát.

## B18. Testing

Unit test tối thiểu:

- Create Incident.
- Classification.
- Severity escalation.
- State transition.
- Incident assignment.
- Evidence permission.
- Evidence hash and metadata.
- Vehicle safety flag.
- Block new booking for unsafe vehicle.
- Insurance policy verification.
- Insurance expiration.
- Insurance Claim lifecycle.
- Deposit Deduction integration.
- Finance integration.
- Notification integration.
- Customer ownership.
- C2C ownership.
- B2C Branch isolation.
- Internal Control read-only.
- Idempotency.
- Audit log.

PostgreSQL integration:
- Transaction.
- FK.
- Unique constraint.
- Concurrency.
- State machine guard.
- Evidence authorization.
- Vehicle lock and booking interaction.
- Deposit Deduction integration.
- Finance integration.

Playwright E2E tối thiểu:

1. Customer tạo Incident.
2. Provider xem Incident.
3. STAFF triage Incident.
4. Customer bổ sung evidence.
5. STAFF xác minh Insurance Policy.
6. STAFF tạo Insurance Claim.
7. Provider theo dõi Claim.
8. Incident nghiêm trọng khóa xe.
9. Xe bị khóa không thể tạo booking mới.
10. Người ngoài không thể truy cập Incident.
11. Internal Control chỉ đọc.
12. Incident tạo đề xuất Deposit Deduction nhưng không tự trừ tiền.

Không được bỏ test để làm cho suite xanh.

## B19. Các nội dung tuyệt đối không tự quyết định

Đánh dấu rõ trong `OPEN-DECISIONS-AND-APPROVALS.md`:

- Điều khoản bảo hiểm áp dụng cho C2C/B2C.
- Loại bảo hiểm bắt buộc theo từng loại hình kinh doanh.
- Trách nhiệm pháp lý giữa các bên.
- Mức bồi thường tối đa.
- Phương pháp định giá hư hỏng.
- Khấu trừ bảo hiểm.
- Khoản tiền khách hàng phải chịu.
- Cơ chế giữ tiền Provider khi có Incident.
- Thời hạn lưu trữ hồ sơ tai nạn.
- Chia sẻ dữ liệu cho hãng bảo hiểm/cơ quan chức năng.
- Quy định về dữ liệu cá nhân và dữ liệu nhạy cảm.
- SLA xử lý sự cố nghiêm trọng.

Các nội dung này phải có:
`OWNER_APPROVAL_REQUIRED` hoặc `LEGAL_REVIEW_REQUIRED`.

---

# PART C — TOKEN-EFFICIENT IMPLEMENTATION

Đây là yêu cầu rất quan trọng.

Người dùng sử dụng Claude Code với chi phí token đáng kể. Vì vậy:

1. Không đọc lại toàn bộ repository.
2. Không đọc lại toàn bộ tài liệu Prompt 06–12.
3. Chỉ đọc `PHASE-3-PROGRESS.md`, `OPEN-DECISIONS-AND-APPROVALS.md`, README của các module liên quan và source code thực tế cần tích hợp.
4. Dùng skill `bonbon-project-guardrails` và `bonbon-incident-ops` khi phù hợp.
5. Dùng `webapp-testing` khi chạy E2E.
6. Không in toàn bộ source code ra output.
7. Chỉ hiển thị diff summary, test summary và lỗi cần xử lý.
8. Tránh chạy lại các test không bị ảnh hưởng khi chưa có lý do.
9. Sau mỗi giai đoạn, cập nhật report để phiên tiếp theo không phải đọc lại toàn bộ lịch sử.
10. Dùng `/compact` khi context sắp đầy, giữ lại các quyết định, file đã sửa, test đã chạy và việc còn dang dở.

Chia triển khai thành các giai đoạn nội bộ:

- Stage 0: Audit workspace + install skills.
- Stage 1: Incident domain & database.
- Stage 2: Evidence & vehicle safety.
- Stage 3: Insurance policy & claim.
- Stage 4: Finance, Deposit Deduction, Notification integration.
- Stage 5: RBAC, APIs and UI.
- Stage 6: Unit, PostgreSQL integration, Playwright E2E.
- Stage 7: Documentation and handoff.

Không hỏi người dùng xác nhận từng chi tiết kỹ thuật nhỏ.

---

# PART D — DOCUMENTATION

Tạo:

`docs/modules/incidents/README.md`

`docs/modules/incidents/INCIDENT-LIFECYCLE.md`

`docs/modules/incidents/EVIDENCE-MANAGEMENT.md`

`docs/modules/incidents/VEHICLE-SAFETY.md`

`docs/modules/incidents/INSURANCE-POLICY.md`

`docs/modules/incidents/INSURANCE-CLAIM.md`

`docs/modules/incidents/FINANCE-INTEGRATION.md`

`docs/modules/incidents/RBAC.md`

`docs/modules/incidents/TEST-REPORT.md`

Tạo báo cáo:

`PROMPT-13-REPORT.md`

Cập nhật:

- `CHANGELOG.md`
- `PHASE-3-PROGRESS.md`
- `OPEN-DECISIONS-AND-APPROVALS.md`
- `docs/engineering/CLAUDE-SKILLS.md`

Báo cáo phải phân biệt:
- Đã triển khai.
- Đã kiểm thử.
- Chưa triển khai.
- Chờ cấu hình.
- Chờ OWNER phê duyệt.
- Chờ LEGAL review.

---

# PART E — ACCEPTANCE CRITERIA

Chỉ báo cáo Prompt 13 hoàn thành khi:

- Skills đã được cài và kiểm tra.
- Không làm mất thay đổi chưa commit Prompt 06–12.
- Không sửa ShowroomXe cũ.
- Module Incident hoạt động.
- Evidence có quyền truy cập an toàn.
- Vehicle Safety liên kết được Booking.
- Insurance Policy hoạt động.
- Insurance Claim workflow hoạt động.
- Deposit Deduction integration đúng.
- Finance integration không ghi nhận sai doanh thu.
- RBAC đúng resource scope.
- Unit test PASS.
- Auth unit test PASS nếu có ảnh hưởng.
- PostgreSQL integration PASS.
- Playwright E2E PASS.
- Build shared/api/web PASS.
- Migration áp dụng thành công trên bonbon_dev và bonbon_test.
- Tài liệu được cập nhật.

Nếu có lỗi, phải sửa và chạy lại test liên quan.

Không tự động commit.

Không triển khai kết nối bảo hiểm hoặc ngân hàng thật.

Không báo PASS khi chưa có kết quả.

## BẮT ĐẦU

Bắt đầu bằng Stage 0:

1. Kiểm tra workspace.
2. Kiểm tra Git status và diff.
3. Cài skill theo PART A.
4. Đọc tài liệu và source code liên quan.
5. Lập dependency map ngắn.
6. Triển khai Prompt 13 ngay khi không có blocker nghiêm trọng.

Tự quyết định các vấn đề kỹ thuật không trọng yếu theo phương án an toàn, ít phức tạp và dễ bảo trì nhất.

Chỉ yêu cầu người dùng quyết định khi gặp vấn đề pháp lý, tài chính, bảo mật hoặc thay đổi phạm vi quan trọng.

**Mục tiêu cuối cùng: hoàn thành module thực tế, kiểm thử đầy đủ, bảo toàn code hiện có và tiết kiệm token cho những phiên Claude tiếp theo.**