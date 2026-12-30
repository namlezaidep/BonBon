# Báo cáo triển khai Prompt 06

## Kiểm tra trước thay đổi

Kiểm tra commit Prompt 02–05, bốn migration đang có, luồng Auth/Provider/Vehicle, điều kiện công khai và toàn bộ baseline 72 test. Các thay đổi thực hiện trong repository BonBon.

## Kế hoạch và triển khai

1. Tạo một nguồn đọc danh mục công khai dùng chung trong PostgreSQL.
2. Thêm module đọc Search, DTO, API khả dụng và adapter lịch theo lô. Tái sử dụng route quản trị và API công khai Prompt 05.
3. Thêm trang tìm xe, mở rộng chi tiết, nối ảnh công khai, giữ trạng thái tìm trên URL.
4. Áp dụng migration, kiểm chứng API/Playwright, rà soát quyền và truy vấn.

Migration `202612210004_public_vehicle_catalog` bổ sung view và partial index `vehicle_public_updated_idx`. Migration `202612210005_catalog_provider_validity` kiểm tra phiên xác minh mới nhất còn hiệu lực và thời điểm bắt đầu quyền khai thác. Đã chạy cả hai trên `bonbon_dev` và `bonbon_test`. Dùng lại khóa liên kết khai thác, ảnh đại diện, giá theo phiên bản và FK Provider/Branch. Prisma data model không thêm bảng hay trường. Truy vấn đọc qua Prisma SQL có tham số. Bản ghi từ Prompt 05 giữ nguyên.

## Phụ thuộc và giới hạn

- Availability thực tế báo UNKNOWN cho đến khi Prompt 07 cung cấp nguồn lịch đã commit. Không tạo hoặc giữ chỗ và không ghi dữ liệu thanh toán.
- Chưa có phân khúc chuẩn hóa ngoài category, địa giới riêng, ID hãng hay review/rating. Không cần quyết định chủ dự án để vận hành Search với các trường hiện có.
- Chính sách tiền cọc vẫn chờ phê duyệt theo Prompt 05. Các quyết định B1 thiếu nguồn giữ trạng thái SOURCE_RECONSTRUCTION_REQUIRED.

Booking Module sẽ nối adapter lịch với Reservation/Booking, tiếp tục dùng quy ước nửa mở, kiểm tra khả dụng trong transaction, bảo vệ chống trùng bằng constraint và dùng snapshot giá từ Pricing của Prompt 07.

- [API](../modules/search/API.md)
- [Kiểm thử](../modules/search/TEST-REPORT.md)
- [Quy tắc và giả định](../modules/search/BUSINESS-RULES.md)
- [Quy ước lịch và adapter Booking](../modules/search/AVAILABILITY-LOGIC.md)
