# Tiến độ Phase 3 BonBon

## Master Prompt 03

**Hoàn thành phạm vi module xác thực local với provider giả lập.** Lần chạy cuối có 54 test pass, build thành công và migration đã chạy trên hai database BonBon. Việc xác minh Docker runtime của Foundation vẫn mở.

Tái kiểm tra Foundation cho thấy PostgreSQL native, Prisma, NestJS, Next.js, Git và bộ test chạy được. Compose CLI xác thực cấu hình. Docker Engine vẫn thiếu trên máy hiện tại. B1.1–B1.4 là nguồn xác nhận trực tiếp từ Prompt 03, bổ sung phần nguồn còn thiếu của AP14. Các quy tắc B1.5–B1.64 ngoài phạm vi được cấp vẫn chờ nguồn.

| Hạng mục | Phạm vi triển khai |
|---|---|
| Identity và Auth | Đăng ký, thêm/xác minh liên hệ, login, JWT, refresh, logout, reset và đổi mật khẩu trong môi trường giả lập. |
| RBAC | Guard mặc định, quyền DB, contextual provider/branch, cấp role nội bộ với cổng thử giới hạn. |
| Web | Các màn hình xác thực tiếng Việt, profile, trạng thái truy cập và BFF cookie. |
| DB | Migration `202612210001_identity_auth` bổ sung challenge và mô hình lịch sử review giấy tờ, giữ dữ liệu Foundation. |
| Gate | KYC thật, MFA và provisioning production, gửi email/SMS thật, tenant nghiệp vụ, xe, booking và thanh toán giữ ngoài phạm vi. |

Xem [Auth](modules/AUTH-MODULE.md), [User](modules/USER-MODULE.md), [RBAC](modules/RBAC-MODULE.md), [rà soát bảo mật](security/AUTH-SECURITY-REVIEW.md) và [báo cáo test](testing/AUTH-TEST-REPORT.md).
