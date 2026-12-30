# Vòng đời Booking & Hoàn thành chuyến thuê

## Trạng thái mở rộng

Migration `202612210012_contract_handover_return` mở rộng `booking_status_check` thêm `RETURN_PENDING_INSPECTION`:

`CONFIRMED` → (`START_TRIP`) → `IN_PROGRESS` → (`MARK_RETURNED`) → `RETURN_PENDING_INSPECTION` → (`COMPLETE_TRIP`) → `COMPLETED`

Các trigger PostgreSQL (`booking_guard_update`, `booking_check_reservation_state`, `booking_require_hold_state`) khóa cứng thứ tự chuyển trạng thái và bắt buộc có bản ghi nghiệp vụ hợp lệ phía sau (`rental_contract` `ACTIVE`, `HANDOVER_COMPLETED`, `RETURN_COMPLETED`, `rental_completion_event`).

## Điều kiện chuyển `COMPLETED`

Kiểm tra trong transaction đã khóa (`lockBookingVehicle` + `SELECT ... FOR UPDATE`):

1. `booking.status === 'RETURN_PENDING_INSPECTION'`
2. `handover.status === 'HANDOVER_COMPLETED'`
3. `returnRecord.status === 'RETURN_COMPLETED'`
4. Không có `deposit_deduction` đang mở (`status NOT IN ('FINALIZED', 'REJECTED')`).
5. Không có `customer_dispute` đang mở (`status NOT IN ('RESOLVED', 'CLOSED')`).

## Tính idempotent

- `rental_completion_event` có ràng buộc duy nhất theo `booking_id`.
- Gọi lại `POST /bookings/:bookingId/complete` trả về đúng sự kiện `completionCode` đã tạo mà không sinh thêm bản ghi trùng.
- Endpoint `GET /bookings/:bookingId/completion-check` kiểm tra quyền xem qua `authorizeBookingView` (trả `404` cho người ngoài phạm vi).
