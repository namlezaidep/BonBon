# Changelog BonBon

## Master Prompt 15

- Booking: thêm điểm nối `DEPOSIT_POLICY`; mặc định vẫn không có mức cọc (AP02). `depositStatus` phản ánh snapshot.
- Giải ngân: chuẩn bị lại lệnh bị chặn; khóa chống trùng gắn với một booking; kiểm tra khiếu nại và ngoại lệ thanh toán lúc thực hiện; không gửi lại lệnh chưa rõ kết quả; đối soát ghi phí chuyển khoản.
- Thanh toán: tiền về cho giao dịch đã đóng được ghi thành ngoại lệ chờ hoàn, không còn lỗi 500.
- Xe chờ kiểm tra sau khi trả không chuyển được chi nhánh.
- Web: tải bằng chứng bàn giao, trả xe, khấu trừ; gửi duyệt khấu trừ; tạo và đối soát hoàn tiền; chuẩn bị và đối soát giải ngân.
- Test: `system-integration.test.cjs`, năm kịch bản `system-*.spec.ts`. **Playwright nay chỉ chạy trên `bonbon_test`.** Không có migration.

## Master Prompt 14.1

- Sửa: yêu cầu hoàn cọc tự tạo trừ phần đã hoàn; che tên chủ tài khoản, tên host và ID khách với Internal Control; xác nhận bàn giao trả 409 khi hợp đồng mới chưa được chấp thuận.
- Web: CSP có nonce trong `apps/web/proxy.ts`; mọi trang render theo request.
- Đăng nhập: audit `LOGIN_THROTTLED`, bảng đếm lớn hơn; số lần và thời gian khóa không đổi.
- API cảnh báo khi thiếu `BANK_ENCRYPTION_KEY`.
- Test: `rbac-matrix.test.cjs` (1.978 phép kiểm tra), thêm test hoàn tiền đồng thời, lạm dụng đăng nhập, CSP.
- Tài liệu: thiết kế khóa ngân hàng và quét virus, rà soát hoàn tiền, [phạm vi Prompt 15](implementation/PROMPT-15-SCOPE.md). Không có migration.

## Master Prompt 14

- SEC01 đã sửa: bằng chứng khấu trừ, khiếu nại, bàn giao và trả xe được kiểm tra nội dung thật. **Đổi API:** các endpoint này nhận `multipart/form-data` thay cho JSON base64; chỉ ảnh và PDF, tối đa 4 MB.
- Sửa thêm 12 vấn đề (SEC02–SEC13): tổng khấu trừ vượt cọc, thiếu kiểm tra vai trò khi ghi nhận phí, liên kết chéo giữa các thanh toán và khiếu nại, lộ IP của khách, sửa biên bản sau xác nhận, header web, mã lỗi.
- Test: `security.test.cjs`, `evidence-rules.test.mjs`, `security.spec.ts`; Playwright chạy gộp được nhờ giãn nhịp đăng nhập trong test, giới hạn API không đổi.
- Không có migration hay thay đổi dữ liệu trên `bonbon_dev`. Tài liệu: [docs/security](security/README.md), [báo cáo Prompt 14](implementation/PROMPT-14-REPORT.md).

## Master Prompt 13

- Migration `202612210013_incident_insurance`: 11 bảng cho sự cố, bằng chứng, khóa an toàn xe, tài liệu và hồ sơ bảo hiểm, chi phí, kết quả; `deposit_deduction.incident_id`; trigger trạng thái, bất biến và chặn xe không an toàn; `public_vehicle_catalog` loại xe đang bị khóa. Đã áp dụng trên `bonbon_test` và `bonbon_dev` (14/14 migration; 11 bảng, 19 trigger, 117 constraint, 39 index).
- Backend (Swagger v0.12.0): `IncidentsModule`. Checkout và xác nhận nhận xe từ chối xe đang bị khóa; đề xuất khấu trừ gắn sự cố bị giới hạn theo thiệt hại có chứng từ ở bước tạo, duyệt và giải quyết khiếu nại.
- Quyền mới theo vị trí: `incident:report`, `incident:read`, `incident:manage`, `insurance:manage`.
- Web: BFF `/api/incidents/[...path]`, màn hình sự cố cho năm vai trò, an toàn và bảo hiểm của xe, hàng chờ kiểm tra bảo hiểm.
- Bằng chứng chỉ gồm ảnh và PDF; chưa hỗ trợ video, signed URL, object storage, quét virus hay tích hợp bên ngoài.
- Kiểm thử: Playwright 15/15 khi chạy từng file, chạy gộp cả bộ chưa đạt; smoke test trên `bonbon_dev` 7/7 (trigger, constraint) và 13/13 (API).
- Vấn đề bảo mật còn tồn tại: MIME upload của Prompt 10 và 12 (SEC01).
- Tài liệu: `docs/modules/incidents/`, [báo cáo Prompt 13](implementation/PROMPT-13-REPORT.md).

