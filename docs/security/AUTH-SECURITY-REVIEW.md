# Rà soát bảo mật xác thực

| Kiểm soát | Triển khai và phạm vi |
|---|---|
| Credential | Argon2id có salt. Hash phiên và mã dùng một lần bằng SHA-256 trên giá trị ngẫu nhiên 256 bit. API không ghi token, password, mã, email hay điện thoại vào log. |
| Khóa tài khoản và brute force | PostgreSQL tra trạng thái hiện hành. Hạn mức endpoint Nest và giới hạn 6 lần/5 phút cho định danh đăng nhập chuẩn hóa trong bộ nhớ. Runtime hiện tại là một tiến trình local. |
| Khôi phục | Phản hồi giống nhau với liên hệ có và không có account; cùng ngưỡng chờ tối thiểu. Chênh lệch dưới tải vẫn cần đánh giá trước khi nối provider thật. Mã có hạn và dùng một lần, reset thu hồi phiên trong DB. |
| Rotation | Khóa account và đọc lại session. Hoạt động đồng thời không tạo hai phiên hợp lệ. Reuse thu hồi cả family. Hạn tuyệt đối và idle được kiểm tại backend. |
| Trình duyệt | Cookie `HttpOnly`, `SameSite=Strict`, `Secure` khi HTTPS. HTTP chỉ cho loopback. BFF yêu cầu Origin chính xác theo Host, scheme và custom header, giới hạn kích thước JSON, giới hạn đường dẫn upstream và không gửi raw token trong response body. |
| RBAC | Quyền được truy vấn từ DB, contextual check đối chiếu provider và branch. Cấp quyền nội bộ cần ADMIN và profile bổ sung, cấm tự cấp và mặc định tắt. |
| Audit | Sự kiện đăng ký, mã, login, rotation/reuse, logout, đổi mật khẩu và cấp quyền lưu correlation ID và metadata tối thiểu. Lý do cấp quyền chỉ nhập văn bản vận hành. Trigger Foundation bảo vệ ghi nối tiếp trong phạm vi quyền DB hiện tại. |
| Môi trường thử | API chỉ bind loopback, cấu hình synthetic-only, inbox giới hạn dung lượng và TTL, key khác JWT secret. Playwright tạo key riêng. Pipeline thử dùng dữ liệu giả lập. |

Tham chiếu cho băm mật khẩu, cookie, bảo vệ request và reset mật khẩu. [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Next.js Authentication](https://nextjs.org/docs/app/guides/authentication) · [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) · [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

## Cổng trước khi mở ngoài môi trường local

AP06/AP16 về lưu trữ và quyền truy cập dữ liệu, AP08 về bootstrap, MFA và quyền đặc biệt, AP11 về email/SMS thật. Hạn mức phân tán, lưu giữ/purge token hết hạn, quản trị secret, TLS đi qua proxy và sao lưu/khôi phục cần kiểm tra ở môi trường triển khai. Module giữ cổng Production của Foundation.
