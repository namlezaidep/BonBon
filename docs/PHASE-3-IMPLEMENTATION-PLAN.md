# Phase 3 plan after design gate
Kế hoạch ngày 19/12/2026 dưới đây được giữ làm baseline. Kết quả thực tế, Prisma và cách chạy PostgreSQL ngày 21/12 nằm trong [báo cáo thiết lập](PHASE-3-SETUP-REPORT.md).

Prompt 05 nối tiếp Auth và Provider với [Vehicle Management](phase-3/vehicle-management/IMPLEMENTATION-REPORT.md). Prompt 07 cần xác minh nghĩa vụ dưới khóa vehicle, chọn phiên bản giá để đóng snapshot booking và kiểm tra điều kiện công khai/sẵn sàng trước khi nhận booking mới.

1. Isolate BonBon git + npm workspaces, Node v24 present; manifest dependency ranges Next 16/React 19/Nest 11/Prisma 6/Tailwind 4/shadcn structure, versions not installed; lockfile required after registry restored.
2. Source-only frontend App Router layout/loading/error and typed health API client; no full marketplace UI. Shared helper data validation, permission scope and contact B1.65 tests; no real data.
3. Nest modules Config, Health (live/ready), Auth (login/refresh/logout only seeded synthetic), Users (me), Roles (read current grants), Audit; Prisma service. Swagger via Nest provider. No registration/KYC/payout/checkout/business endpoints until gates.
4. Foundation PostgreSQL 17 compose dedicated port/database/volume and five-table Prisma schema + handcrafted initial SQL; no use of target SQL draft. Explicit migration+seed scripts guard DB name and host, no legacy references, no destructive reset. Track commit timestamp enabled for future experiments. All migration/generate/seed NOT_VERIFIED until toolchain runs.
5. Offline tests use node test + TypeScript stripping; Nest integration and Playwright source tests will require npm dependencies and DB; report actual outcomes. Real network install, Compose, validate schema, migration, seed, and tests required before G gate.
6. Verify original 319 hash and all separately created/changed files, no push.
