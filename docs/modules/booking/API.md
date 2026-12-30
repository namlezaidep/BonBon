# API Booking

Prefix `/api/v1`. Swagger v0.7.0 tại `/docs`. Các request dưới đây cần tài khoản có phiên đăng nhập hợp lệ. BFF Next kiểm tra origin cho thao tác ghi.

| Route | Chức năng |
|---|---|
| GET /bookings/eligibility | Kiểm tra điều kiện thuê của chính mình, trả boolean. |
| POST /bookings | Tạo yêu cầu. Body `vehicleId, startDate, endDate, requestKey, priceVersionId, policyVersionIds`. |
| GET /bookings/my | Yêu cầu của khách, tình trạng và thông báo gần nhất. |
| GET /bookings/:id | Chi tiết yêu cầu của khách. |
| POST /bookings/:id/cancel | Khách hủy yêu cầu đang chờ duyệt. |
| GET /provider/bookings[/:id] | Danh sách và chi tiết đúng xe/chi nhánh. |
| POST /provider/bookings/:id/approve | Duyệt và giữ lịch nguyên tử. |
| POST /provider/bookings/:id/reject | Từ chối, body `reason` dài 3–350 ký tự sau khi trim. |
| GET /staff/bookings[/:id] | STAFF/ADMIN giám sát và xem lịch sử có actor/correlation ID. |

Danh sách nhận `status, code, before, limit`. Trang mặc định 20, tối đa 50. `next` là cursor của trang tiếp theo. Mỗi dòng có thông tin xe, ngày, giá snapshot và thông báo mới nhất. Chi tiết có giờ chính thức từ server và các snapshot đã lưu, không có giấy tờ định danh.

`requestKey` do client tạo theo từng lần gửi và giữ lại khi retry cùng yêu cầu. Cặp khách–key duy nhất, dùng một key cho payload khác trả 409. ID phiên bản giá và chính sách lấy từ báo giá để kiểm tra khách đang xác nhận đúng dữ liệu. Backend tự đọc lại tiền và chính sách.

400 cho ngày/DTO không hợp lệ; 403 khi chưa đủ điều kiện hoặc hành động bị cấm; 404 với yêu cầu ngoài phạm vi; 409 cho xung đột lịch, trạng thái hoặc báo giá đã đổi; 503 khi DB tắt chứng cứ commit. Expire là worker nội bộ Nest, không có route HTTP.
