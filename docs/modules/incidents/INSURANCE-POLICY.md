# Tài liệu bảo hiểm của xe

`PENDING → VERIFIED | REQUIRES_REVIEW | REJECTED`; `VERIFIED → EXPIRED` khi qua ngày hết hạn theo giờ Việt Nam (tính ngay khi đọc, worker lưu lại).

- Tạo và sửa: Host, OWNER, MANAGER (`insurance:manage`). Sửa hoặc thêm tài liệu vào bản đã xác minh sẽ đưa về `REQUIRES_REVIEW`.
- Xác minh: STAFF độc lập, cần ít nhất một tài liệu và chưa hết hạn.
- Khách không xem được tài liệu bảo hiểm.

`VERIFIED` chỉ nghĩa là tài liệu đã được đối chiếu. `LEGAL_REVIEW_REQUIRED`: loại bảo hiểm bắt buộc, phạm vi, mức bồi thường và mức khấu trừ.
