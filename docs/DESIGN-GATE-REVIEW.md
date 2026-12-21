# Master Prompt 02 — Design Gate Review
Ngày 19/12/2026. Baseline MP01 17 báo cáo + SQL/Prisma/OpenAPI. Gate outcome: **PARTIALLY_COMPLETED** — review tĩnh hoàn tất; chỉ cho phép Phase 3 foundation không tiền/PII. Không release marketplace.
## Evidence
Workspace `C:\Users\Nam\Downloads\ShowroomXe`; BonBon riêng. Trước khi thay đổi: không Git repo ở root hoặc BonBon; 23 entries ZIP khớp hash tài liệu; 319 hash legacy khớp; Node v24.16.0, npm 11.13.0, git có sẵn; docker/psql không tìm thấy; registry npm ENOTFOUND (thực chạy npm view). Baseline hash `evidence/mp02-before.json`.
## Findings (12 nhóm; 6 blockers đối với module liên quan)
| ID | Severity | Finding / evidence | Resolution |
|---|---|---|---|
| DG01 | HIGH | BR28/DD26/UC24/AC24 ghi 1+3 callback, MP02 B1.65 giới hạn tổng 3 | FIXED design 02/03/05/07/11; test pure rule; runtime notification chưa chạy |
| DG02 | HIGH | B1.1–B1.64 separate signed source chưa tìm được; AP14 | OPEN; MP02 B1.65 nguồn confirmed, không giả định 64 quy tắc khác |
| DG03 | HIGH | 41 Prisma scalar mappings thiếu relations; custom SQL constraints chưa chạy | OPEN target; foundation schema riêng 5 bảng có relations + migration; không db push draft |
| DG04 | HIGH | exclusion reservation có nhưng exact commit proof/parallel test chưa chạy | OPEN AP09; chặn booking/checkout; design transaction review |
| DG05 | CRITICAL | money aggregate, refund cap, ledger balance, merchant evidence chưa được enforce/test | OPEN AP01–05/AP10; không có payment/payout/refund route runtime |
| DG06 | CRITICAL | tenant identity listing/provider & amendment cross-booking FK chưa đủ; scope resolver chưa test | OPEN target; design constraints đề xuất cụ thể, chưa migrate; only self read in foundation |
| DG07 | HIGH | all 61 API generic Result; thiếu cụ thể response and operation-specific validation | OPEN target; 4 foundation endpoints + technical health scoped contract; không tạo 61 stubs trả success |
| DG08 | HIGH | OTP challenges/password reset/profile/review reply/audit version model gaps | OPEN AP06/AP11; no signup/real contact/KYC; seed synthetic verified only |
| DG09 | HIGH | privileged bootstrap, rate limit distributed, audit writer separation, GDPR/legal retention unresolved | OPEN AP06/AP08; no privileged runtime or external storage |
| DG10 | MEDIUM | security baseline phrase “All tested” contradicted NOT_RUN | FIXED 08 docs; report actual tests only |
| DG11 | HIGH | API search geometry and pagination details missing; 36/41 target tables not foundation | OPEN AP07/AP15; no fleet/search runtime |
| DG12 | BLOCKER ENV | npm registry ENOTFOUND; Docker/psql missing | OPEN AP13; scaffold + offline tests only; runtime, DB/migration not verified |
Review coverage: 25 UC, 31 BR, 25 AC and 61 operations, 41 tables cross-reference in companion reports; static relationships not implementation proof. B1.65 changes explicitly sourced MP02; otherwise confirmed rules unchanged. 2 design fixes (DG01/DG10), 10 open. Critical issues block affected business modules, not independent foundation.
## Approval gate
See OPEN-DECISIONS-AND-APPROVALS; do not activate funds, KYC, role admin, provider/branch mutations, booking until applicable approval + DB/API tests. Current work: source scaffold dev-only.

## Tái kiểm tra ngày 21/12/2026

- Đường dẫn workspace `C:/Users/Nam/Downloads/ShowroomXe`. BonBon có Git riêng, nhánh `main` chưa có commit và chưa cấu hình remote. Workspace cha không có Git tại thời điểm kiểm tra. Baseline có 78 tệp BonBon trong danh sách Git, gồm cả tệp chưa được theo dõi.
- ZIP có 23 mục. 13 mục trùng SHA-256 và 10 mục khác cả sau khi chuẩn hóa xuống dòng. Dùng các tệp giải nén hiện hành trong `docs` cho review. Các khác biệt gồm 02/03/05/07/08/10/11 và ba đặc tả OpenAPI/Prisma/SQL. Giữ ZIP làm bản lưu Phase 1. `docs/evidence/mp02-resume-before.json` ghi hash ZIP, danh sách sai khác và baseline.
- Giữ 12 nhóm phát hiện lịch sử. DG01 và DG10 đã sửa. DG06 đã có hai composite FK trong SQL hiện hành và được xác minh bằng PostgreSQL. Phần còn mở của DG06 là quyền tenant/branch ở API và hiệu lực quyền khai thác khi chuyển xe. DG04 đã chứng minh exclusion theo xe, tranh chấp đồng thời và truy xuất giờ commit từ marker trên PostgreSQL. Vòng đời reservation ở API và phục hồi bằng chứng vẫn mở. DG05 vẫn là chặn tài chính.
- DG12 đã khắc phục quyền truy cập npm và runtime PostgreSQL cục bộ. Môi trường chưa có Docker Engine. AP13 giữ mở cho chạy container và backup/restore. DG02 giữ mở vì không tìm được nguồn riêng B1.1–B1.64 trong workspace và tệp đính kèm. B1.65 đã có dấu vết đến BR28/DD26/UC24/AC24 và OpenAPI.
- Review tĩnh bao phủ 25 UC, 31 BR, 26 quyết định DD, 25 AC, 41 bảng và 61 API. Cổng thiết kế vẫn **PARTIALLY_COMPLETED** cho marketplace. Phase 3 chỉ dùng phạm vi Foundation đã thiết lập. Kết quả thực thi và điều kiện nghiệm thu nằm trong [TEST-REPORT.md](TEST-REPORT.md) và [PHASE-3-SETUP-REPORT.md](PHASE-3-SETUP-REPORT.md).
