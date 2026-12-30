# Bàn giao Prompt 11 — Platform Fee, Provider Payout & Finance

Đã kiểm tra baseline Prompt 02–10, bảo toàn nguyên vẹn thay đổi chưa commit của Prompt 06–10 và triển khai Platform Fee Module, Provider Bank Account & Payout Module, Double-Entry Finance Ledger, Reconciliation, RBAC nghiêm ngặt theo B1.30 và giao diện đầy đủ.

## 1. Module & File chính
- **Migration**: `apps/api/prisma/migrations/202612210011_platform_fee_payout_finance/migration.sql` (đã áp dụng trên `bonbon_dev` và `bonbon_test`). Bổ sung 12 bảng: `platform_fee_policy_version`, `platform_fee_snapshot`, `platform_fee_adjustment`, `provider_bank_account`, `provider_payout`, `provider_payout_attempt`, `provider_payout_event`, `finance_ledger_account` (seed 9 tài khoản), `finance_ledger_transaction`, `finance_ledger_entry`, `finance_reconciliation`, `finance_reconciliation_item`.
- **Backend** (Swagger v0.10.0):
  - `apps/api/src/finance/` (sổ cái kép cân bằng bất biến + đối soát lô sao kê).
  - `apps/api/src/platform-fees/` (policy versioning đồng nhất C2C/B2C, snapshot bất biến, ghi nhận khi `COMPLETED`, điều chỉnh giảm phí khi hoàn tiền).
  - `apps/api/src/provider-payouts/` (mã hóa tài khoản ngân hàng AES-256-GCM, eligibility gate, `MockPayoutGateway`, retry/timeout `UNKNOWN`, RBAC B1.30 độc lập cho `FINANCE`).
- **Frontend**: BFF `/api/finance/[...path]`, `apps/web/components/finance-portal.tsx`, và 12 màn hình cho Provider, Finance, Admin/Management và Internal Control.

## 2. Kết quả kiểm chứng
- Unit test (`npm test`): **56/56 pass**.
- Auth unit test (`npm run test:auth:unit`): **12/12 pass**.
- Integration test PostgreSQL `bonbon_test`: **29/29 pass**.
- Playwright E2E: `finance-payout.spec.ts` **1/1 pass** (`15.6s`).
- Build (`shared`, `api`, `web`): **pass**.

## 3. Phần chờ Prompt 12 & Phê duyệt
- **Sự kiện hoàn thành chuyến thuê (`COMPLETED`)**: thuộc **Prompt 12** (hợp đồng, bàn giao, nhận xe, xác nhận hoàn thành). Prompt 11 đã cung cấp interface tiếp nhận (`recognizeForCompletion`, `preparePayout`) và chặn cứng giải ngân khi chưa `COMPLETED`.
- **Tỷ lệ Platform Fee production**: giữ `OWNER_APPROVAL_REQUIRED` (không tự đặt 5%/10%).
- **Chuyển khoản ngân hàng thật / VNPay Sandbox**: chưa cấu hình hoặc bật production; hiện dùng `MockPayoutGateway` cục bộ.
- **Mô hình kế toán pháp định, thuế, chính sách giữ tiền và cấu hình retry production**: giữ `OWNER_APPROVAL_REQUIRED` / `LEGAL_REVIEW_REQUIRED`.

## 4. Tài liệu liên quan
- [Platform Fee](../modules/platform-fees/README.md)
- [Provider Payout](../modules/provider-payouts/README.md)
- [Finance Ledger & Reconciliation](../modules/finance/README.md)
- [Báo cáo kiểm thử](../modules/finance/TEST-REPORT.md)
