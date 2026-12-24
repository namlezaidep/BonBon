# Changelog BonBon

## Master Prompt 05

- Danh mục quyết định B1 đủ 65 mã, có nguồn và đánh dấu phần cần khôi phục.
- Thêm Vehicle Module C2C/B2C, ảnh và tài liệu riêng tư, quy trình STAFF, giá theo phiên bản và listing công khai.
- Migration `202612210003_vehicle_management` bổ sung ràng buộc VIN, giá bất biến và audit. Chuyển chi nhánh dùng điều kiện kiểm tra nghĩa vụ từ Prompt 07.
- Thêm Swagger v0.4.0, các trang tiếng Việt và [tài liệu bàn giao](phase-3/vehicle-management/IMPLEMENTATION-REPORT.md).

## 21/12/2026 · Master Prompt 04

| Khu vực | Thay đổi |
|---|---|
| Shared | Bổ sung 5 chức danh cố định B2C (B1.9), ma trận năng lực `BUSINESS_POSITION_CAPABILITIES` (B1.11–B1.13), state machine xác minh, chuẩn hóa tax code/branch code/VIN/engine/plate và `assessVehicleIdentityMatch` (B1.18). |
| Database | Thêm migration `202612210002_provider_management` gồm 17 bảng, composite FK, partial unique index, trigger append-only và trigger chặn tự xét duyệt (`host_verif_no_self_review`, `business_verif_no_self_review`). |
| API | Thêm `ProvidersModule` (`host`, `business`, `branch`, `employee`, `ownership` + `BranchTransferContractService`), Swagger v0.3.0, giữ nguyên `AuthModule`. |
| Web | Thêm BFF proxy `/api/providers/[...path]` và 4 trang tiếng Việt: `/host`, `/doanh-nghiep`, `/doanh-nghiep/[businessId]`, `/staff/xet-duyet`. |
| Kiểm thử | Thêm `tests/unit/provider-management.test.mjs`, `apps/api/test/provider.test.cjs`, `tests/e2e/provider.spec.ts`. |
| Tài liệu | Thêm 10 tài liệu tại `docs/phase-3/provider-management/`, cập nhật ERD, CHANGELOG và tiến độ Phase 3. |

## 21/12/2026 · Master Prompt 03

| Khu vực | Thay đổi |
|---|---|
| API | `auth` thêm identity, challenge, mock provider, JWT strategy và guard mặc định. `users` trả profile và thêm contact. `roles` kiểm quyền global và theo provider/branch, thêm endpoint cấp role giả lập có kiểm soát. |
| Database | Thêm migration `202612210001_identity_auth`, chính sách khóa account, challenge và schema lịch sử review giấy tờ. |
| Web | Thêm trang đăng ký, đăng nhập, xác minh, khôi phục, hồ sơ, quản trị tối thiểu và không đủ quyền. BFF ở `apps/web/app/api/account/[action]` giữ token trong cookie phía máy chủ. |
| Kiểm thử | Thêm `auth.unit.cjs`, `identity.test.cjs`, `tests/e2e/identity.spec.ts`. Mở rộng kiểm tra Swagger cho hợp đồng mới. |
| Tài liệu | Thêm ba hồ sơ module, rà soát bảo mật, báo cáo test, tiến độ Phase 3, cấu hình môi trường và hướng dẫn chạy. |

## 21/12/2026

Baseline trước lượt này là 78 tệp hiện hành trong danh sách Git. Nội dung đã có của Phase 1 và Design Gate được giữ làm lịch sử. Chi tiết trước/sau nằm trong [báo cáo thiết lập](PHASE-3-SETUP-REPORT.md).

### Tệp mới

| Tệp | Mục đích |
|---|---|
| `package-lock.json` | Khóa cây dependency được xác minh. |
| `apps/api/prisma7.config.ts` | Đường dẫn schema, migration và datasource cho CLI Prisma 7. |
| `apps/web/AGENTS.md` | Hướng dẫn Next.js do `next dev` tự sinh trong lần E2E. |
| `tests/database/design-review.sql` | Thử DDL, exclusion và FK trong giao dịch rollback trên database review riêng. |
| `docs/PHASE-3-SETUP-REPORT.md` | Môi trường thực tế, quyết định và trạng thái Foundation. |
| `docs/TEST-REPORT.md` | Lệnh, số liệu và giới hạn kiểm thử. |
| `docs/CHANGELOG.md` | Danh mục file trước/sau. |

### Tệp sửa

| Tệp | Mục đích |
|---|---|
| `.gitignore` | Bỏ qua declaration Next tự sinh. |
| `README.md` | Quy trình cài sạch, DB, chạy ứng dụng và test. |
| `package.json` | Giới hạn phiên bản Node, pin Effect theo CLI và chạy build shared trước E2E. |
| `apps/api/package.json` | Nâng Prisma và thêm adapter PostgreSQL. |
| `apps/api/prisma/schema.prisma` | Chuyển cấu hình URL khỏi schema sang Prisma Config. |
| `apps/api/prisma/seed.mjs` | Dùng adapter PostgreSQL, UTC và timeout cục bộ. |
| `apps/api/src/database/prisma.module.ts` | Kết nối adapter từ ConfigService, dùng UTC và timeout. |
| `apps/api/test/integration.test.cjs` | Xác nhận Swagger UI và OpenAPI JSON. |
| `scripts/db-command.mjs` | Truyền config Prisma 7 sau khi kiểm tra môi trường local. |
| `playwright.config.ts` | Chạy API và web trong E2E. |
| `tests/e2e/foundation.spec.ts` | Yêu cầu trạng thái kết nối thật. |
| `docs/DESIGN-GATE-REVIEW.md` | Kiểm tra ZIP, Git và cập nhật phát hiện DG. |
| `docs/DATABASE-DESIGN-REVIEW.md` | Đồng bộ composite FK, thứ tự khóa và kiểm chứng PostgreSQL. |
| `docs/API-DESIGN-REVIEW.md` | Bổ sung kết quả runtime và các điểm lệch của hợp đồng API. |
| `docs/SECURITY-REVIEW.md` | Bổ sung phạm vi test auth và advisory dependency. |
| `docs/OPEN-DECISIONS-AND-APPROVALS.md` | Tách phê duyệt tai nạn, bảo hiểm, hợp đồng và cập nhật AP13. |
| `docs/PHASE-3-IMPLEMENTATION-PLAN.md` | Nối baseline kế hoạch với thiết lập thực tế. |

### Dữ liệu cục bộ được bỏ qua trong Git

`.env` được tạo cho môi trường giả lập. `apps/web/next-env.d.ts` được Next sinh lại trong build/dev. `docs/evidence/mp02-resume-before.json` và `docs/evidence/mp02-resume-after.json` ghi hash và danh mục file. Dependency, build và kết quả E2E nằm trong các thư mục đã ignore. Cluster BonBon và công cụ tải để kiểm tra nằm dưới thư mục tạm hệ điều hành.
