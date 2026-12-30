# Hợp đồng thuê xe (`rental_contract`)

## Điều kiện phát hành

1. Booking ở trạng thái `CONFIRMED`.
2. Thanh toán đã có `payment.status = 'SUCCEEDED'` và cả hai allocation `RENTAL_FEE`, `DEPOSIT` đều `SUCCEEDED`.
3. Người phát hành có quyền `STAFF`/`ADMIN` hoặc provider scope `booking:process` đúng `providerId`/`branchId` (cấm `INTERNAL_CONTROL`).

## Snapshot bất biến & Phiên bản

- Nội dung hợp đồng được chụp tại thời điểm phát hành gồm: thông tin booking, `customerRefMasked`, thông tin provider, biển số, `vinMasked`, ngày giờ nhận/trả, địa điểm, snapshot giá/ngày/tiền thuê/tiền đặt cọc/tiền tệ, phương thức thanh toán, các chính sách đã snapshot và cảnh báo pháp lý.
- Hash SHA-256 tính từ JSON canonical (`hashContractSnapshot`).
- Trigger PostgreSQL chặn sửa `snapshot_json` và chặn xóa bản ghi hợp đồng đã phát hành.
- Sửa đổi hợp đồng (`POST /contracts/:id/revise`) chuyển bản cũ sang `SUPERSEDED`, tạo bản mới có `version + 1`, `previous_version_id`, `change_reason` và trạng thái `PENDING_CUSTOMER_ACCEPTANCE`.
- Partial unique index `rental_contract_one_active_per_booking_idx` bảo đảm mỗi booking chỉ có tối đa một hợp đồng `ACTIVE`.

## Chấp thuận hợp đồng

- Chỉ khách hàng chủ booking (`booking.customerId === actor.accountId`) mới chấp thuận được qua `POST /contracts/:id/accept`.
- Provider/Staff không thể chấp thuận thay khách hàng.
- Ghi nhận `rental_contract_acceptance` gồm `accepted_by`, `accepted_at`, `snapshot_hash`, `method = 'IN_APP_CONFIRMATION'`, `ip_address`, `user_agent`.

> **LEGAL_REVIEW_REQUIRED (AP05c):** Thao tác chấp thuận trong ứng dụng là bằng chứng vận hành, chưa được xác nhận là chữ ký điện tử hợp lệ theo quy định pháp luật. Không tích hợp nhà cung cấp chữ ký điện tử thương mại khi chưa được phê duyệt.
