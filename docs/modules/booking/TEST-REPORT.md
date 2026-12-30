# Kiểm thử Booking

Baseline 83 test Prompt 02–07 đã chạy lại trước khi tích hợp Booking. Kiểm thử dùng dữ liệu giả lập trong BonBon và PostgreSQL thật. Test KYC tạo bản ghi đã duyệt bằng fixture có reviewer STAFF; luồng ứng dụng không cấp KYC giả lập cho người dùng thường.

- Unit kiểm tra chuyển trạng thái và bảo vệ trạng thái kết thúc.
- Integration kiểm tra KYC thiếu một/hai giấy tờ, cấm thuê, giá/chính sách snapshot, thiếu policy rollback, IDOR, quyền C2C/B2C theo chi nhánh, từ chối, lịch giao nhau và ngày sát biên.
- So sánh trực tiếp approved_at với `pg_xact_commit_timestamp(marker.xmin)` và deadline đúng +30 phút. Trường hợp lịch sử đã quá hạn sử dụng timestamp quá hạn trong fixture DB để kiểm thử worker và lazy expiry. Không đổi đồng hồ máy.
- Thử ghi reservation trùng trực tiếp để đánh giá SQLSTATE exclusion. Chạy hai worker cạnh tranh và xác nhận duy nhất một sự kiện hết hạn.
- Playwright kiểm tra khách gửi yêu cầu, Provider duyệt, khách đọc trạng thái/countdown. Không có giả lập trả tiền thành công.
