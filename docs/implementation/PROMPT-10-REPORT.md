# Bàn giao Prompt 10 — Refund, Deposit Deduction & Customer Dispute

Đã kiểm tra nền tảng Prompt 02–09, bảo toàn toàn bộ thay đổi chưa commit của Prompt 06–09, sửa việc ghi `paid_amount` cho thanh toán đến muộn trong `payment-webhook.service.ts` và triển khai đầy đủ nghiệp vụ hoàn tiền, khấu trừ tiền đặt cọc, khiếu nại khách hàng, SLA 3 cấp 24/7, Internal Control và thông báo/phone fallback B1.54–B1.65.

## 1. Module & File chính
- **Migration**: `apps/api/prisma/migrations/202612210010_refund_deduction_dispute/migration.sql` (đã áp dụng trên `bonbon_dev` và `bonbon_test`). Bổ sung 12 bảng: `refund_policy_version`, `refund`, `refund_attempt`, `refund_event`, `notification_delivery`, `deposit_deduction`, `deposit_deduction_evidence`, `customer_dispute`, `dispute_event`, `dispute_escalation`, `internal_control_note`, `phone_contact_attempt`.
- **Backend**:
  - `apps/api/src/notifications/` (`IN_APP` + `EMAIL` độc lập, retry `+5/+10/+15m`, phone fallback B1.65 dùng lại `phoneCallGate()` từ `@bonbon/shared`).
  - `apps/api/src/refunds/` (policy versioning, trần hoàn tiền `BigInt`, idempotency, `MockRefundGateway`, đối soát Finance, RBAC).
  - `apps/api/src/deposit-deductions/` (đề xuất khấu trừ, bằng chứng private `bytea` bất biến, khiếu nại 24h có bằng chứng gửi thông báo, `DisputeSlaWorker` 48h→24h→24h→`SERIOUSLY_OVERDUE`, Internal Control read-only + notes).
  - `apps/api/src/roles/roles.module.ts` (bổ sung `isInternalControl()`).
  - `apps/api/src/payments/payment-webhook.service.ts` (ghi nhận `paidAmount` thực thu khi thanh toán đến muộn).
- **Frontend**: BFF `/api/aftercare/[...path]`, `apps/web/components/aftercare-portal.tsx`, và 13 trang mới cho Customer, Provider, Staff/Admin, Finance, Internal Control.

## 2. Kết quả kiểm chứng
- Unit test (`npm test`): **53/53 pass**.
- Auth unit test (`npm run test:auth:unit`): **12/12 pass**.
- Integration test PostgreSQL `bonbon_test`: **28/28 pass**.
- Playwright E2E: `refund-dispute.spec.ts` **1/1 pass**, `payment.spec.ts` **2/2 pass**.
- Build (`shared`, `api`, `web`): **pass**.

## 3. Giới hạn & Chờ phê duyệt
- **Hoàn tiền thật qua VNPay Refund API**: chưa bật do thiếu merchant credentials và phê duyệt production (đang dùng `MockRefundGateway` cho local/test).
- **Chính sách hoàn tiền / phí hủy / khấu trừ / bồi thường**: giữ trạng thái `OWNER_APPROVAL_REQUIRED` / `LEGAL_REVIEW_REQUIRED`; không tự đặt % hoàn tiền hay phí hủy trong code, không tự động chuyển tiền khi chưa được Finance duyệt.
- **Gọi điện dự phòng**: triển khai quản lý tác vụ/nhật ký gọi thủ công theo B1.64–B1.65, chưa tích hợp tổng đài tự động.

## 4. Tài liệu liên quan
- [Tổng quan module](../modules/refund/README.md)
- [API Reference](../modules/refund/REFUND-API.md)
- [Báo cáo kiểm thử](../modules/refund/TEST-REPORT.md)
