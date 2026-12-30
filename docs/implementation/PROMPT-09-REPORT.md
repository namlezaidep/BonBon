# Bàn giao Prompt 09 — Rental Payment & Payment Gateway

Đã kiểm tra toàn bộ baseline Prompt 02–08, bảo toàn nguyên vẹn các thay đổi chưa commit của Prompt 06–08, rà soát cơ chế thời điểm duyệt Booking và triển khai Payment Module hoàn chỉnh trong `BonBon`.

## 1. Sửa lỗi nền tảng Booking Clock

- Trước đây Prompt 08 tính `approved_at`/`payment_expires_at` từ `pg_xact_commit_timestamp(m.xmin)` sau khi commit. Cơ chế này phụ thuộc vào `track_commit_timestamp = on` và không bảo đảm bền vững qua `VACUUM FREEZE` hoặc `pg_dump`/`pg_restore`.
- Đã chuyển `BookingsService.decide('APPROVE')` sang ghi trực tiếp `approved_at = clock_timestamp()`, `payment_expires_at = approved_at + interval '30 minutes'`, `clock_status = 'READY'`, `clock_checked_at = approved_at` nguyên tử trong cùng transaction duyệt (giữ nguyên `booking_approval_marker` và khả năng tương thích cho dữ liệu cũ).
- Đồng bộ `BookingClock.reconcileLocked` hết hạn cả payment đang mở (`CREATED`/`PENDING`/`PROCESSING`) trong cùng khóa `vehicle -> booking`.

## 2. Triển khai Payment Module

- **Migration**: `apps/api/prisma/migrations/202612210009_payment_module/migration.sql` (đã áp dụng trên cả `bonbon_dev` và `bonbon_test`). Bổ sung 6 bảng: `payment`, `payment_allocation`, `payment_attempt`, `payment_webhook_event`, `payment_exception`, `payment_reconciliation_log`, cùng partial unique index, trigger bảo vệ state machine và cập nhật `booking_require_hold_state()` chặn xác nhận booking khi thiếu thanh toán đủ hai khoản `RENTAL_FEE` + `DEPOSIT`.
- **Backend**: `apps/api/src/payments/` (checkout idempotent, VNPay Adapter v2.1.0, Mock Gateway chỉ local dev/test, webhook/IPN verifier, reconciliation service, RBAC `FINANCE`/`STAFF`/`ADMIN`).
- **Frontend**: BFF `/api/payments/[...path]`, 5 màn hình mới (`/yeu-cau-thue/[id]/thanh-toan`, `/thanh-toan/[paymentId]`, `/thanh-toan/ket-qua`, `/thanh-toan/mock/[attemptId]`, `/staff/thanh-toan`), cập nhật `booking-portal.tsx` và `layout.tsx`.

## 3. Kiểm chứng

- Unit test (`npm test`): **49/49 pass**.
- Auth unit test (`npm run test:auth:unit`): **12/12 pass**.
- Integration test PostgreSQL `bonbon_test`: **26/26 pass**.
- Playwright E2E: `payment.spec.ts` **2/2 pass**, `provider.spec.ts` **3/3 pass**.
- Build (`shared`, `api`, `web`): pass.

## 4. Trạng thái cổng & việc chưa hoàn tất

- **VNPay Sandbox thật**: chưa có credentials sandbox trong môi trường hiện tại, nên **chưa** kiểm chứng thực tế với server VNPay Sandbox (chỉ kiểm thử Adapter v2.1.0 + HMAC-SHA512 cục bộ và Mock Gateway).
- **Production**: chưa bật (`validateEnv` chặn `VNPAY_ENV=production` khi `BONBON_SYNTHETIC_ONLY=true`).
- Các quyết định `OWNER_APPROVAL_REQUIRED` (mức cọc theo phân khúc, chính sách hoàn tiền, phí hủy/phạt) và `LEGAL_REVIEW_REQUIRED` giữ nguyên trạng thái chờ phê duyệt.
- Checkout sẽ từ chối booking thiếu `depositAmount` / `depositPolicyVersionId` trong snapshot với thông báo `OWNER_APPROVAL_REQUIRED`.

## 5. Tài liệu liên quan

- [Tổng quan & chỉ mục](../modules/payment/README.md)
- [API Payment](../modules/payment/PAYMENT-API.md)
- [Báo cáo kiểm thử](../modules/payment/TEST-REPORT.md)
