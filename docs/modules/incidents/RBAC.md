# Quyền

Người ngoài phạm vi nhận 404. Phạm vi luôn lấy từ booking hoặc xe trên server.

| Vai trò | Xem | Báo, thêm bằng chứng | Xử lý, mở khóa | Bảo hiểm | Chi phí / khấu trừ |
|---|---|---|---|---|---|
| Khách | Sự cố của chuyến mình | Có | Không | Mã và trạng thái | Không |
| Host C2C, OWNER, MANAGER | Theo provider/branch | Có | Khóa xe, phân công nội bộ | Quản lý tài liệu | Ghi chi phí, đề xuất nháp |
| VEHICLE_MANAGER | Theo branch | Có | Khóa và cập nhật tình trạng xe | Xem | Xem |
| HANDOVER_STAFF | Chỉ báo cáo của mình | Có | Không | Không | Không |
| BOOKING_STAFF | Không | Không | Không | Không | Không |
| STAFF / ADMIN | Tất cả | Có | Có, nếu độc lập với xe | Xác minh, hồ sơ yêu cầu | Ghi chi phí |
| FINANCE | Hồ sơ có chi phí, bảo hiểm hoặc khấu trừ | Không | Không | Xem | Ghi chi phí và khoản thu |
| Kiểm soát nội bộ | Tất cả, đã ẩn dữ liệu nhạy cảm | Không | Không | Xem đã ẩn | Xem |

Provider bị tạm ngưng vẫn báo được sự cố trên xe của mình.
