# Báo cáo kiểm thử Prompt 10

Mọi kiểm thử chạy trên PostgreSQL 17 thật (`bonbon_test` cho integration test, `bonbon_dev` cho Playwright E2E) với dữ liệu giả lập.

## 1. Unit Test (`npm test`)
**53/53 pass** (bổ sung 4 bộ test trong `tests/unit/refund-deduction-dispute.test.mjs`):
- Trần hoàn tiền VND nguyên (`BigInt`), chặn hoàn vượt số tiền đã thu.
- State machine Refund và kiểm soát Policy chưa được duyệt (`OWNER_APPROVAL_REQUIRED`).
- Khấu trừ tiền cọc: chặn vượt tiền cọc giữ, kiểm tra MIME/size bằng chứng, bắt buộc `notifiedAt` + `notificationDeliveryId` mới được auto-finalize sau 24 giờ.
- SLA tranh chấp 48h → +24h → +24h → `SERIOUSLY_OVERDUE`; lịch retry email `+5m / +10m / +15m`; che mờ ID.

## 2. Auth Unit Test (`npm run test:auth:unit`)
**12/12 pass**.

## 3. Integration Test PostgreSQL (`bonbon_test`, `test/*.test.cjs`)
**28/28 pass** (26 test Prompt 02–09 + 2 bộ test mới trong `apps/api/test/refund-dispute.test.cjs`):
- Trần hoàn tiền, idempotency khi gọi đồng thời, timeout → `REQUIRES_RECONCILIATION` → reconcile `SUCCEEDED`, chặn thực hiện lại refund đã hoàn, RBAC chặn Customer & Internal Control.
- Khấu trừ tiền cọc: chặn vượt cọc giữ, chặn MIME thực thi, bằng chứng bất biến (DB trigger chặn xóa), Internal Control bị `403` khi duyệt khấu trừ / giải quyết tranh chấp.
- Khiếu nại 24h → SLA cấp 1 (48h) → worker tự escalation cấp 2 → cấp 3 → `SERIOUSLY_OVERDUE` (không tự hoàn tiền).
- Phone fallback B1.65: chặn gọi sớm dưới 2 giờ.
- Giải quyết khiếu nại tự tạo yêu cầu `DEPOSIT_REFUND` (`PENDING_REVIEW`) cho phần cọc còn lại (`2.800.000 VND`).
- Tự chốt khấu trừ hết hạn 24h khi có bằng chứng gửi thông báo hợp lệ.
- *Lưu ý sửa lỗi test*: đã đổi `vnp_TransactionNo` cố định trong `payment.test.cjs` sang giá trị duy nhất mỗi lần chạy để tránh đụng unique index `(gateway, gateway_transaction_id)` khi chạy lại trên cùng `bonbon_test`.

## 4. Playwright E2E
- `tests/e2e/refund-dispute.spec.ts`: **1/1 pass** (`26.3s`) — Host đề xuất khấu trừ + bằng chứng → Staff duyệt một phần → Customer khiếu nại → Staff giải quyết → Finance duyệt & hoàn tiền qua Mock Gateway → Customer thấy `Hoàn tiền thành công` → Internal Control theo dõi `/internal-control/sla`.
- `tests/e2e/payment.spec.ts`: **2/2 pass** (`17.2s`, `6.0s`).

## 5. Build
- `npm run build` (`@bonbon/shared`, `@bonbon/api`, `@bonbon/web`): **pass** (toàn bộ 13 route mới + BFF `/api/aftercare/[...path]`).
