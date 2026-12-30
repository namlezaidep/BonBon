# API Thanh toán

Prefix `/api/v1`. Swagger v0.8.0 tại `/docs`.

## Customer (JWT, đúng chủ sở hữu Booking)

| Method & Route | Mô tả |
|---|---|
| `GET /bookings/:bookingId/payments` | Preview breakdown tiền thuê/cọc từ snapshot, `checkoutAllowed`, `blockReason` (`OWNER_APPROVAL_REQUIRED` nếu thiếu snapshot cọc), và lịch sử payment |
| `POST /bookings/:bookingId/checkout` | Tạo/tái sử dụng checkout idempotent. Header tùy chọn `Idempotency-Key`. Không nhận `amount`/`status` từ client |
| `GET /payments/:paymentId` | Chi tiết payment, allocations và attempts |
| `GET /payments/:paymentId/status` | Trạng thái ngắn gọn phục vụ polling |
| `GET /payments/mock/:attemptId` | Đọc phiên Mock Gateway (chỉ synthetic local dev/test) |
| `POST /payments/mock/:attemptId/simulate` | Ký HMAC và chạy IPN mô phỏng qua pipeline server (chỉ synthetic local dev/test) |

## Gateway (`@Public()`, xác thực chữ ký HMAC)

| Method & Route | Mô tả |
|---|---|
| `GET /payments/vnpay/return` | Chỉ quan sát Return URL, **không** xác nhận payment/booking |
| `GET /payments/vnpay/ipn` | VNPay v2.1.0 IPN, trả JSON `{ RspCode, Message }` |
| `POST /payments/mock/ipn` | Mock IPN có chữ ký `x-bonbon-mock-signature` (chỉ synthetic local dev/test) |

## Staff / Finance (RBAC toàn cục)

| Method & Route | Quyền | Mô tả |
|---|---|---|
| `GET /staff/payments` | `STAFF`/`FINANCE`/`ADMIN` | Danh sách payment phân trang |
| `GET /staff/payments/:paymentId` | `STAFF`/`FINANCE`/`ADMIN` | Chi tiết kèm webhook events, exceptions, reconciliation logs |
| `GET /staff/payment-exceptions` | `STAFF`/`FINANCE`/`ADMIN` | Hàng đợi ngoại lệ |
| `GET /staff/payment-reconciliation` | `STAFF`/`FINANCE`/`ADMIN` | Tổng quan đối soát và log gần đây |
| `POST /staff/payment-reconciliation/:paymentId/resolve` | `FINANCE`/`ADMIN` | Xử lý thủ công có `reason`, `evidenceRef`, audit log |
