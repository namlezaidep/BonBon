# Quy trình thanh toán

```mermaid
sequenceDiagram
  participant C as Customer
  participant W as Next.js Web / BFF
  participant A as Payment API
  participant D as PostgreSQL
  participant G as Gateway (VNPay / Mock)

  C->>W: Mở /yeu-cau-thue/[id]/thanh-toan
  W->>A: GET /bookings/:id/payments
  A->>D: Kiểm tra Booking APPROVED_AWAITING_PAYMENT + Snapshot cọc
  D-->>A: Snapshot rentAmount, depositAmount (hoặc OWNER_APPROVAL_REQUIRED)
  C->>W: Bấm thanh toán
  W->>A: POST /bookings/:id/checkout (Idempotency-Key)
  A->>D: Khóa Vehicle -> Booking, tạo Payment + 2 Allocation + Attempt
  A-->>W: Trả về paymentUrl đã ký HMAC
  C->>G: Thanh toán trên cổng
  G->>A: IPN server-to-server (HMAC-SHA512 / HMAC-SHA256)
  A->>D: Khóa Vehicle -> Booking -> Payment, xác minh chữ ký/số tiền/hạn
  A->>D: Đủ cả RENTAL_FEE & DEPOSIT -> Payment SUCCEEDED, Booking CONFIRMED
  G-->>C: Return URL (chỉ quan sát, KHÔNG xác nhận giao dịch)
  C->>W: Polling GET /payments/:id/status
```

## Thay đổi nền tảng thời điểm duyệt booking (Prompt 08 → Prompt 09)

Trước đây Prompt 08 phụ thuộc vào `pg_xact_commit_timestamp(m.xmin)` để tính `approved_at` và `payment_expires_at` sau khi commit. Cơ chế này không bền vững qua `VACUUM FREEZE`, `pg_dump`/`pg_restore` hoặc cụm PostgreSQL tắt `track_commit_timestamp`.

Từ Prompt 09, giao dịch `APPROVE` ghi trực tiếp `approved_at = clock_timestamp()`, `payment_expires_at = approved_at + interval '30 minutes'`, `clock_status = 'READY'`, `clock_checked_at = approved_at` trong cùng một transaction với `booking_approval_marker` và `booking_reservation`. Worker `BookingClock` vẫn giữ đường phục hồi tương thích cho dữ liệu cũ `PENDING_COMMIT_TIMESTAMP`/`CLOCK_EXCEPTION`.
