# Bàn giao Vehicle Module

Đăng xe C2C/B2C, phân quyền theo chi nhánh, bản quét riêng tư, quản lý ảnh, duyệt STAFF, hồ sơ bổ sung, giá và trạng thái listing đã được nối từ UI qua BFF, Nest và Prisma. PostgreSQL quản lý định danh và lịch sử. Điều chuyển có transaction và lịch sử, mặc định dừng khi chưa xác minh cam kết với khách hàng.

Màn hình dùng tiếng Việt. Chủ xe/doanh nghiệp vào **Quản lý xe**, STAFF vào **Xét duyệt hồ sơ xe** trong khu vực xét duyệt. Trang công khai mở từ hồ sơ xe đã công khai. Các route là `/xe/nha-cung-cap/[providerId]`, `/xe/ho-so/[id]`, `/staff/xe`, `/staff/xe/[id]` và `/xe/cong-khai/[id]`.

- [Thiết kế](VEHICLE-MODULE-DESIGN.md)
- [Migration](DATABASE-CHANGES.md)
- [API](VEHICLE-API.md)
- [Kiểm thử](TEST-REPORT.md)
- [Bảo mật](SECURITY-REVIEW.md)
- [Các phụ thuộc](OPEN-DECISIONS.md)
