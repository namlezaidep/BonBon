# Báo cáo kiểm thử Prompt 11

Mọi kiểm thử chạy trên PostgreSQL 17 thật (`bonbon_test` cho integration test, `bonbon_dev` cho Playwright E2E) với dữ liệu giả lập cục bộ.

## 1. Unit Test (`npm test`)
**56/56 pass** (bổ sung 3 bộ test trong `tests/unit/finance-payout-fee.test.mjs`):
- Tính Platform Fee bằng basis points nguyên (`BigInt`), loại trừ `DEPOSIT`, chỉ ghi nhận khi `COMPLETED`, bắt buộc C2C & B2C cùng tỷ lệ và policy đã `APPROVED`.
- Tính `Provider Net Amount`, kiểm tra `WAITING_FOR_COMPLETION` khi chưa xong chuyến, chỉ retry khi `FAILED` (chặn `UNKNOWN`), mã hóa AES-256-GCM và che mờ số tài khoản ngân hàng.
- Kiểm tra cân bằng bút toán kép (`SUM(DEBIT) === SUM(CREDIT)`).

## 2. Auth Unit Test (`npm run test:auth:unit`)
**12/12 pass**.

## 3. Integration Test PostgreSQL (`bonbon_test`, `test/*.test.cjs`)
**29/29 pass** (28 test Prompt 02–10 + `apps/api/test/finance-payout.test.cjs`):
- Tạo draft policy (`OWNER_APPROVAL_REQUIRED`), chặn ghi nhận phí khi booking chưa `COMPLETED`, payout preview trả `WAITING_FOR_COMPLETION` và chặn thực thi.
- Ghi nhận phí sau hoàn thành (dữ liệu test cô lập): loại trừ tiền cọc `5.000.000 VND`, chỉ tính trên `2.000.000 VND` tiền thuê (`800 bps` test-only = `160.000 VND`), trigger DB bảo vệ snapshot bất biến.
- Hoàn tiền một phần sau hoàn thành tạo `platform_fee_adjustment` riêng (`40.000 VND`).
- Tài khoản ngân hàng mã hóa AES-256-GCM tại rest, trả dạng che mờ, sửa thông tin reset về `PENDING`.
- **B1.30 RBAC**: `ADMIN` và `INTERNAL_CONTROL` bị `403` khi xác minh ngân hàng hoặc thực hiện payout; chỉ `FINANCE` thực hiện độc lập không cần `ADMIN` đồng phê duyệt.
- Chặn payout trùng (`409`), luồng `FAIL` → `RETRY` → `UNKNOWN` (chặn retry `409`!) → `reconcile` `SUCCEEDED`, hạch toán `BANK_TRANSFER_FEE_EXPENSE` do BonBon chịu.
- Ledger bất biến (trigger chặn xóa) và import lô sao kê đối soát phát hiện `MATCHED` + `MISSING_INTERNAL`.

## 4. Playwright E2E
- `tests/e2e/finance-payout.spec.ts`: **1/1 pass** (`15.6s`) — Provider thêm tài khoản ngân hàng (chờ xác minh) → Finance xác minh → Finance thực hiện Mock Payout → Provider thấy `Đã giải ngân` → Internal Control xem sổ cái chỉ đọc tại `/internal-control/financial-audit`.

## 5. Build
- `npm run build` (`@bonbon/shared`, `@bonbon/api`, `@bonbon/web`): **pass** (toàn bộ 12 route mới + BFF `/api/finance/[...path]`).
