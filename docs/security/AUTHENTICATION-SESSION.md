# Xác thực và phiên

Không tìm thấy lỗi cần sửa trong lõi xác thực. Thời hạn token và chính sách đăng nhập giữ nguyên.

| Kiểm soát | Hiện trạng | Test |
|---|---|---|
| Access token | JWT HS256, mặc định 600 giây (cho phép 30–900). Mỗi request đọc lại phiên trong DB, nên thu hồi có hiệu lực ngay | `auth.unit.cjs` |
| Refresh token | Ngẫu nhiên, chỉ lưu hash, dùng một lần. Dùng lại thì thu hồi cả nhóm phiên | `identity.test.cjs` |
| Đăng xuất, đổi mật khẩu | Thu hồi phiên trong DB | `identity.test.cjs` |
| Cookie | HttpOnly, SameSite=Strict, Secure khi HTTPS; không có token trong localStorage | `identity.spec.ts`, `security.spec.ts` |
| CSRF | BFF yêu cầu Origin khớp và header `X-BonBon-Action` | `identity.spec.ts`, `security.spec.ts` |
| Mật khẩu | Argon2id, có hash giả khi tài khoản không tồn tại | `auth.unit.cjs` |
| Brute force | Đăng nhập 25/phút/IP, đăng ký 20/phút/IP, 6 lần/5 phút mỗi định danh | `identity.test.cjs` |
| Thông báo lỗi | Sai mật khẩu, không tồn tại và bị khóa trả giống nhau | `identity.test.cjs` |
| CORS | Chỉ `WEB_ORIGIN`, không gửi credentials | `security.test.cjs` |

## Lạm dụng đăng nhập (AP18b)

| Luồng | Theo IP mỗi phút | Theo định danh | Có lộ tài khoản tồn tại không |
|---|---|---|---|
| Đăng nhập | 25 | 6 lần/5 phút, tính cả định danh không tồn tại | Không: cùng mã lỗi, cùng công việc băm |
| Đăng ký, thêm liên hệ | 20 / 60 | Không | **Có: 409** (SEC18) |
| Gửi lại mã, quên mật khẩu | 10 | 1 mã/60 giây | Không: luôn 202, tối thiểu 150 ms |
| Xác nhận mã | 20 / 15 | Mã ngẫu nhiên 256 bit, dùng một lần | Không |
| Refresh | 20 | Token ngẫu nhiên; dùng lại thì thu hồi nhóm phiên | Không |

- **Dò từ nhiều IP vào một tài khoản:** bị chặn bởi giới hạn theo định danh.
- **Thử một mật khẩu trên nhiều tài khoản từ nhiều IP:** chưa có lớp phát hiện. Audit có `AUTH_DENIED` để theo dõi, không chứa định danh.
- **Cố ý khóa tài khoản người khác:** 6 lần sai làm chủ tài khoản không đăng nhập được tới 5 phút, và có thể lặp lại. Phiên đang mở không bị ảnh hưởng.

Prompt 14.1 đã làm, không đổi số lần hay thời gian khóa: audit `LOGIN_THROTTLED` một dòng cho mỗi định danh mỗi lần bị khóa, không ghi định danh; bảng đếm chứa 100.000 định danh thay cho 2.048.

**Chờ OWNER chọn (PENDING_OWNER_APPROVAL):**
1. Khóa: giữ như hiện nay; hoặc tăng dần thời gian chờ; hoặc bỏ qua khóa cho thiết bị từng đăng nhập thành công; hoặc CAPTCHA sau vài lần sai.
2. Đăng ký trùng: giữ 409; hoặc luôn trả 202 và gửi thông báo tới liên hệ đó. Cách sau kín hơn nhưng cần dịch vụ email/SMS thật.

Còn mở: SEC14, SEC15, SEC18 trong [danh sách phát hiện](SECURITY-BASELINE.md). HSTS và TLS phụ thuộc hạ tầng triển khai, chưa cấu hình.
