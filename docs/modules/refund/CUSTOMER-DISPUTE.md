# Khiếu nại khách hàng (Customer Dispute)

Tuân thủ B1.39–B1.40:
- Khách hàng có **24 giờ** kể từ khi thông báo được xác nhận gửi/tiếp nhận thành công (`notified_at` + `notification_delivery_id`) để đồng ý hoặc gửi khiếu nại.
- Nếu khách khiếu nại: tạo `customer_dispute`, khóa `deposit_deduction` ở trạng thái `DISPUTED`, tiếp tục giữ số tiền đang tranh chấp.
- Không có bằng chứng gửi thông báo thì worker **không được phép** tự chốt hết hạn (`deduction_scope_guard` chặn ở tầng PostgreSQL).
- Hết hạn 24 giờ mà khách không khiếu nại: worker chốt nội bộ `DEADLINE_EXPIRED_NO_DISPUTE` (vẫn bảo lưu các quyền pháp lý bắt buộc của khách hàng).
