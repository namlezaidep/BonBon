# API Vehicle Module

Base path `/api/v1`. Xem hợp đồng Nest Swagger tại `/docs`. Frontend gửi từ cùng origin qua `/api/vehicle/[...path]`.

| Method | Route | Chức năng |
|---|---|---|
| POST | /vehicles | Tạo bản nháp |
| GET | /vehicles/providers/:providerId[/options] | Danh sách, lọc chi nhánh và ngữ cảnh quyền |
| GET, PATCH | /vehicles/:id | Chi tiết, cập nhật |
| POST | /vehicles/:id/submit, /price, /listing, /transfer | Gửi, giá, công khai, điều chuyển |
| POST | /vehicles/:id/media, /photos/order | Tải tệp multipart, đổi thứ tự và ảnh đại diện |
| GET, DELETE | /vehicles/:id/media/:mediaId | Đọc hoặc gỡ khỏi hồ sơ hiện hành |
| GET | /staff/vehicles[/:id] | Hàng đợi và lịch sử |
| POST | /staff/vehicles/:id/review | Ghi quyết định STAFF |
| GET | /staff/vehicles/:id/media/:mediaId | Đọc bản ảnh hoặc tài liệu |
| GET | /vehicles/public/:id[/cover] | Chi tiết/ảnh đại diện công khai |

Gửi version hiện hành cho mọi thao tác ghi sau khi tạo. Giá gửi chuỗi số VND dương. Lỗi 403 là sai quyền, 409 là xung đột phiên bản, định danh hoặc điều kiện hiện hành. Nội dung lỗi đã được giảm thông tin, có correlation ID.
