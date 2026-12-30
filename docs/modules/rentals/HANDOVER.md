# Bàn giao xe (`vehicle_handover`)

## Điều kiện bắt đầu

- Booking ở trạng thái `CONFIRMED`.
- Tồn tại hợp đồng `ACTIVE` cho booking.
- Chưa có biên bản bàn giao `HANDOVER_COMPLETED` (chặn bàn giao hai lần).
- Quyền: provider scope `handover:record` khớp chính xác `providerId` và `branchId` (C2C Host hoặc B2C `OWNER`/`MANAGER`/`HANDOVER_STAFF` đúng chi nhánh).

## Checklist & Bằng chứng

- Lưu thời điểm thực tế, địa điểm, người giao, số km (`odometerKm`), mức nhiên liệu/pin (`fuelOrBatteryPct`), danh sách hư hỏng sẵn có (`damages`), phụ kiện (`accessories`) và ghi chú.
- Bằng chứng (`vehicle_handover_evidence`): JPEG, PNG, WebP, PDF, tối đa 4 MB, kiểm tra nội dung thật theo [quy tắc tệp](../../security/FILE-UPLOAD-SECURITY.md).
- Lưu `sha256`, `uploaded_by`, `created_at` và trigger DB chặn xóa bằng chứng.

## Xác nhận hai bên

1. `PUT /bookings/:bookingId/handover` — tạo/cập nhật bản nháp `DRAFT`.
2. `POST /handovers/:id/provider-confirm` — provider xác nhận → `PROVIDER_CONFIRMED`.
3. `POST /handovers/:id/customer-confirm` — khách hàng xác nhận → `HANDOVER_COMPLETED`, đồng thời trong cùng transaction chuyển booking `CONFIRMED -> IN_PROGRESS` và ghi `booking_ledger`.
