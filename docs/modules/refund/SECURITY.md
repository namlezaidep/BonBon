# Bảo mật & RBAC (Prompt 10)

- Mọi endpoint yêu cầu JWT hợp lệ và kiểm tra quyền theo đúng ngữ cảnh (`booking.customerId`, provider/branch scope, global role).
- `INTERNAL_CONTROL` bị chặn rõ ràng ở service layer (`403 Forbidden`) khỏi mọi thao tác duyệt/thực hiện refund, duyệt khấu trừ, giải quyết tranh chấp, retry email thủ công hoặc ghi nhận gọi điện.
- Dữ liệu ID khách hàng được che mờ (`maskSensitiveId`) trên danh sách/chi tiết nội bộ; số điện thoại trong `phone_contact_attempt` được che mờ khi hiển thị.
- Bằng chứng khấu trừ lưu private trong PostgreSQL, kiểm tra nội dung thật theo [quy tắc tệp](../../security/FILE-UPLOAD-SECURITY.md), tối đa 4 MB, trigger chặn sửa/xóa.
- Lịch sử `refund_event`, `dispute_event`, `internal_control_note`, `phone_contact_attempt` bất biến (trigger `reject_audit_modification()`).