## Master Prompt 12

- Migration `202612210012_contract_handover_return`: mở rộng `booking_status_check` thêm `RETURN_PENDING_INSPECTION`, thêm 7 bảng (`rental_contract`, `rental_contract_acceptance`, `vehicle_handover`, `vehicle_handover_evidence`, `vehicle_return`, `vehicle_return_evidence`, `rental_completion_event`), partial unique index chỉ cho phép 1 hợp đồng `ACTIVE`, trigger bất biến snapshot/bằng chứng và nâng cấp trigger chuyển trạng thái booking.
- Backend (Swagger v0.11.0): `RentalsModule` xử lý phát hành/sửa đổi/chấp thuận hợp đồng (`LEGAL_REVIEW_REQUIRED`), bàn giao và nhận lại xe 2 bên theo `providerId`/`branchId` (`handover:record`), đối chiếu tự động `compareHandoverAndReturn`, khóa điều kiện hoàn thành khi còn `deposit_deduction`/`customer_dispute`, đồng bộ an toàn Finance outbox Prompt 11 (`BLOCKED_POLICY` không rollback `COMPLETED`). Siết quyền `completion-check`, `completion-sync`, khóa `reviseContract` và kiểm tra deduction/dispute bên trong transaction `completeRental`.
- Web: thêm BFF `/api/rentals/[...path]`, `rental-ops-portal.tsx`, 4 trang vận hành cho Customer/Provider/Staff và liên kết từ `booking-portal.tsx`.
- Kiểm thử: thêm `tests/unit/rental-contract-ops.test.mjs`, `apps/api/test/rental-ops.test.cjs`, `tests/e2e/rental-ops.spec.ts`; nâng cấp `finance-payout.test.cjs` và `finance-payout.spec.ts` chạy qua trigger DB thực của Prompt 12.
- Tài liệu: thêm 7 tài liệu tại `docs/modules/rentals/`, [báo cáo Prompt 12](implementation/PROMPT-12-REPORT.md) và cập nhật `AP05c` trong `docs/OPEN-DECISIONS-AND-APPROVALS.md`.

## Master Prompt 11

- Migration `202612210011_platform_fee_payout_finance`: thêm 12 bảng cho Platform Fee, Provider Bank Account/Payout, Finance Ledger (seed 9 tài khoản chuẩn + deferred constraint `finance_ledger_balanced`), Reconciliation, trigger bất biến và bảo vệ state machine.
- Backend (Swagger v0.10.0): `FinanceModule`, `PlatformFeesModule` (policy đồng nhất C2C/B2C, tính basis points nguyên VND loại trừ `DEPOSIT`, snapshot bất biến, điều chỉnh khi hoàn tiền), `ProviderPayoutsModule` (mã hóa AES-256-GCM số tài khoản, `MockPayoutGateway`, chặn retry khi `UNKNOWN`, RBAC B1.30 độc lập cho `FINANCE` — `ADMIN` không mặc định có quyền thực hiện payout).
- Web: thêm BFF `/api/finance/[...path]`, `finance-portal.tsx` và 12 màn hình cho Provider, Finance, Admin và Internal Control.
- Tài liệu: thêm 16 tài liệu tại `docs/modules/platform-fees/`, `docs/modules/provider-payouts/`, `docs/modules/finance/` và [báo cáo Prompt 11](implementation/PROMPT-11-REPORT.md).

## Master Prompt 10

