# An toàn xe

Xe bị khóa khi có `vehicle_safety_flag` chưa mở. Mỗi sự cố giữ khóa riêng; xe chỉ hoạt động lại khi mọi khóa đã mở.

- Tự khóa khi mức `CRITICAL` hoặc xe được báo không chạy an toàn được. Báo cáo của khách chỉ tự khóa khi họ đang giữ xe (`IN_PROGRESS`, `RETURN_PENDING_INSPECTION`).
- Khi khóa: xe biến mất khỏi tìm kiếm, trang công khai, báo giá; không tạo, duyệt, mở checkout hay xác nhận nhận xe được. Trigger DB chặn thêm một lớp.
- Webhook thanh toán không bị chặn để không mất dấu tiền đã nhận.
- Booking đã có **không bị tự hủy hay tự hoàn tiền**. STAFF và provider thấy danh sách ảnh hưởng để liên hệ.
- Mở khóa: chỉ STAFF độc lập với xe, kèm lý do và bằng chứng thuộc đúng sự cố. Đóng sự cố hoặc hạ mức độ không mở khóa.
