# Search và Availability Lookup

Khách mở **Tìm xe** từ điều hướng BonBon hoặc vào `/tim-xe`. Từ khóa, bộ lọc, khoảng ngày, sắp xếp và trang nằm trên URL. Trang chi tiết `/xe/cong-khai/[id]` dùng cùng danh mục, có ảnh, giá ngày, điểm nhận, thông tin nhà cung cấp và tra cứu lịch.

Backend Nest dùng `SearchService` và một view PostgreSQL cho điều kiện công khai dùng chung giữa danh sách, chi tiết, ảnh và khả dụng. DTO xác thực tại API. Frontend hiển thị kết quả được Backend tính và giữ điều kiện tìm khi quay lại danh sách.

- [API](API.md)
- [Nghiệp vụ tìm xe](BUSINESS-RULES.md)
- [Tra cứu lịch](AVAILABILITY-LOGIC.md)
- [Kiểm thử](TEST-REPORT.md)
