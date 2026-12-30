# Điều chỉnh phí khi hoàn tiền (B1.25)

Khi có Refund sau hoàn thành, hệ thống giữ nguyên `platform_fee_snapshot` ban đầu (bảo vệ bằng trigger `fee_snapshot_immutable`), tạo bản ghi mới trong `platform_fee_adjustment` liên kết `refund_id` (`UNIQUE(snapshot_id, refund_id)`) và hạch toán `DEBIT FEE_ADJUSTMENT_CONTRA` / `CREDIT REFUND_PAYABLE`.
