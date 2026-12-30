# Tài khoản ngân hàng nhà cung cấp

- Mã hóa AES-256-GCM tại rest (`account_number_encrypted`), dùng `BANK_ENCRYPTION_KEY`; nếu chưa đặt thì dùng `JWT_SECRET` và API ghi cảnh báo. Xem [quản lý khóa](../../security/BANK-KEY-MANAGEMENT.md).
- `INTERNAL_CONTROL` không thấy tên chủ tài khoản.
- Luôn trả dạng che mờ (`**** **** 1234`), không ghi số tài khoản đầy đủ vào log.
- Sửa thông tin tài khoản tự động đưa `verification_status` về `PENDING` và bắt buộc `FINANCE` xác minh lại.
- Chặn sửa tài khoản khi có payout đang `PROCESSING` hoặc `UNKNOWN`.
