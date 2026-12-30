# Trạng thái Booking

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> CANCELLED: Customer chủ động hủy
  REQUESTED --> REJECTED: Provider ghi lý do
  REQUESTED --> APPROVED_AWAITING_PAYMENT: giữ lịch và marker cùng transaction
  APPROVED_AWAITING_PAYMENT --> EXPIRED: đã ghi chứng cứ commit và quá hạn
```

Dùng tên đã thống nhất trong thiết kế BR11/BR12. REQUESTED không giữ lịch. APPROVED_AWAITING_PAYMENT giữ lịch từ commit duyệt. EXPIRED, CANCELLED và REJECTED không giữ lịch.

CONFIRMED, IN_PROGRESS, COMPLETED nằm trong mô hình cho các Prompt sau. Runtime Prompt 08 không có chuyển trạng thái xác nhận thuê. Prompt 09 chỉ được thêm chuyển sang CONFIRMED sau khi ghi nhận đủ cả tiền thuê và tiền cọc hợp lệ trong cùng một checkout; cần bổ sung cổng chứng cứ thanh toán và phối hợp với worker expire dưới cùng khóa.

Clock bắt đầu ở PENDING_COMMIT_TIMESTAMP sau duyệt và chuyển READY khi tìm thấy timestamp commit. Khi mất chứng cứ, CLOCK_EXCEPTION giữ nguyên reservation, ghi audit và tiếp tục thử; khách không thấy countdown tự tạo. Thời điểm commit và deadline đã lưu là bất biến. Sau deadline, worker ghi EXPIRED cùng lúc với giải phóng lịch.
