# Snapshot khi gửi yêu cầu

Booking gọi `PricingSnapshotService.capture` trong transaction tạo yêu cầu, khi đang khóa Vehicle. Giá, phiên bản, thời điểm hiệu lực, số ngày và tổng thuê do Backend lấy và tính bằng VND nguyên. Bản snapshot lưu quan hệ với VehiclePrice cùng các giá trị đã chốt. Policy snapshot ghi ID, version, nội dung, nhóm, nguồn và khoảng hiệu lực. Khách xác nhận đúng danh sách version; nếu giá/chính sách thay đổi trước khi tạo, Backend yêu cầu báo giá lại.

Ưu tiên chính sách BonBon theo nghiệp vụ Prompt 07. Booking cần tối thiểu một chính sách đã công khai và có hiệu lực. Giao dịch thiếu giá hoặc chính sách bị rollback. Deferred trigger kiểm tra snapshot bắt buộc khi commit. Trigger chặn sửa/xóa snapshot sau khi ghi.

Khi Provider duyệt, Backend kiểm tra xe còn giá và chính sách hiện hành để tiếp tục nhận yêu cầu, nhưng giữ nguyên giá và chính sách của yêu cầu đã gửi. Thay đổi thương mại cần tạo yêu cầu mới từ báo giá được xác nhận.

Deposit amount và deposit policy version hiện NULL, thể hiện OWNER_APPROVAL_REQUIRED. Prompt 09 cần đưa policy tiền cọc đã phê duyệt vào quyết định phiên bản và dùng luồng checkout thu đủ. Prompt 08 không tạo mức tiền, payment record, webhook hay xác nhận thuê.
