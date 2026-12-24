# Báo cáo kiểm thử Vehicle Module

Kiểm thử local với PostgreSQL BonBon riêng và dữ liệu giả lập. Tổng cộng 72 test đạt, gồm toàn bộ 67 test baseline.

| Lệnh | Kết quả |
|---|---|
| npm test | 32/32. Baseline và luật xét duyệt, giá, nghĩa vụ điều chuyển. |
| npm run test:auth:unit | 12/12. Baseline Auth. |
| npm run test:integration | 21/21. API, quyền theo ngữ cảnh, lưu và đọc tệp, race VIN, lịch sử giá, kiểm tra nghĩa vụ và điều chuyển. |
| npm run test:e2e | 7/7. Baseline, đăng xe C2C/B2C, quyền VEHICLE_MANAGER, ảnh, bổ sung, STAFF duyệt nghi vấn, giá, tạm ngừng và điều chuyển bị chặn khi chưa xác minh. |
| npm run db:validate, db:generate, db:migrate | Đạt. Hai database BonBon local có đủ bốn migration. Đã đối chiếu index VIN, index ảnh đại diện và trigger bất biến. |
| npm run build | Đạt. Shared, Nest và Next, gồm kiểm tra TypeScript. Dự án chưa có script lint riêng. |
| npm audit | 0 cảnh báo lỗ hổng. |

Đã so SHA-256 319/319 tệp nguồn baseline ShowroomXe bằng quyền đọc chia sẻ để tránh ảnh hưởng tệp SQLite đang được ứng dụng cũ mở.

Trong quá trình kiểm thử, lần đầu upload trả 400 vì thuộc tính mô tả Swagger chưa có quy tắc xác thực DTO. Đã sửa và chạy lại. Browser kiểm tra trạng thái 404 trên API sau khi tạm ngừng và xác nhận trang không còn hiển thị chi tiết. Điều chuyển thành công được kiểm bằng integration với adapter giả lập trả CLEAR.

Lần chạy còn cảnh báo deprecation từ trình điều khiển PostgreSQL và một cảnh báo React trong Next dev. Production build và các assertion đều đạt.
