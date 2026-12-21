# Báo cáo hoàn tất Master Prompt 01 — 19/12/2026

## Kết quả
Thiết kế nghiệp vụ/kiến trúc đã lập tại BonBon/docs riêng. Không chỉnh sửa legacy, không viết application/business code, không chạy migration, không thanh toán thật, không KYC thật. G1/G2 chờ owner review và AP gates; G3 chưa bắt đầu.

## Tám báo cáo Phase 0 (tóm tắt)
| Báo cáo | Nội dung chính |
|---|---|
| CURRENT-SYSTEM-AUDIT | .NET 8/EF SQLite, JS/WinForms, 13 controllers; dữ liệu 131 user, 20 xe, 31 rental, 71 sale; rủi ro race, dữ liệu lịch sử thiếu snapshot, quyền/admin và gateway. |
| BUSINESS-MIGRATION-MATRIX | Giữ nghiệp vụ thuê/availability/handover, tài khoản, đối soát; thiết kế lại thành marketplace C2C/B2C, phân quyền marketplace, KYC/fee/deposit/payout; dừng sale. |
| TECHNICAL-MIGRATION-PLAN | Tách project, tái xây dựng Next/Nest/PostgreSQL, giữ legacy readonly, migration theo module, tests concurrency/finance, không bê nguyên controller/desktop. |
| PROPOSED-ARCHITECTURE | Modular monolith, API REST, frontend web, database giao dịch, worker, storage, audit/outbox; migration từ SQLite sang PostgreSQL; Redis optional. |
| DATABASE-STRATEGY | Mapping legacy→target, 13 xe ứng viên chưa bán, 7 sold không active; 28/31 đơn thiếu snapshot cần quarantine, 3 pending payment cần đối soát, sale archive, kiểm quyền và evidence. |
| OPEN-DECISIONS | O01–O30 các quyết định business/finance/legal/technical; MP01 đã chốt phần lớn mechanics, tiền cụ thể và proof còn gate. |
| IMPLEMENTATION-ROADMAP | Phase 0 audit → 1 business → 2 architecture/DB → 3 foundation → 4 fleet/search → 5 booking → 6 payment → 7 handover → 8 incident → 9 frontend → 10 integration/production, gate mỗi phase. |
| REMOVED-FEATURES | Loại mua/bán xe khỏi runtime, cọc mua và balance, sale UI/API/schema; không xóa legacy; shared payment/refund/audit giữ và refactor. |

## Tài liệu và quyết định
85 legacy Markdown được kiểm kê (evidence/legacy-doc-catalog.json). Đọc tập trung 8 Phase 0, sổ quyết định cuối A–E, tài liệu payment/known issues/handover. Không tìm thấy B1 marketplace riêng; B1 mua xe cũ không áp dụng. Dùng MP01 như nguồn mới nhất. BR01–31, DD01–26, AP01–16: xem 02–03, 10; giữ A01–05, A06/C01–09/D04–05/E01–07 chỉ tương thích, no purchase. IC profile readonly, exact approval marker và custom exclusion, independent rent/deposit ledger, branch custody, no Redis default là quyết định thiết kế được ghi rõ.

## Kiến trúc, DB, API
17 Markdown 00–16, 3 design drafts (SQL, Prisma, OpenAPI). 25 use case UC01–25 và 25 AC tương ứng; 61 operation trên 59 API paths, đủ 25 UC bằng x-use-cases; 41 SQL tables / 41 Prisma scalar models. Mermaid architecture, sequence và ERD trong 12–13. Kiểm chứng tĩnh: evidence/verification.json; JSON parse PASS, UC/AC và tên table/model khớp. Không có test runtime, OpenAPI schema linter hay Prisma validation; các FK/check/exclusion/partial indexes thuộc SQL, Prisma relations cần bổ sung. Các aggregate lock/ledger invariants chưa triển khai. Draft chưa chứng minh migration chạy trên PG, timestamp commit từ marker bắt buộc thử nghiệm.

## Bảo toàn hệ thống cũ
SHA-256 trước/sau đối chiếu 319 file legacy (docs/source/config/tests/uploads/SQLite+WAL/SHM; loại build/cache/log), 0 thay đổi và 0 mất file trong tập kiểm tra. Không tuyên bố hash toàn bộ file ngoài manifest. Không rerun test legacy; số test lịch sử chỉ để tham khảo.

## Owner review tiếp theo
Chốt AP01 fee/rate/rounding, AP02 deposit matrix, AP03 notice/dispute legal, AP04 cancel/refund/payout, AP05–06 legal/privacy, AP07–08 scope và privileged profile, AP11–12 provider/legacy decisions; chứng minh AP09/10/13 technical proof trong sandbox và thực hiện G3 theo 15. Không dùng dữ liệu/tiền thực trước khi gate liên quan được duyệt.
