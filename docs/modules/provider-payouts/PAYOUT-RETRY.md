# Retry & Chống chuyển tiền trùng (B1.27–B1.30)

- Partial unique index `provider_payout_one_active_per_booking_idx` ngăn hai payout mở/đã trả cho cùng booking.
- `UNIQUE(idempotency_key)` trên `provider_payout` và `UNIQUE(payout_id, attempt_number)` trên `provider_payout_attempt`.
- **Chỉ retry** khi lần trước xác nhận `FAILED`.
- Khi timeout (`UNKNOWN`), hệ thống **chặn retry (`409`)** và bắt buộc Finance kiểm tra/đối soát trước khi xử lý tiếp.
