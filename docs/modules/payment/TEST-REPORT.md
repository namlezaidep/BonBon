# Báo cáo kiểm thử Payment Module (Prompt 09)

Tất cả kiểm thử chạy trên PostgreSQL 17 thật (`bonbon_test` cho integration test, `bonbon_dev` cho Playwright E2E) với dữ liệu giả lập cục bộ. Không sử dụng thông tin thanh toán hoặc PII thật.

## 1. Unit Test (`npm test`)

**49/49 pass** (thêm 6 bộ test mới trong `tests/unit/payment-module.test.mjs` và mở rộng `tests/unit/booking-workflow.test.mjs` cho `CONFIRM_PAYMENT`):
- Tính tổng checkout bằng `BigInt` VND nguyên (vượt `Number.MAX_SAFE_INTEGER`), từ chối số thực/âm/thiếu tiền cọc (`OWNER_APPROVAL_REQUIRED`).
- Tách riêng `RENTAL_FEE` và `DEPOSIT`, yêu cầu cả hai `SUCCEEDED` đủ số tiền mới xác nhận.
- State machine chặn hồi sinh trạng thái kết thúc và chặn `EXPIRED -> SUCCEEDED`.
- Lọc trường nhạy cảm (`secret`, `secureHash`, `cardNumber`, `cvv`, ...).
- Ký & xác minh VNPay v2.1.0 (sắp xếp alphabet, `%20 -> +`, HMAC-SHA512, `timingSafeEqual`).
- Ký & xác minh Mock Webhook HMAC-SHA256 và từ chối payload bị chỉnh sửa.

## 2. Auth Unit Test (`npm run test:auth:unit`)

**12/12 pass**.

## 3. Integration Test trên PostgreSQL `bonbon_test` (`test/*.test.cjs`)

**26/26 pass** (23 test Prompt 02–08 + 3 bộ test mới trong `apps/api/test/payment.test.cjs`):
- Khóa checkout khi thiếu Deposit Snapshot (`OWNER_APPROVAL_REQUIRED` / `409`), từ chối sửa giá từ DTO (`400`), kiểm soát IDOR (`404`), idempotency khi gọi checkout song song/lặp lại, trigger DB chặn chuyển `booking.status = 'CONFIRMED'` khi chưa thu đủ hai allocation.
- VNPay v2.1.0 IPN: Return URL chỉ quan sát (không xác nhận booking), sai chữ ký trả `97`, sai mã đơn trả `01`, sai số tiền trả `04`, hai IPN hợp lệ đồng thời trả một `00` / một `02` và chỉ tạo đúng 1 event `CONFIRMED`, IPN lặp lại trả `02`.
- Thanh toán một phần (`PARTIAL_RENT_ONLY` và `PARTIAL_DEPOSIT_ONLY`) giữ booking `APPROVED_AWAITING_PAYMENT` và tạo `payment_exception`.
- Timeout (`UNKNOWN`) chuyển `REQUIRES_RECONCILIATION`.
- Callback đến muộn sau khi booking hết hạn giữ booking `EXPIRED`, reservation vẫn `released_at IS NOT NULL`, payment chuyển `REFUND_REQUIRED` và tạo `LATE_PAYMENT_AFTER_EXPIRY`.
- Phân quyền đối soát: khách `403`, `STAFF` đọc được nhưng resolve bị `403`, `FINANCE` resolve thành công kèm `payment_reconciliation_log` và `audit_event`.

## 4. Playwright E2E

- `tests/e2e/payment.spec.ts`: **2/2 pass** (`customer pays rent + deposit via mock gateway IPN pipeline and sees CONFIRMED` — 10.1s; `partial payment via mock gateway keeps booking unconfirmed and flags reconciliation` — 4.1s).
- `tests/e2e/provider.spec.ts`: **3/3 pass** (gồm luồng Booking approve-first + countdown Prompt 08).

## 5. Giới hạn kiểm thử

- **VNPay Sandbox thật**: chưa có credentials sandbox nên chưa kiểm thử gọi trực tiếp tới server VNPay Sandbox.
- **Production**: bị khóa khi `BONBON_SYNTHETIC_ONLY=true`.
