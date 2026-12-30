# Khấu trừ tiền đặt cọc (Deposit Deduction)

Tuân thủ B1.31–B1.38:
- Nhà cung cấp (C2C Host / B2C đúng phạm vi chi nhánh) chỉ được **đề xuất** khấu trừ (`DRAFT` → đính kèm bằng chứng riêng tư → `SUBMITTED`). Không được tự trừ tiền cọc.
- Số tiền đề xuất không được vượt `deposit_held_amount` (bảo vệ bằng cả service lẫn `CHECK` constraint DB).
- Bằng chứng (`deposit_deduction_evidence`) lưu private `bytea` trong PostgreSQL, kiểm tra nội dung thật (JPEG, PNG, WebP, PDF, tối đa 4 MB; xem [quy tắc tệp](../../security/FILE-UPLOAD-SECURITY.md)), bất biến (trigger chặn sửa/xóa).
- BonBon (`STAFF`/`ADMIN`, **không** gồm `INTERNAL_CONTROL`) độc lập duyệt `APPROVED`, `PARTIALLY_APPROVED`, hoặc `REJECTED`.
- Khi duyệt khấu trừ, hệ thống gửi thông báo xác nhận cho khách; chỉ khi có `notified_at` và `notification_delivery_id` mới mở thời hạn 24 giờ (`dispute_deadline_at`).
