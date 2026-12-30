# Nhận lại xe & Đối chiếu tình trạng (`vehicle_return`)

## Điều kiện

- Booking đang ở trạng thái `IN_PROGRESS` và có biên bản bàn giao `HANDOVER_COMPLETED`.
- Quyền: provider scope `handover:record` khớp chính xác `providerId` và `branchId`.

## Đối chiếu tự động (`compareHandoverAndReturn`)

Hệ thống tự tính toán `comparison_json` so với snapshot bàn giao ban đầu:

- `odometerDeltaKm`: số km lúc trả trừ số km lúc giao (cờ `hasIssues` nếu âm).
- `fuelDeltaPct`: mức nhiên liệu/pin lúc trả trừ lúc giao.
- `preExistingDamages`: hư hỏng đã tồn tại từ lúc giao xe.
- `newDamages`: hư hỏng mới phát sinh lúc trả xe.
- `missingAccessories`: phụ kiện bàn giao nhưng thiếu khi nhận lại.
- `hasIssues`: `true` nếu có hư hỏng mới, thiếu phụ kiện hoặc ODO âm.

> Không tự động kết luận bồi thường hay trừ tiền đặt cọc chỉ vì có khác biệt giữa hai lần ghi nhận. Mọi đề xuất khấu trừ phải đi qua `DepositDeductionsModule` (Prompt 10).

## Xác nhận hai bên

1. `PUT /bookings/:bookingId/return` — tạo/cập nhật nháp `DRAFT` (kèm `comparison_json`).
2. `POST /returns/:id/provider-confirm` — provider xác nhận → `PROVIDER_CONFIRMED`.
3. `POST /returns/:id/customer-confirm` — khách hàng xác nhận (có thể đính kèm `disagreementNote`) → `RETURN_COMPLETED`, chuyển booking `IN_PROGRESS -> RETURN_PENDING_INSPECTION`.

`RETURN_COMPLETED` **không** đồng nghĩa với `COMPLETED`.
