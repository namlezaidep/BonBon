# Quy trình hoàn tiền (Refund Workflow)

1. Mọi hoàn tiền phải tham chiếu `payment_id` và `booking_id` gốc (có thể liên kết thêm `payment_allocation_id` và `payment_exception_id`).
2. Các loại hỗ trợ: `RENTAL_FEE_REFUND`, `DEPOSIT_REFUND`, `PARTIAL_PAYMENT_REFUND`, `LATE_PAYMENT_REFUND`, `POST_COMPLETION_REFUND`.
3. Hệ thống khóa theo thứ tự `vehicle` → `booking` → `payment` → `refund`, tính số tiền đã thực thu (gồm cả `LATE_PAYMENT_AFTER_EXPIRY` từ Prompt 09) trừ tổng refund đang hoạt động/thành công, chặn hoàn vượt số tiền đã thu.
4. Yêu cầu mới bắt đầu ở `PENDING_REVIEW`, chỉ `FINANCE`/`ADMIN` được duyệt và thực hiện (không bao giờ tự động chuyển tiền khi chưa phê duyệt).
5. Khi giải quyết khiếu nại tiền cọc còn dư `> 0`, hệ thống tự tạo yêu cầu `DEPOSIT_REFUND` ở trạng thái `PENDING_REVIEW` chờ Finance kiểm tra và thực hiện.
