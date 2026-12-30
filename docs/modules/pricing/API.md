# API Pricing và Rental Policies

Prefix `/api/v1`. API hiện diện trong Swagger v0.6.0. Điều kiện lỗi chung dùng correlation ID.

| Method và đường dẫn | Quyền / dữ liệu |
|---|---|
| GET /vehicles/:id/pricing | Công khai theo điều kiện niêm yết. Giá, VND, ID và số phiên bản, thời điểm hiệu lực. |
| PUT /vehicles/:id/pricing | Provider có quyền. Body `version, dailyPrice, reason?`. Version là phiên bản hồ sơ xe để bảo vệ ghi đồng thời. |
| POST /vehicles/:id/price | Endpoint Prompt 05 tiếp tục gọi cùng logic và cùng cổng quyền mới. |
| GET /vehicles/:id/pricing/history | Quản lý giá đúng phạm vi. Đến 100 bản, có giá trước và sau, người ghi, lý do, trạng thái và thời điểm. |
| POST /pricing/quote | Công khai. Body `vehicleId, startDate, endDate`, ngày ISO `YYYY-MM-DD`. Chỉ trả báo giá tiền thuê, tham chiếu giá và chính sách. |
| GET /vehicles/:id/policies | Chính sách công khai đã có hiệu lực. |
| GET /vehicles/:id/policies/manage | Provider được phép xem bản nháp và lịch sử xe. |
| POST /vehicles/:id/policies | Provider được phép tạo chính sách theo `category, content`. |
| PUT /policies/:id | Tạo phiên bản bản nháp từ `version, content`. |
| POST /policies/:id/submit | Gửi duyệt phiên bản hiện tại. |
| DELETE /policies/:id | Ngừng áp dụng và giữ các phiên bản. Body `version`. |
| GET /staff/rental-policies | STAFF xem hàng duyệt Provider. ADMIN xem chính sách BonBon và bản chờ duyệt. |
| POST /staff/rental-policies/platform | ADMIN tạo bản nháp BonBon. |
| POST /staff/rental-policies/:id/review | STAFF độc lập cho Provider hoặc ADMIN độc lập cho Platform. Body `version, action, reason, expiresAt?`. |

400 cho dữ liệu sai, 403 cho sai quyền, 404 cho xe không công khai hoặc tài nguyên không tồn tại, 409 cho xung đột phiên bản hoặc điều kiện duyệt, 422 cho tiền thuê vượt miền lưu trữ VND. API công khai không trả ID tài khoản, Provider nội bộ trong báo giá, hồ sơ xét duyệt hay bản nháp.
