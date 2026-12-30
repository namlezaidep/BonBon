# Bảo vệ thao tác đồng thời

Khóa hàng Vehicle là điểm tuần tự hóa giữa tạo/duyệt yêu cầu, điều chuyển và hết hạn. Giao dịch duyệt khóa Vehicle rồi Booking, kiểm tra lại Customer và sửa state/marker/reservation trong cùng transaction. Worker khóa Vehicle trước cập nhật giữ lịch. Nhả giữ lịch và ghi EXPIRED, audit, thông báo cùng commit. Xử lý lại không tạo sự kiện EXPIRED thứ hai.

PostgreSQL dùng `btree_gist` và `EXCLUDE USING gist (vehicle_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&) WHERE (released_at IS NULL)`. Predicate bám dữ liệu đã lưu. Hai nhân viên duyệt gần nhau phải nhìn thấy cùng điều kiện tuần tự; constraint DB tiếp tục là chốt cuối nếu có đường ghi khác. Xung đột lịch trả 409, chỉ Provider của yêu cầu thất bại thấy sự kiện xung đột.

Kiểm thử PostgreSQL thực hiện hai yêu cầu cùng ngày, hai lệnh duyệt song song, thử ghi giữ lịch trực tiếp giao một phần, hai khoảng nối tiếp và hai worker chạy đồng thời. [PostgreSQL range và exclusion](https://www.postgresql.org/docs/17/rangetypes.html).
