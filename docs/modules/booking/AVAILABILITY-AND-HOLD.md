# Lịch thuê và giữ lịch

Booking lưu hai mốc UTC từ đầu ngày giờ Việt Nam trong khoảng nửa mở `[ngày nhận, ngày trả)`. Cùng xe, hai khoảng giao nhau khi `start1 < end2 && start2 < end1`. Khoảng nối nhau tại biên hợp lệ. Dùng giới hạn 1–30 ngày Prompt 07.

Search và chi tiết tra cứu lịch thực tế từ `booking_reservation`, đọc theo lô. REQUESTED không tạo reservation. APPROVED_AWAITING_PAYMENT giữ lịch ngay cả khi đang khôi phục chứng cứ đồng hồ. Lịch chỉ được nhả khi EXPIRED đã commit. CONFIRMED và IN_PROGRESS từ các Prompt sau tiếp tục giữ lịch cho tới khi workflow tương ứng nhả reservation.

Worker in-process quét các xe theo lô mỗi 10 giây, khóa xe và đối chiếu lại DB. Đọc chi tiết đã xác thực và thao tác tạo/duyệt cùng xe cũng có đường reconcile. Trước khi duyệt, reconcile giải phóng giữ lịch đã hết hạn có thể xác minh, kể cả worker chưa tới. CLOCK_EXCEPTION giữ lịch để tránh cấp trùng. Chứng cứ không khôi phục được yêu cầu đội vận hành xử lý theo gate AP09.

Mốc hết hạn là thời gian commit + 30 phút. Expire dùng điều kiện DB `clock_timestamp() > payment_expires_at`; tại thời điểm đúng bằng deadline chưa expire. Đối chiếu [PostgreSQL commit timestamp](https://www.postgresql.org/docs/17/functions-info.html).
