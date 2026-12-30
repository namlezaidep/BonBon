# API danh mục công khai

Base `/api/v1`. Swagger v0.5.0 tại `/docs`. Public GET được phép qua BFF `/api/vehicle`. POST/PATCH/DELETE hiện có giữ nguyên cơ chế xác thực.

| Endpoint | DTO và phản hồi |
|---|---|
| GET /vehicles/search | VehicleSearchQuery. Trả `items, total, page, limit`, có `availability` khi gửi đủ hai ngày. |
| GET /vehicles/availability | VehicleAvailabilityQuery. Cần `startDate` và `endDate`. Nhận `location, vehicleId, page, limit`. Trả danh sách `vehicleId, status`, ngày, múi giờ và metadata phân trang. `vehicleId` cố định trả một xe hoặc 404. |
| GET /vehicles/public/:id/catalog | Chi tiết công khai, giá hiện hành, thông tin provider cho khách và `photoIds`. |
| GET /vehicles/public/:id/photos/:photoId | Ảnh PNG công khai thuộc đúng xe. Tệp nhầm xe, đã gỡ, tài liệu hoặc xe hết điều kiện sẽ trả 404. |
| GET /vehicles/public/:id[/cover] | Giữ phản hồi Prompt 05, dùng cổng công khai thống nhất. |
| GET /vehicles/:id | Chi tiết quản trị Prompt 05 vẫn yêu cầu xác thực và quyền đúng phạm vi. |

Tham số Search gồm `keyword, brand, model, category, transmission, fuelType, seats, minPrice, maxPrice, providerType, location, startDate, endDate, sortBy, sortOrder, page, limit`. Dùng `brand` dạng văn bản do schema hiện chưa có ID hãng. `sortBy` nhận `price, updated, name`, `sortOrder` nhận `asc, desc`. Mặc định cập nhật mới trước, giá hoặc tên tăng dần khi chọn trường mà bỏ order. Giới hạn 24 xe/trang, mặc định 12, tối đa trang 1000. Giá lọc là số nguyên VND dưới dạng chuỗi.

Lỗi 400 cho ngày, khoảng giá, phân trang hoặc trường lạ. Lỗi 404 cho ID không có, ngoài phạm vi công khai hoặc địa điểm không khớp khi tra cứu một xe. Mỗi phản hồi API có correlation ID. Kết quả lịch chỉ có ba giá trị AVAILABLE, UNAVAILABLE, UNKNOWN.
