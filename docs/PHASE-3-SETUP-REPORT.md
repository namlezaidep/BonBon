# Thiết lập Phase 3 Foundation

Ngày 21/12/2026. Workspace `C:/Users/Nam/Downloads/ShowroomXe`, dự án `C:/Users/Nam/Downloads/ShowroomXe/BonBon`. Git riêng ở `BonBon/.git`, nhánh `main` chưa có commit tại thời điểm audit và chưa có remote. Git của workspace cha không tồn tại. Các tệp BonBon hiện có được giữ làm baseline trước khi thay đổi.

## Cấu trúc và quyết định kỹ thuật

| Hạng mục | Thiết lập thực tế |
|---|---|
| Monorepo | npm workspaces, Node 24.16.0, npm 11.13.0, TypeScript 5.9.3. `apps/web`, `apps/api`, `packages/shared`, `packages/config`, `infra`, `docs`, `scripts`, `tests`. |
| Web | Next.js 16.5.3 App Router, React 19.3.1, Tailwind CSS 4.3.5, cấu hình shadcn/ui và component Button cục bộ. Trang trạng thái đọc readiness từ API. |
| API | NestJS 11.2.14 modular monolith với Config, Auth, Users, Roles, Health, Audit và Prisma. API REST `/v1`, OpenAPI và Swagger UI `/docs`. |
| Database | PostgreSQL 17.12, cổng loopback 55432, database `bonbon_dev`/ `bonbon_test`, SCRAM, `track_commit_timestamp=on`. Compose project `bonbon-local` và volume `bonbon_pg17`. |
| Prisma | CLI, client và adapter PostgreSQL 7.10.1. Adapter dùng UTC và timeout kết nối 5 giây. Migration Foundation giữ nguyên năm bảng và có số hiệu `202612190001_foundation`. |
| Tests | Node test runner cho unit và tích hợp Nest/Supertest. Playwright 1.66.1 với Chromium. PostgreSQL thật cho test tích hợp và review DDL. |

Giữ npm workspaces và chọn Prisma 7, adapter `PrismaPg`, Effect đã vá, PostgreSQL native để xác minh local là các `DELEGATED_DECISION`. Prisma 7 duy trì generator `prisma-client-js` để giữ import CommonJS trong Foundation. Tài liệu nâng cấp Prisma xác nhận adapter PostgreSQL và cấu hình datasource cho phiên bản 7. [Prisma ORM 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)

## Trước và sau

| Trước | Sau |
|---|---|
| Có scaffold, Git riêng và báo cáo Design Gate. Registry lỗi ở lần trước, chưa có lockfile. | Registry hoạt động, lockfile ghi dependency thực tế. Cài sạch được bằng npm. |
| Chưa chạy Foundation trên PostgreSQL. | Cluster Windows riêng được tạo chỉ cho BonBon, làm bằng chứng migration, seed và kết nối. Bản PostgreSQL Windows là server thật. [PostgreSQL trên Windows](https://www.postgresql.org/download/windows/) |
| Prisma 6 có 4 mục mức cao trong npm audit. | Prisma 7 bỏ advisory deepmerge-ts. Pin Effect 3.22.1 có phạm vi `@prisma/config`. |
| Thay Prisma ban đầu khiến role fixture có hiệu lực theo DB nhưng lọc sai do timezone phiên. | API và seed dùng timezone UTC. Test đọc `CUSTOMER` và xác thực được chạy lại. |
| E2E chấp nhận cả trạng thái kết nối và không kết nối. | E2E yêu cầu “Đã kết nối” qua web, API và PostgreSQL. |
| Hai ràng buộc composite FK và exclusion chỉ có bằng chứng tĩnh. | DDL 41 bảng, các FK, biên ngày, release, overlap đồng thời và marker commit đã được thử trong database thiết kế riêng. |

## Trạng thái môi trường

`NOT_COMPLETED` cho chạy Compose container. Compose CLI 2.40.3 xác thực cấu hình, nhưng kết nối Docker Engine lỗi vì máy thiếu named pipe `docker_engine` và chưa có WSL. Chạy xác nhận container và volume trên máy có Docker Engine bằng lệnh trong README. PostgreSQL 17.12 native đã cung cấp môi trường runtime local cho lần nghiệm thu. Tiến trình API và web do Playwright quản lý trong lần E2E.

| Điều kiện nghiệm thu | Trạng thái |
|---|---|
| Monorepo, lockfile, cài sạch, build | `COMPLETED` |
| Frontend, backend, health live/ready, Swagger UI và JSON | `COMPLETED` |
| PostgreSQL loopback, Prisma validate/generate, migration và seed | `COMPLETED` |
| Unit, integration/API, frontend unit và browser E2E | `COMPLETED` |
| Git riêng, ignore, README, nhật ký thay đổi | `COMPLETED` |
| Compose runtime và volume | `BLOCKED` |
| Phase 3 Foundation | `PARTIALLY_COMPLETED` do còn bước Compose runtime |
| Marketplace, thanh toán, payout và KYC thực | `NOT_STARTED` theo cổng phê duyệt |

## Bảo vệ dữ liệu

Đối chiếu SHA-256 trước/sau có 0 thay đổi trong 319 file legacy theo manifest và 13 file SQLite/WAL/SHM hoặc bản backup được tìm theo tên `app.db*`. ZIP thiết kế giữ nguyên hash. Các bước migration và seed chỉ chạy trong cluster PostgreSQL BonBon với fixture giả lập. `.env`, ZIP, dữ liệu database, backup và file bằng chứng được Git ignore. Bản kê nằm trong `docs/evidence/mp02-resume-before.json` và `docs/evidence/mp02-resume-after.json`.

Theo dõi số liệu trong [TEST-REPORT.md](TEST-REPORT.md), danh sách file trong [CHANGELOG.md](CHANGELOG.md), và approval trong [OPEN-DECISIONS-AND-APPROVALS.md](OPEN-DECISIONS-AND-APPROVALS.md).
