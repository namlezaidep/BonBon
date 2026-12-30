# Tích hợp Finance Outbox (Prompt 11)

Khi booking chuyển sang `COMPLETED`, `RentalsService.completeRental` tạo bản ghi `rental_completion_event` trong cùng transaction với cập nhật booking và hợp đồng (`status = 'COMPLETED'`), đặt:

- `fee_sync_status = 'PENDING'`
- `payout_sync_status = 'PENDING'`

Sau khi commit thành công transaction hoàn thành, hệ thống gọi `syncCompletionOutbox`:

1. **Platform Fee (`PlatformFeesService.recognizeForCompletion`)**
   - Chỉ ghi nhận khi booking đã `COMPLETED` và có `platform_fee_policy_version` ở trạng thái `ACTIVE` + `APPROVED`.
   - Loại trừ hoàn toàn khoản `DEPOSIT` khỏi doanh thu tính phí.
   - Nếu chưa có chính sách phí được phê duyệt (`OWNER_APPROVAL_REQUIRED`), `fee_sync_status` được đặt `BLOCKED_POLICY` — **không rollback trạng thái `COMPLETED` của chuyến thuê**.
2. **Provider Payout (`ProviderPayoutsService.preparePayout`)**
   - Tuân thủ RBAC B1.30: chỉ gọi `preparePayout` khi actor có role toàn cục `FINANCE`.
   - Nếu actor là Provider/Staff/Admin, `payout_sync_status` giữ `PENDING` để Finance đồng bộ sau qua `POST /bookings/:bookingId/completion-sync`.
   - Nếu thiếu điều kiện payout (ví dụ chưa xác minh tài khoản ngân hàng), lưu `BLOCKED_ELIGIBILITY` để xử lý an toàn.
3. **Retry & Idempotency**
   - Cả hai service Prompt 11 đều có khóa idempotent theo `bookingId`. Gọi lại `POST /bookings/:bookingId/completion-sync` không tạo thêm `platform_fee_snapshot` hay `provider_payout` trùng.
   - `INTERNAL_CONTROL` bị chặn (`403`) khỏi `complete` và `completion-sync`.
