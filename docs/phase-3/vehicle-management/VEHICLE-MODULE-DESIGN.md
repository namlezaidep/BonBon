# Thiết kế Vehicle Module

Vehicle dùng chung tài khoản BonBon, trạng thái xác minh Provider và phân quyền theo phạm vi chi nhánh từ Prompt 04. Vé duyệt, trạng thái công khai và trạng thái vận hành là ba trục độc lập. Mọi lần ghi thay đổi kiểm tra phiên bản dưới khóa hàng PostgreSQL.

| Quyết định triển khai | Tác động |
|---|---|
| Mỗi VIN chuẩn hóa có một bản ghi xe | Listing, quyền vận hành và phân bổ chi nhánh cùng tham chiếu xe vật lý. |
| Thông số xe lưu trong JSON có DTO | Brand/model là thuộc tính để nhập liệu. Định danh đối chiếu nằm ở cột PostgreSQL. |
| Chứng từ bằng ảnh tĩnh | Nhận JPEG, PNG, WebP. Xác thực, chuẩn hóa PNG và giữ kín tệp. Cần dùng trực tiếp tài liệu PDF thì chuyển thành bản quét ảnh ngoài hệ thống. |
| Sửa thông tin hoặc phương tiện đính kèm sau duyệt | Xe trở lại bản nháp và ẩn khỏi trang công khai. Cập nhật giá chỉ tạo phiên bản giá. |
| Điều chuyển dựa trên bằng chứng đủ điều kiện | Mặc định UNKNOWN vì chưa có Booking Module. Adapter Prompt 07 phải dùng cùng khóa xe. |

Xem [quyết định B1](../../business-analysis/CONFIRMED-BUSINESS-DECISIONS-B1.md) và [các phụ thuộc](OPEN-DECISIONS.md).
