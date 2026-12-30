# Finance Ledger (Bút toán kép cân bằng)

Hệ thống gồm 9 tài khoản chuẩn: `CUSTOMER_PAYMENT_CLEARING`, `RENTAL_SETTLEMENT`, `DEPOSIT_LIABILITY` (tách riêng, không phải doanh thu), `PLATFORM_FEE_REVENUE`, `FEE_ADJUSTMENT_CONTRA`, `PROVIDER_PAYABLE`, `REFUND_PAYABLE`, `PAYOUT_IN_TRANSIT`, `BANK_TRANSFER_FEE_EXPENSE` (BonBon chịu theo B1.28).

Mọi `finance_ledger_transaction` bảo đảm:
- Idempotency qua `UNIQUE(idempotency_key)`.
- Deferred constraint trigger `finance_ledger_balanced` bắt buộc `SUM(DEBIT) = SUM(CREDIT)` và `>= 2` entries.
- Bất biến qua trigger `ledger_txn_immutable` và `ledger_entry_immutable`.

*Lưu ý*: Đây là sổ cái theo dõi vận hành nội bộ; mô hình kế toán pháp định và nghĩa vụ thuế giữ `LEGAL_REVIEW_REQUIRED` / `OWNER_APPROVAL_REQUIRED`.
