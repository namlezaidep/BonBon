# Kiểm thử Prompt 07

Baseline Prompt 02–06 đã chạy lại với 79/79 test trước khi tích hợp Pricing. Dữ liệu kiểm thử thuộc PostgreSQL BonBon local.

| Kiểm tra | Kết quả |
|---|---|
| Unit | 41/41 |
| Auth unit | 12/12 |
| Integration | 22/22 |
| Playwright | 8/8 |
| TypeScript và production build | Đạt |
| Prisma validate/generate | Đạt |
| Migration | Áp dụng trên bonbon_dev và bonbon_test |
| npm audit và Gitleaks | 0 lỗ hổng dependency, không phát hiện secret trong phần thay đổi |
| Lint | Dự án chưa cấu hình script lint |

- Unit kiểm tra tiền VND chính xác, biên số ngày, miền NUMERIC(20,0), quyền OWNER/MANAGER và danh sách điều khoản có thể kích hoạt.
- Integration kiểm tra cập nhật đồng thời, IDOR, phạm vi B2C, lịch sử giá, báo giá trước/sau, chính sách nháp/chờ duyệt, duyệt độc lập, ưu tiên BonBon, chặn thay/xóa phiên bản và xác nhận báo giá xe ẩn trả lỗi.
- E2E dùng Provider tạo và gửi chính sách, STAFF duyệt, Provider cập nhật giá và khách đọc chính sách/báo giá theo ngày.

Fixture chính sách BonBon được sửa để tái sử dụng ID toàn nền tảng khi chạy lại integration, tạo phiên bản mới thay vì kỳ vọng được tạo trùng nhóm. Lệnh cuối đạt 83/83 test.

Đã kiểm SHA-256 319/319 tệp ShowroomXe. Gói PostgreSQL vẫn phát cảnh báo deprecation đối với truy vấn song song trên một client, assertion và build đều đạt.
