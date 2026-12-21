# Báo cáo Triển khai — Master Prompt 04 (Provider Management)

**Ngày:** 21/12/2026 · **Trạng thái:** HOÀN THÀNH phạm vi môi trường local synthetic với PostgreSQL 17.

## 1. Hạng mục đã triển khai
- **C2C Host (`apps/api/src/providers/host/`):** đăng ký trên tài khoản BonBon hiện có (không tạo tài khoản trùng), cập nhật hồ sơ, xác minh theo phiên bản (B1.5), đính kèm metadata tài liệu, chống tự duyệt (API + trigger DB), hàng đợi xét duyệt `STAFF`, đồng bộ `role_grant` `INDIVIDUAL_HOST`.
- **B2C Business (`apps/api/src/providers/business/business.service.ts`):** đăng ký doanh nghiệp, cổng xác minh bắt buộc trước khi vận hành, quy trình `PENDING → UNDER_REVIEW → APPROVED / REJECTED / NEEDS_RESUBMISSION`, gửi lại phiên bản mới, chống thành viên tự xét duyệt (API + trigger DB).
- **Quản lý chi nhánh (`branch.service.ts`):** tạo, xem danh sách/chi tiết, cập nhật, ngừng hoạt động mềm (`INACTIVE`, không xóa cứng) (B1.10).
- **Quản lý nhân viên & phân quyền ngữ cảnh (`employee.service.ts`, `provider-common.ts`):** 5 chức danh cố định (B1.9), phân quyền theo `businessId` + `branchId` (B1.12), chặn `VEHICLE_MANAGER` tạo/gửi xe mới (B1.11), mời nhân viên bằng token SHA-256, chấp nhận/từ chối an toàn, không mời `OWNER`, giới hạn ủy quyền `MANAGER`, chặn tự nâng quyền, bảo vệ `OWNER` cuối cùng, thu hồi tức thời đồng bộ `role_grant`, lịch sử phân quyền bất biến.
- **Nền tảng sở hữu & điều chuyển (`ownership.service.ts`):** bảng & API nộp bằng chứng sở hữu/khai thác (B1.14, B1.15, B1.18), không tự chống trùng bằng biển số đơn lẻ, và `BranchTransferContractService` (B1.13) sẵn sàng tích hợp với module `Vehicle` ở Prompt 05.
- **Frontend Next.js tiếng Việt (`apps/web/`):** BFF proxy `/api/providers/[...path]` và 4 màn hình `/host`, `/doanh-nghiep`, `/doanh-nghiep/[businessId]`, `/staff/xet-duyet`.
- **Database:** Migration `202612210002_provider_management` gồm 17 bảng đã chạy thành công trên cả `bonbon_dev` và `bonbon_test`.

## 2. Hạng mục chưa triển khai (theo đúng phạm vi)
- Nghiệp vụ đăng xe, quản lý xe, tìm kiếm xe và endpoint chuyển xe vật lý (thuộc **Prompt 05**).
- Booking, đặt cọc, thanh toán, bàn giao/nhận xe đầy đủ (thuộc các Prompt tiếp theo).
- Lưu trữ file nhị phân trên S3/Object Storage thật, quét mã độc, gửi email/SMS thật (đánh dấu mở trong `OPEN-DECISIONS.md` và `AP11`).

## 3. Kiểm chứng & an toàn
- **Tests:** 67 pass / 0 fail / 0 skip (`npm test`: 29, `test:auth:unit`: 12, `test:integration`: 20, `test:e2e`: 6).
- **Build:** `npm run build` thành công cho `@bonbon/shared`, `@bonbon/api`, `@bonbon/web`.
- **Module Authentication & ShowroomXe cũ:** không sửa đổi `AuthModule`, không mất dữ liệu cũ, không đụng tới mã nguồn/dữ liệu `ShowroomXe/`.
