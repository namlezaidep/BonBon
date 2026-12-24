# Xét duyệt hồ sơ xe

`DRAFT → PENDING_REVIEW → UNDER_REVIEW → APPROVED | NEEDS_RESUBMISSION | REJECTED`. Nhà cung cấp có thể bổ sung và gửi lại. Bắt buộc ghi lý do khi STAFF thực hiện thao tác. Hồ sơ đang chờ hoặc đang duyệt được khóa đối với cập nhật từ nhà cung cấp. Phiên bản cũ nhận HTTP 409.

Hàng đợi lọc theo trạng thái và cờ nghi vấn trùng. STAFF đối chiếu định danh, ảnh, tài liệu và quyền khai thác, sau đó xác nhận kết quả đối chiếu khi có cờ. API chặn người tạo, người quản lý xe, chủ tài khoản Provider và thành viên đang hoạt động của doanh nghiệp thực hiện xét duyệt hồ sơ đó. Ghi chú nội bộ chỉ dành cho STAFF. Các bản đã nộp, tệp tham chiếu và quyết định được giữ trong lịch sử.