- Sửa `payment-webhook.service.ts`: lưu `paid_amount` thực thu khi nhận thanh toán đến muộn (`LATE_PAYMENT_AFTER_EXPIRY`).
- Migration `202612210010_refund_deduction_dispute`: thêm 12 bảng (`refund_policy_version`, `refund`, `refund_attempt`, `refund_event`, `notification_delivery`, `deposit_deduction`, `deposit_deduction_evidence`, `customer_dispute`, `dispute_event`, `dispute_escalation`, `internal_control_note`, `phone_contact_attempt`) cùng trigger bảo vệ state machine, bằng chứng bất biến và cấm auto-finalize thiếu chứng cứ giao thông báo.
- Backend (Swagger v0.9.0): `NotificationsModule` (kênh độc lập, retry email `+5/+10/+15m`, phone fallback B1.65 dùng `phoneCallGate`), `RefundsModule` (`MockRefundGateway`, trần hoàn tiền, idempotency, đối soát Finance, policy versioning), `DepositDeductionsModule` (đề xuất khấu trừ, bằng chứng private, khiếu nại 24h, `DisputeSlaWorker` 48h→24h→24h→`SERIOUSLY_OVERDUE`, `INTERNAL_CONTROL` giám sát chỉ đọc + ghi chú).
- Web: thêm BFF `/api/aftercare/[...path]`, `aftercare-portal.tsx` và 13 màn hình cho Customer, Provider, Staff, Finance, Internal Control.
- Sửa `apps/api/test/payment.test.cjs`: sinh `vnp_TransactionNo` duy nhất mỗi lần chạy để tránh đụng unique constraint khi chạy lại trên cùng DB test.
- Tài liệu: thêm 13 tài liệu tại `docs/modules/refund/` và [báo cáo Prompt 10](implementation/PROMPT-10-REPORT.md).

## Master Prompt 09

- Củng cố Booking Clock: ghi trực tiếp `approved_at` và `payment_expires_at` nguyên tử trong transaction duyệt bằng `clock_timestamp()` (bỏ phụ thuộc vào `pg_xact_commit_timestamp(m.xmin)` cho booking mới), đồng bộ hết hạn payment mở cùng khóa `vehicle -> booking`.
- Migration `202612210009_payment_module`: bổ sung `payment`, `payment_allocation` (`RENTAL_FEE`, `DEPOSIT`), `payment_attempt`, `payment_webhook_event`, `payment_exception`, `payment_reconciliation_log`, trigger bảo vệ state machine và cập nhật `booking_require_hold_state()` bắt buộc đủ thanh toán cả hai khoản trước khi chuyển `CONFIRMED`.
- API `PaymentsModule` (Swagger v0.8.0): checkout idempotent theo snapshot, VNPay Adapter v2.1.0 (HMAC-SHA512, IPN `00/01/02/04/97/99`, Return URL chỉ quan sát), Mock Gateway ký HMAC-SHA256 chỉ cho local dev/test, xử lý thanh toán một phần, timeout, callback muộn và đối soát Finance/Staff.
- Web: thêm BFF `/api/payments/[...path]` và 5 màn hình thanh toán/đối soát; sửa lỗi điều hướng cross-host `localhost` ↔ `127.0.0.1` cho Mock Gateway.
- Tài liệu: thêm 11 tài liệu tại `docs/modules/payment/` và [báo cáo Prompt 09](implementation/PROMPT-09-REPORT.md).

## Master Prompt 08

- Triển khai Booking approve-first (`REQUESTED` → `APPROVED_AWAITING_PAYMENT` / `REJECTED` / `CANCELLED` / `EXPIRED`), snapshot giá/chính sách bất biến, GiST exclusion chống đặt trùng và worker hết hạn.
- Migration `202612210007_booking_approve_first` và `202612210008_booking_integrity`.
- Xem [báo cáo Prompt 08](implementation/PROMPT-08-REPORT.md).

## Master Prompt 07

- Bổ sung phiên bản chính sách thuê, báo giá theo khoảng ngày giao dịch nhất quán và màn hình xét duyệt STAFF/ADMIN.
- Migration `202612210006_pricing_rental_policies`.
- Xem [báo cáo Prompt 07](implementation/PROMPT-07-REPORT.md).

## Master Prompt 06

- Thêm Search công khai, chi tiết xe, adapter tra cứu lịch thuê theo lô và chuẩn hóa lọc tiếng Việt.
- Migration `202612210004_public_vehicle_catalog` và `202612210005_catalog_provider_validity`.
- Xem [báo cáo Prompt 06](implementation/PROMPT-06-REPORT.md).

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
