# Bàn giao Prompt 07

Đã kiểm tra Foundation, Auth, Provider, Vehicle và Search trong mã thực tế. Prompt 06 đang dùng danh mục công khai và tra cứu lịch trả UNKNOWN do chưa có nguồn Booking. Cả 79 test baseline đã chạy đạt. Đối chiếu B1.11–B1.12 về phạm vi quyền, B1.19–B1.20 về giá, B1.32–B1.33 về tiền cọc và quy ước ngày BR09/DD03.

Phương án thực hiện dùng lại giá bất biến và quyền phạm vi hiện có, bổ sung cổng sửa giá riêng, mô hình phiên bản chính sách, báo giá giao dịch nhất quán, màn hình quản lý/xét duyệt và hiển thị khách. Migration `202612210006_pricing_rental_policies` mở rộng bảng giá bằng cột lý do, bổ sung hai bảng chính sách, index và trigger bảo toàn lịch sử. Migration không dựng bảng Booking và không chỉnh giá lịch sử.

Màn hình Provider và STAFF/ADMIN có luồng soạn, gửi, xét duyệt và ngừng. Trang chi tiết xe hiển thị giá, chính sách hiệu lực và báo giá tiền thuê theo khoảng ngày. Báo giá không giữ lịch. Chỉ nội dung hướng dẫn đã có trong danh sách kiểm soát và được người có quyền độc lập duyệt mới có thể kích hoạt.

Bước tiếp theo cho Prompt 08 nếu đó là phạm vi Booking được xác nhận: tích hợp `PricingSnapshotService.capture` trong giao dịch Booking, lưu ID và nội dung chính sách cùng phiên bản giá, nối adapter lịch và áp dụng ràng buộc chống đặt trùng. Tiền cọc, phụ thu và các điều khoản pháp lý dùng các phê duyệt riêng trước khi đưa vào tính tiền.

- [API Pricing và Rental Policies](../modules/pricing/API.md)
- [Báo cáo kiểm thử](../modules/pricing/TEST-REPORT.md)
- [Quy tắc và quyết định còn mở](../modules/rental-policies/BUSINESS-RULES.md)
