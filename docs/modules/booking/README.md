# Booking BonBon

Khách đủ điều kiện xác minh CCCD và GPLX gửi yêu cầu từ trang chi tiết xe. Nhà cung cấp xem, duyệt hoặc từ chối theo xe và chi nhánh. Chỉ khi duyệt thành công hệ thống mới giữ lịch và mở cửa sổ 30 phút tính từ commit PostgreSQL. Cửa sổ hết hạn khi đã qua deadline; worker giải phóng lịch bằng giao dịch.

| Màn hình | Đường dẫn |
|---|---|
| Customer | `/yeu-cau-thue` và `/yeu-cau-thue/[id]` |
| C2C/B2C | `/nha-cung-cap/yeu-cau-thue` và chi tiết |
| STAFF/ADMIN | `/staff/yeu-cau-thue` và chi tiết đọc |

Notification in-app lấy từ sự kiện Booking đã commit, có đối tượng xem thích hợp. Hệ thống hiện không có nhà cung cấp gửi thông báo ngoài ứng dụng, nên không bật email, SMS, push hoặc nhắc sắp hết hạn. Audit chung và lịch sử Booking cùng ghi với hành động.

- [API](API.md)
- [Quy trình](BOOKING-WORKFLOW.md)
- [Trạng thái](STATE-MACHINE.md)
- [Khả dụng và giữ lịch](AVAILABILITY-AND-HOLD.md)
- [Đồng thời](CONCURRENCY.md)
- [Snapshot](SNAPSHOT-RULES.md)
- [Kiểm thử](TEST-REPORT.md)
