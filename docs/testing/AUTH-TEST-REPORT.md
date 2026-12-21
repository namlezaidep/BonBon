# Báo cáo kiểm thử Master Prompt 03

Ngày 21/12/2026. Node 24.16.0, NestJS 11.2.14, Prisma 7.10.1, Next.js 16.5.3 và PostgreSQL 17.12 thật trên loopback. Git BonBon độc lập. Suite chạy với dữ liệu giả lập, không cần email/SMS ngoài.

| Lệnh | Phạm vi | Pass | Fail | Skip |
|---|---|---:|---:|---:|
| `npm test` | Unit và kiểm tra hồ sơ Foundation | 21 | 0 | 0 |
| `npm run test:auth:unit` | Password hash, DTO, chuẩn hóa, login sai, JWT, rotation/reuse, logout, reset hết hạn, RBAC và trạng thái giấy tờ | 12 | 0 | 0 |
| `npm run test:integration` | PostgreSQL `bonbon_test`, API Nest/Supertest, Swagger | 17 | 0 | 0 |
| `npm run test:e2e` | Playwright Chromium, Next BFF, API và PostgreSQL `bonbon_dev` | 4 | 0 | 0 |

**Tổng 54 pass, 0 fail, 0 skip ở lần chạy cuối.**

- `npm run db:validate` và `npm run db:generate` đạt. `npm run db:migrate` áp dụng thành công migration identity trên `bonbon_test` và `bonbon_dev` qua guard DB cục bộ.
- Thử DDL trong schema tạm của `bonbon_design_review` bằng `psql -X -q -v ON_ERROR_STOP=1`. Nạp migration Foundation và migration identity trong cùng transaction thử. Có 7 bảng trước rollback và 0 schema thử sau rollback.
- `npm run build` đạt cả shared, API và Next.js. `npm audit` báo 0 lỗ hổng. Compose CLI qua `config --quiet`. Runtime container vẫn chưa xác minh vì Docker Engine vắng mặt.
- PostgreSQL chứng minh đăng ký trùng email/điện thoại, cạnh tranh đăng ký, một lần dùng mã dù hai request reset đồng thời, expiry, rotation, thu hồi cả family và mọi phiên. Guard từ chối tài khoản khóa, người không được cấp quyền và truy cập sai provider/branch. Swagger mở được UI/JSON và diễn giải prefix mới, với mock inbox được ẩn.
- Chromium đã đi qua đăng ký, xác minh, login, trang được bảo vệ, làm mới cookie, từ chối quyền ADMIN, logout, yêu cầu mã đặt lại, khôi phục và đăng nhập lại. Browser cũng kiểm tra CSRF và biểu mẫu ở chiều rộng 375px.

## Lỗi tìm được trong quá trình chạy

Suite đầu đã báo thiếu endpoint mới. Lần chạy tích hợp đầu sau migration có một fixture hết hạn vi phạm check constraint do cập nhật hạn tuyệt đối mà chưa cập nhật hạn idle. Đã sửa fixture để kiểm tra trạng thái hợp lệ. BFF nhận 403 do Next dev chuẩn hóa hostname nội bộ, nên đổi sang so Origin với Host đã kiểm tra và giữ đối chiếu scheme. Đã thêm chờ trang đặt lại tải xong trước khi điền form trong E2E. Các lần chạy cuối ở trên đều đạt.

Đã đối chiếu 319 tệp legacy và 13 tệp SQLite/backup theo SHA-256. Kết quả 0 thay đổi. Docker, provider thật, KYC với giấy tờ thật và phát hành quyền Production nằm ngoài các lượt test này.
