# Báo cáo kiểm thử Module Hợp đồng, Bàn giao, Trả xe & Hoàn thành (Prompt 12)

Tất cả các bài kiểm thử chạy trong môi trường cô lập `BONBON_SYNTHETIC_ONLY=true` trên PostgreSQL 17.12 (`bonbon_test` cho integration, `bonbon_dev` cho Playwright E2E).

## 1. Unit tests (`npm test` & `npm run test:auth:unit`)

- `npm test`: **60/60 PASS** (gồm `tests/unit/rental-contract-ops.test.mjs` — 4/4 test: canonical SHA-256 snapshot hash, `compareHandoverAndReturn`, `validateRentalEvidence` MIME/5MB guard, `bookingTransition` cho `START_TRIP`/`MARK_RETURNED`/`COMPLETE_TRIP`).
- `npm run test:auth:unit`: **12/12 PASS**.

## 2. PostgreSQL integration tests (`bonbon_test`)

- Tổng bộ integration `apps/api/test/*.test.cjs`: **32/32 PASS** (gồm:
  - Chạy toàn bộ: 29/32 pass lần đầu, bắt đúng 3 điểm: `finance-payout.test.cjs` cũ tắt trigger trực tiếp thay vì đi qua Prompt 12; `bonbon_test` còn sót policy phí ACTIVE từ test trước; field response `POST /businesses` là `id`).
  - Sau khi nâng cấp `finance-payout.test.cjs` dùng các bản ghi hợp đồng/bàn giao/trả xe/hoàn thành thật (với `SET CONSTRAINTS ALL IMMEDIATE`) và sửa fixture `rental-ops.test.cjs`:
    - `test/finance-payout.test.cjs`: **1/1 PASS**.
    - `test/rental-ops.test.cjs`: **3/3 PASS**:
      1. Vòng đời đầy đủ: IDOR `completion-check` (`404`), chặn bàn giao trước `ACTIVE` (`409`), chặn `INTERNAL_CONTROL` (`403`), snapshot bất biến (DB trigger), chặn provider chấp thuận thay khách (`404`), sửa đổi v1→v2 (`SUPERSEDED`), khách chấp thuận (`ACTIVE`), chặn MIME thực thi (`400`), chặn xóa bằng chứng (DB trigger), xác nhận bàn giao 2 bên (`IN_PROGRESS`), chặn bàn giao trùng (`409`), chặn hoàn thành trước khi trả xe (`409`), đối chiếu trả xe & xác nhận 2 bên (`RETURN_PENDING_INSPECTION`), hoàn thành khi chưa có policy phí (`BLOCKED_POLICY`, không rollback `COMPLETED`), idempotency `completionCode`, kích hoạt policy test-only 10% + sync qua `FINANCE` (loại trừ cọc 5M, tính đúng phí 200k trên tiền thuê 2M, retry không trùng snapshot).
      2. Chặn phát hành hợp đồng cho booking chưa thanh toán (`409`); phát hiện hư hỏng mới & thiếu phụ kiện khi trả; `deposit_deduction` đang mở chặn `completeRental` (`409`).
      3. Cô lập chi nhánh B2C: `HANDOVER_STAFF` chi nhánh B bị chặn (`403`/`404`) khi bàn giao xe chi nhánh A; nhân viên chi nhánh A thao tác thành công (`200`).

## 3. Playwright E2E tests (Chromium)

- `tests/e2e/rental-ops.spec.ts`: **1/1 PASS** (15.0s) — 3 browser context tách biệt (`host`, `customer`, `outsider`): phát hành hợp đồng → outsider bị từ chối → khách chấp thuận (`ACTIVE`) → provider lập & xác nhận bàn giao → khách xác nhận nhận xe (`IN_PROGRESS`) → provider lập & xác nhận trả xe → khách xác nhận trả xe (`RETURN_PENDING_INSPECTION`) → provider xác nhận hoàn thành (`COMPLETED`, hiển thị `CMP-...`) + kiểm tra trực tiếp DB (`booking.status === 'COMPLETED'`, tồn tại `rental_completion_event`).
- `tests/e2e/finance-payout.spec.ts`: **1/1 PASS** (14.2s) — xác nhận tương thích đầy đủ với trigger DB mới của Prompt 12.
- `tests/e2e/payment.spec.ts`: **2/2 PASS** (9.0s, 3.6s) — không hồi quy thanh toán checkout / IPN / thanh toán một phần.

## 4. Build

- `npm run build` (`@bonbon/shared`, `@bonbon/api`, `@bonbon/web`): **PASS** (38 routes Next.js 16.5.3 Turbopack, zero TypeScript errors).
