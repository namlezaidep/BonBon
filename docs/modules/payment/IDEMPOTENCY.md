# Idempotency & Chống thanh toán trùng

## Cấp độ 1: Checkout

- Unique constraint `UNIQUE(booking_id, idempotency_key)` trên bảng `payment`.
- Partial unique index `payment_one_open_or_settled_per_booking_idx` ngăn một booking có hơn một payment đang ở trạng thái `CREATED`, `PENDING`, `PROCESSING`, `SUCCEEDED`, `PARTIALLY_PAID`, `REQUIRES_RECONCILIATION`, hoặc `REFUND_REQUIRED`.
- Hai request checkout song song (dù cùng hay khác `idempotencyKey`) đều tuần tự hóa trên khóa `vehicle` → `booking`; request sau trả về lại payment/attempt hiện có (`reused: true`) thay vì tạo giao dịch mới.
- Chỉ khi payment trước đã kết thúc ở trạng thái `FAILED` (và booking vẫn còn hạn) khách mới tạo được payment mới.

## Cấp độ 2: IPN / Webhook

- Unique constraint `UNIQUE(gateway, gateway_event_id)` trên `payment_webhook_event`.
- Unique index `payment_attempt_gateway_txn_unique_idx` trên `(gateway, gateway_transaction_id)` khi khác `NULL`.
- Hai IPN hợp lệ giống hệt nhau đến đồng thời: transaction thứ nhất xử lý và xác nhận booking một lần (`RspCode: '00'`); transaction thứ hai thấy event đã tồn tại hoặc payment `SUCCEEDED` và trả `RspCode: '02'` mà không tạo `booking_event` `CONFIRMED` thứ hai.
- Nếu phát hiện giao dịch thứ hai khác `gateway_transaction_id` cũng báo `SUCCEEDED` trên payment đã thu đủ: tạo `payment_exception` loại `DUPLICATE_TRANSACTION` (`status = 'REFUND_REQUIRED'`), không ghi đè bản ghi đã tất toán.
