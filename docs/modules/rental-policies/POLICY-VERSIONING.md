# Phiên bản chính sách

`rental_policy` giữ ID, nhóm, xe và Provider nếu là chính sách riêng, người tạo và thời điểm. Phạm vi BonBon dùng chung toàn nền tảng trong Prompt 07. `rental_policy_version` giữ nội dung, tác giả, người cập nhật, trạng thái, thời điểm hiệu lực/hết hiệu lực và số phiên bản. Partial unique index bảo đảm tối đa một bản ACTIVE của mỗi policy. Audit bất biến lưu các lần gửi, duyệt, từ chối, thay phiên bản và ngừng.

1. Tạo DRAFT. Sửa bản nháp tạo phiên bản mới và ngừng bản nháp cũ.
2. Gửi PENDING_APPROVAL. Phiên bản đang chờ được giữ nguyên để xét.
3. Reviewer đủ quyền độc lập có thể ACTIVE hoặc REJECTED. Duyệt bản mới chuyển bản ACTIVE trước sang INACTIVE trong cùng transaction. Ngày hết hiệu lực phải sau ngày kích hoạt.
4. Ngừng chính sách giữ lại mọi phiên bản và rút bản chờ. Trigger chặn thay nội dung hoặc xóa các phiên bản.

PUBLIC và snapshot chỉ đọc bản ACTIVE thuộc thời điểm hiệu lực. Chính sách BonBon ưu tiên khi trùng nhóm. Approval cùng nhóm dùng advisory lock để hai giao dịch không vượt kiểm tra ưu tiên. Một snapshot lưu ID và nội dung bản đã áp dụng, tách khỏi việc ngừng hoặc thay chính sách sau này. Booking chưa có ở runtime.
