# Bảo mật IPN / Webhook

1. **Credentials**: chỉ đọc từ environment variables (`VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `MOCK_PAYMENT_WEBHOOK_SECRET`). Không hardcode secret, không commit `.env`.
2. **Không tin tưởng frontend**: `/api/v1/payments/vnpay/return` chỉ ghi log `RETURN_OBSERVED` và trả trạng thái hiện có từ DB; **tuyệt đối không** cập nhật trạng thái thanh toán hay booking.
3. **Xác minh máy chủ**:
   - Chữ ký HMAC-SHA512 (VNPay) / HMAC-SHA256 (Mock) so sánh bằng `timingSafeEqual`.
   - Kiểm tra `vnp_TmnCode` khớp merchant cấu hình.
   - Kiểm tra `currency === 'VND'`.
   - Kiểm tra `amountVnd` là số nguyên dương và khớp chính xác `payment.totalAmount`.
   - Kiểm tra `gatewayOrderId` tồn tại trong `payment_attempt`.
4. **Chống replay / trùng lặp**: `UNIQUE(gateway, gateway_event_id)` và khóa thứ tự `vehicle` → `booking` → `payment` trong transaction. Nếu chữ ký sai, vẫn ghi nhận ngoại lệ `INVALID_SIGNATURE` với event ID duy nhất để không che giấu tấn công lặp.
5. **Lọc dữ liệu nhạy cảm**: `sanitizePayload()` tự động thay thế các trường chứa `secret`, `securehash`, `signature`, `card`, `pan`, `cvv`, `cvc`, `pin`, `password`, `token`, `authorization`, `cookie` bằng `[REDACTED]` trước khi lưu JSONB.
