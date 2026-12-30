# Đối soát thanh toán (Reconciliation)

## Các loại ngoại lệ (`payment_exception`)

- `LATE_PAYMENT_AFTER_EXPIRY`: IPN thành công đến sau khi booking hết hạn 30 phút hoặc lịch xe đã giải phóng → booking giữ nguyên `EXPIRED`, payment chuyển `REFUND_REQUIRED`.
- `PARTIAL_PAYMENT`: chỉ `RENTAL_FEE` hoặc chỉ `DEPOSIT` thành công → booking giữ nguyên `APPROVED_AWAITING_PAYMENT`.
- `AMOUNT_MISMATCH` / `OVERPAYMENT` / `CURRENCY_MISMATCH` / `MERCHANT_MISMATCH`.
- `UNKNOWN_OUTCOME`: timeout từ cổng thanh toán → payment chuyển `REQUIRES_RECONCILIATION`.
- `DUPLICATE_TRANSACTION` / `INVALID_SIGNATURE` / `MISSING_CALLBACK` / `SCHEDULE_CONFLICT_ON_PAYMENT`.

## Phân quyền và Audit

- `STAFF`, `FINANCE`, `ADMIN`: được đọc danh sách thanh toán, ngoại lệ và tổng quan đối soát.
- Chỉ `FINANCE` và `ADMIN`: được thực hiện thao tác xử lý thủ công (`POST /api/v1/staff/payment-reconciliation/:paymentId/resolve`).
- Mọi thao tác thủ công bắt buộc nhập `reason` (8–500 ký tự) và `evidenceRef` (3–120 ký tự), ghi bản ghi bất biến vào `payment_reconciliation_log` (lưu `previousState`, `nextState`, `actorId`, `correlationId`) và `audit_event`.
- Không tự động xác nhận booking đã hết hạn khi xử lý đối soát thủ công.
