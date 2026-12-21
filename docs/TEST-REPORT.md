# Kết quả kiểm thử BonBon

Ngày 21/12/2026. Các lệnh chạy trong BonBon bằng Node 24.16.0 và npm 11.13.0, với PostgreSQL 17.12 loopback trên cụm thử riêng.

| Lệnh | Kết quả | Pass | Fail | Skip |
|---|---|---:|---:|---:|
| `npm ci --no-fund --prefer-offline` | Exit 0, cài sạch từ lockfile | — | — | — |
| `npm run db:validate` và `npm run db:generate` | Schema hợp lệ, client 7.10.1 sinh thành công | — | — | — |
| `npm run db:migrate` và `npm run db:seed` | Migration đã áp dụng trên `bonbon_dev` và áp dụng từ đầu trên `bonbon_test` mới với Prisma 7. Seed chạy được và chạy lại có đúng một contact fixture. | — | — | — |
| `npm test` | Unit và kiểm tra liên kết hồ sơ thiết kế, bao gồm frontend readiness giả lập và B1.65 | 21 | 0 | 0 |
| `npm run test:integration` | Nest/Supertest với `bonbon_test`. Live, readiness, authz, DTO, login/rotation/replay, logout, Swagger UI và JSON | 7 | 0 | 0 |
| `npm run build` | Build shared, API và Next.js thành công | — | — | — |
| `node node_modules/playwright/cli.js install chromium` | Browser Playwright 1.66.1 đã cài bằng CLI cục bộ | — | — | — |
| `npm run test:e2e` | Chromium, web và API chạy qua hai localhost service. Trang hiển thị “Đã kết nối” với DB thật. | 1 | 0 | 0 |
| `psql -X -h 127.0.0.1 -p 55432 -U bonbon_dev -d bonbon_design_review -f tests/database/design-review.sql` | 41 bảng, provider FK, hai khoảng liền kề, overlap, reuse sau release, amendment FK. DDL được rollback. | 6 | 0 | 0 |
| `node --env-file=.env --input-type=module` | Thử nghiệm riêng với hai kết nối PostgreSQL, nạp target DDL vào schema thử. Giao dịch thứ hai chờ rồi nhận `23P01`, chỉ một hold còn lại. Marker trả timestamp commit thực. | 2 | 0 | 0 |
| `npm audit` | Exit 0, registry báo 0 lỗ hổng cho lockfile cuối | — | — | — |
| `docker-compose --env-file .env.example -f infra/compose.yaml config --quiet` | Exit 0 với Compose CLI 2.40.3 | — | — | — |
| `docker-compose --env-file .env.example -f infra/compose.yaml ps` | Docker Engine không có named pipe. Runtime container `NOT_COMPLETED`. | — | — | — |

Tổng suite ứng dụng **29 pass, 0 fail, 0 skip**. Có thêm **8 kiểm tra PostgreSQL** cho thiết kế. Prisma 6 đã validate bản nháp Prisma 41 model trước khi nâng CLI Foundation. Phần SQL thử nằm trong `bonbon_design_review` riêng với dữ liệu tổng hợp. Bài thử đồng thời để lại một schema bằng chứng ở database review.

## Lỗi đã xử lý

- Npm audit trên Prisma 6 báo 4 mục high trong chuỗi CLI. Nâng Prisma 7, pin Effect 3.22.1 dưới `@prisma/config`, tạo lockfile sạch rồi cài lại. Audit cuối báo 0. [DeepmergeTS advisory](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) · [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- Lần đầu dùng adapter PostgreSQL mới, integration chạy 6 pass/1 fail. Tài khoản seed xác thực được nhưng truy vấn role so sánh sai theo timezone phiên. Xác nhận bằng truy vấn DB trực tiếp và log tham số Prisma. Đặt UTC trong cấu hình phiên của API và seed cho lần chạy cuối.
- Node cảnh báo suy luận loại module khi unit test đọc TypeScript trực tiếp. Playwright cảnh báo ưu tiên `FORCE_COLOR`. Cả hai cảnh báo xuất hiện trong lần chạy thành công.

## Cổng còn mở

Docker container/volume cần một máy có Docker Engine. Các luồng booking, expiry, rollback giao dịch đồng thời, phục hồi commit marker, KYC, RBAC theo doanh nghiệp/chi nhánh, tài chính và merchant vẫn nằm ngoài các kiểm tra Foundation. Trạng thái từng quyết định nằm trong [sổ phê duyệt](OPEN-DECISIONS-AND-APPROVALS.md).
