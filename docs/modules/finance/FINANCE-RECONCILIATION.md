# Finance Reconciliation

Hỗ trợ nhập lô sao kê đã kiểm tra (`POST /api/v1/finance/reconciliation/import`) cho `PAYMENT`, `REFUND`, `PLATFORM_FEE`, `PAYOUT`, `BANK_TRANSFER`. Tự động tính `diff_amount = bonbon_amount - external_amount` và gắn trạng thái `MATCHED`, `MISMATCH`, hoặc `MISSING_INTERNAL`. Không tự sửa ledger để làm khớp số liệu.
