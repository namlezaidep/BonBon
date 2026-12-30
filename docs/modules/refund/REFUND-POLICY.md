# Chính sách hoàn tiền (Policy Versioning)

Bảng `refund_policy_version` hỗ trợ vòng đời `DRAFT` → `PENDING_APPROVAL` → `APPROVED` → `ACTIVE` → `RETIRED`.

Constraint DB bắt buộc: chỉ policy có `approval_status = 'APPROVED'`, `approved_by IS NOT NULL` và `approved_at IS NOT NULL` mới được chuyển `ACTIVE`.

## Các nội dung giữ `OWNER_APPROVAL_REQUIRED` / `LEGAL_REVIEW_REQUIRED`
- Tỷ lệ hoàn tiền và phí hủy theo mốc thời gian.
- Khách không đến nhận xe / nhà cung cấp hủy / xe không đúng mô tả.
- Mức bồi thường hư hỏng và tiêu chuẩn định giá thiệt hại.
- Quy định pháp lý giữ/hoàn tiền và bảo hiểm.

Không tự đặt tỷ lệ % hoặc phí hủy trong code hay cấu hình mặc định.
