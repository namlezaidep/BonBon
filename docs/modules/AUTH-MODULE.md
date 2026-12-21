# Module xác thực BonBon

## Phạm vi và cấu trúc

NestJS AuthModule cung cấp đăng ký, xác minh liên hệ, đăng nhập, JWT, refresh rotation, thu hồi phiên và đổi/đặt lại mật khẩu. `IdentityService` xử lý account, contact và challenge. `AuthService` quản lý phiên. `JwtAccessStrategy` xác minh JWT và tra phiên PostgreSQL. `AccessGuard` bảo vệ mặc định, `@Public` dành cho điểm vào công khai và `@CurrentUser` lấy định danh đã xác minh. `AuditModule` lưu hành động bảo mật.

## API

Tiền tố chuẩn là `/api/v1`. Alias `/v1` giữ tương thích Foundation. Swagger UI ở `/docs`, OpenAPI JSON ở `/docs-json`. API JWT dành cho client trực tiếp. Trình duyệt dùng route handler Next.js cùng origin và nhận cookie `HttpOnly`.

| Endpoint | Dữ liệu vào | Thành công | Quyền |
|---|---|---|---|
| `POST /auth/register` | `contact`, `password` từ 12 đến 128 ký tự | 202 và `accepted: true` | Công khai, giới hạn tần suất |
| `POST /auth/verification/request` | `contact` | 202, phản hồi chung | Công khai |
| `POST /auth/verify` | `contact`, `code`, `password` | 204 | Mã xác minh hợp lệ |
| `POST /auth/login` | `contact`, `password` | 200, access/refresh và thời hạn | Công khai |
| `POST /auth/refresh` | `refreshToken` | 200, cặp token mới | Refresh token còn hiệu lực |
| `POST /auth/logout` | Bearer | 204 | Thu hồi family của phiên hiện tại |
| `POST /auth/logout-all` | Bearer | 204 | Thu hồi mọi phiên của chính mình |
| `POST /auth/password-reset` | `contact` | 202, phản hồi chung | Công khai |
| `POST /auth/password-reset/confirm` | `contact`, `code`, mật khẩu mới trong `password` | 204 | Mã reset dùng một lần |
| `POST /auth/password/change` | `currentPassword`, mật khẩu mới trong `password` | 204 | Bearer và mật khẩu hiện tại |

Ví dụ đăng ký với `contact: "customer@example.invalid"` và một mật khẩu giả lập mới. Lỗi chuẩn gồm `code`, `message`, `correlationId`. 400 cho dữ liệu sai, 401 cho xác thực thất bại, 403 cho thiếu quyền, 409 cho liên hệ trùng và 429 khi chạm hạn mức. API tài khoản dùng `Cache-Control: no-store`.

## Vòng đời

1. Chuẩn hóa email hoặc điện thoại. Tạo account `PENDING_CONTACT`, contact chưa xác minh, grant `CUSTOMER` và challenge trong cùng giao dịch. PostgreSQL unique theo `kind, normalized`; đăng ký đồng thời chỉ tạo một identity.
2. Phát mã sau commit qua provider giả lập. Xác minh tiêu thụ mã trong giao dịch khóa account. Với đăng ký mới, người nắm mã chọn mật khẩu kích hoạt. Với liên hệ thêm vào account đang hoạt động, phải có mã và mật khẩu hiện tại.
3. Login chỉ thành công khi account hoạt động, contact đã xác minh và Argon2id khớp. Lỗi sai mật khẩu, không tồn tại và trạng thái khóa có cùng đáp ứng công khai. Kiểm tra lặp theo endpoint và định danh chuẩn hóa.
4. JWT có `sub`, `sid`, thời gian phát/hết hạn, issuer và audience. Mặc định 600 giây, cấu hình `AUTH_ACCESS_TTL_SECONDS` trong khoảng 30–900 giây. Mỗi request bảo vệ tra account và session hiện tại.
5. Refresh token ngẫu nhiên lưu SHA-256. Khóa account rồi đọc lại phiên, đánh dấu phiên cũ đã rotate và tạo phiên mới cùng family. Hạn tuyệt đối 7 ngày và thời gian không hoạt động mặc định 24 giờ. Khi phát hiện reuse, thu hồi family trong giao dịch trước khi trả 401. Với hai refresh đồng thời dùng cùng token, chỉ một có thể phát hành cặp mới và lần reuse làm cặp mới mất hiệu lực.
6. Mã VERIFY hết hạn sau 10 phút, RESET sau 15 phút. Mã lưu hash, tái phát hành thay mã cũ và có khoảng chờ 60 giây với mã đang dùng. Đổi/reset mật khẩu thu hồi mọi session và mã reset còn hiệu lực trong giao dịch; người dùng đăng nhập lại.

## Chạy thử

Chạy bốn script DB và khởi động web/API theo README. Dùng địa chỉ `.invalid` hoặc số điện thoại giả lập. Tùy chọn đặt `BONBON_MOCK_INBOX_KEY` trong `.env` thành 64 ký tự hex ngẫu nhiên khác JWT secret, rồi khởi động lại API. Gửi `POST /api/v1/auth/mock-inbox` trực tiếp đến API loopback, với header `X-BonBon-Mock-Key` và body chứa `contact`, `purpose` là `VERIFY` hoặc `RESET`. Đọc mã từ phản hồi trong môi trường thử và nhập vào biểu mẫu. Inbox được bỏ khỏi Swagger và Next BFF. Khi khóa tắt, API vẫn tạo challenge nhưng provider không giữ mã để đọc. Playwright tự cấu hình khóa riêng khi chạy suite.

Chạy `npm run test:auth:unit`, `npm run test:integration` trên `bonbon_test` và `npm run test:e2e`. [Báo cáo kiểm thử](../testing/AUTH-TEST-REPORT.md)
