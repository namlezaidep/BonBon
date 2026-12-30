# BonBon

Marketplace cho thuê ô tô tự lái, gồm chủ xe cá nhân (C2C) và doanh nghiệp nhiều chi nhánh (B2C). Mã nguồn bao phủ đăng ký và xét duyệt, đăng xe, tìm kiếm, đặt xe, thanh toán, hợp đồng, bàn giao và trả xe, sự cố và bảo hiểm, khấu trừ và khiếu nại, hoàn tiền, phí nền tảng, giải ngân.

> **Trạng thái: đang phát triển, chỉ chạy cục bộ với dữ liệu giả lập, chưa sẵn sàng production.** Thanh toán, hoàn tiền, chuyển khoản, email và SMS đều là giả lập. Booking thông thường chưa thanh toán được vì mức tiền cọc chưa được phê duyệt (AP02).

Xem [tiến độ Phase 3](docs/PHASE-3-PROGRESS.md), [module xác thực](docs/modules/AUTH-MODULE.md) và [Design Gate](docs/DESIGN-GATE-REVIEW.md).

## Công nghệ

| Phần | Công nghệ |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript |
| API | NestJS 11, Prisma 7, Swagger |
| Database | PostgreSQL 17 |
| Kiểm thử | Node test runner, Supertest, Playwright |
| Tổ chức mã | npm workspaces |

## Kiến trúc

```text
Trình duyệt → apps/web (Next.js: trang và proxy /api/*) → apps/api (NestJS, /api/v1) → PostgreSQL
```

- `apps/web`: giao diện theo vai trò. Token nằm trong cookie HttpOnly; proxy chỉ chuyển tiếp các đường dẫn được phép.
- `apps/api`: nghiệp vụ, phân quyền, worker hết hạn thanh toán và SLA khiếu nại. Schema và migration ở `apps/api/prisma`.
- `packages/shared`: kiểu dữ liệu và quy tắc dùng chung. `packages/config`: cấu hình TypeScript.
- `tests`: unit và E2E. Test tích hợp ở `apps/api/test`. `infra`: PostgreSQL bằng Docker Compose.
- `docs`: nghiệp vụ, thiết kế, bảo mật và báo cáo từng giai đoạn. Xem [kiến trúc](docs/12-SYSTEM-ARCHITECTURE.md) và [thay đổi](docs/CHANGELOG.md).

## Cấu hình môi trường

[.env.example](.env.example) liệt kê các biến; biến tùy chọn được để dạng ghi chú. Bắt buộc có `DATABASE_URL`, `POSTGRES_PASSWORD`, `JWT_SECRET`, `SEED_PASSWORD` và `BONBON_SYNTHETIC_ONLY=true`. Không commit `.env`.

## Chạy cục bộ

Yêu cầu Node 22.18+ trong dòng 22, hoặc Node 24 trở lên, npm, Git, Docker Engine và Compose. Chạy các lệnh từ thư mục BonBon.

1. Cài dependency bằng `npm ci`.
2. Sao chép `.env.example` thành `.env`. Tạo mật khẩu PostgreSQL cục bộ, đặt cùng mật khẩu đã URL-encode trong `DATABASE_URL`, và tạo `JWT_SECRET` cùng `SEED_PASSWORD` riêng. Có thể tạo chuỗi hex bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Giữ `BONBON_SYNTHETIC_ONLY=true`.
3. Chạy `docker compose --env-file .env -f infra/compose.yaml up -d --wait postgres`. Cluster dùng project `bonbon-local`, volume `bonbon_pg17`, database `bonbon_dev` và cổng `127.0.0.1:55432`. Nếu dùng PostgreSQL 17 cài sẵn, cần cluster tách biệt có cùng cổng, tài khoản `bonbon_dev`, database `bonbon_dev` và SCRAM. Chỉ chạy một cluster trên cổng này.
4. Chạy lần lượt `npm run db:validate`, `npm run db:generate`, `npm run db:migrate`, `npm run db:seed`. Các script DB mặc định chỉ chấp nhận môi trường giả lập và URL BonBon cục bộ. Migration nằm trong `apps/api/prisma/migrations`; không sửa migration đã áp dụng. Seed tạo tài khoản `customer@example.invalid` với mật khẩu lấy từ `.env`.
5. Mở hai terminal. Chạy `npm run dev:api` và `npm run dev:web`. Web có [trang đăng nhập](http://127.0.0.1:4101/dang-nhap), API có [readiness](http://127.0.0.1:4100/api/v1/health/ready) và [Swagger](http://127.0.0.1:4100/docs). Xem [cách đọc hộp thư giả lập](docs/modules/AUTH-MODULE.md#chạy-thử) khi thử đăng ký hoặc đặt lại mật khẩu.

Chỉ dùng `.env.example` làm mẫu. Giữ `.env`, ZIP, file database và backup ngoài Git. Khởi tạo cụm BonBon riêng và giữ nguyên hệ thống ShowroomXe.

## Kiểm thử

- Unit và build gồm `npm test`, `npm run test:auth:unit` và `npm run build`.
- Tích hợp: trong container BonBon, chạy `docker compose --env-file .env -f infra/compose.yaml exec postgres createdb -U bonbon_dev bonbon_test` một lần. Với PostgreSQL cài sẵn, tạo `bonbon_test` trong cluster BonBon. Trong terminal PowerShell riêng, trỏ `DATABASE_URL` sang `bonbon_test` và đặt `BONBON_RUN_INTEGRATION=true`. Chạy `npm run db:migrate`, `npm run db:seed` và `npm run test:integration`.
- Browser E2E chạy bằng `npx playwright install chromium`, sau đó trỏ `DATABASE_URL` sang `bonbon_test` đã migrate và seed rồi chạy `npm run test:e2e`. Bộ test từ chối chạy trên `bonbon_dev`. Để trống cổng 4100 và 4101. Playwright khởi động API/web, cấp khóa hộp thư thử rồi kiểm tra kết nối, đăng ký, xác minh, quyền phiên và khôi phục mật khẩu.
- DDL mục tiêu: bằng `psql`, tạo database rỗng `bonbon_design_review` trong cluster BonBon rồi chạy `psql -X -h 127.0.0.1 -p 55432 -U bonbon_dev -d bonbon_design_review -f tests/database/design-review.sql`. Script kiểm tra danh tính database, nạp thiết kế trong giao dịch và rollback.

Các điều kiện để mở nghiệp vụ marketplace nằm trong [sổ phê duyệt](docs/OPEN-DECISIONS-AND-APPROVALS.md).
