# Platform Fee Workflow

1. Admin/Finance tạo bản nháp `platform_fee_policy_version` (`DRAFT`, `OWNER_APPROVAL_REQUIRED`).
2. Chỉ sau khi được Admin phê duyệt và kích hoạt (`ACTIVE`, `APPROVED`), policy mới có hiệu lực.
3. Khi chuyến thuê đạt trạng thái `COMPLETED` (interface tiếp nhận sự kiện hoàn thành từ Prompt 12), `recognizeForCompletion()` tính phí bằng `BigInt` basis points trên `RENTAL_FEE` (tuyệt đối loại trừ `DEPOSIT`).
4. Lưu `platform_fee_snapshot` bất biến và ghi bút toán sổ cái kép (`DEBIT RENTAL_SETTLEMENT` / `CREDIT PLATFORM_FEE_REVENUE` + `CREDIT PROVIDER_PAYABLE`).
5. Nếu phát sinh hoàn tiền sau khi hoàn thành, tạo `platform_fee_adjustment` riêng (`UNIQUE(snapshot_id, refund_id)`).
