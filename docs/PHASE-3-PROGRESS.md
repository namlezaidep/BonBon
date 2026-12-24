# Tiến độ Phase 3 BonBon

## Master Prompt 05

Đăng xe C2C/B2C, duyệt STAFF, ảnh và chứng từ, giá có lịch sử, listing và chống trùng VIN đã được triển khai. Adapter điều chuyển mặc định trả UNKNOWN cho đến khi Prompt 07 xác minh cam kết. Xem [bàn giao Vehicle Module](phase-3/vehicle-management/IMPLEMENTATION-REPORT.md).

## Master Prompt 04

**Hoàn thành module Quản lý Nhà cung cấp (C2C Host + B2C Business + Branch + Employee + Ownership/Transfer Foundation)** trên môi trường local synthetic với PostgreSQL 17. Xem đầy đủ tài liệu tại [docs/phase-3/provider-management/](phase-3/provider-management/IMPLEMENTATION-REPORT.md).

- C2C Host: đăng ký trên tài khoản hiện có, xác minh có phiên bản (B1.5), đính kèm metadata tài liệu, chống tự duyệt (API + DB trigger), hàng đợi xét duyệt `STAFF`.
- B2C Business: đăng ký, cổng xác minh trước khi vận hành, quản lý chi nhánh (soft deactivate, B1.10), quản lý nhân viên & lời mời bảo mật (token SHA-256), phân quyền theo ngữ cảnh 5 chức danh cố định (B1.9, B1.11, B1.12), bảo vệ `OWNER` cuối cùng, thu hồi tức thời.
- Nền tảng B1.13/B1.14/B1.15/B1.18: bằng chứng quyền sở hữu/khai thác, liên kết đơn vị vận hành duy nhất theo VIN/vehicle_ref, và hợp đồng chuyển xe `BranchTransferContractService` sẵn sàng cho Prompt 05 (Vehicle Management).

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
