# Ghi nhận doanh thu phí (B1.24)

Doanh thu phí nền tảng **chỉ** được ghi nhận khi `booking.status === 'COMPLETED'` và có `completion_event_ref` hợp lệ từ Prompt 12. Không ghi nhận khi booking mới tạo, được duyệt, thanh toán xong nhưng chưa hoàn thành chuyến, hoặc đang tranh chấp.
