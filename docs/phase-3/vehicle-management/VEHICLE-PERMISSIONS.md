# Quyền Vehicle Module

| Vai trò trong ngữ cảnh | Danh sách/chi tiết | Tạo/gửi | Sửa xe, ảnh, tài liệu và giá | Chuyển chi nhánh |
|---|---|---|---|---|
| C2C Host hợp lệ | Xe của mình | Có | Có | — |
| B2C OWNER | Doanh nghiệp | Có | Có | Khi nghĩa vụ CLEAR |
| B2C MANAGER | Chi nhánh được giao | Có | Có | Có quyền tại nguồn và đích, nghĩa vụ CLEAR |
| B2C VEHICLE_MANAGER | Chi nhánh được giao | — | Có | — |
| B2C BOOKING_STAFF / HANDOVER_STAFF | Chi nhánh được giao | — | — | — |
| STAFF độc lập | Hàng đợi, hồ sơ và tài liệu xét duyệt | Xét duyệt | — | — |
| Khách | Listing công khai đủ điều kiện | — | — | — |

API kiểm tra quyền lúc ghi và truy cập tệp. Quyền xem cơ bản không cấp quyền tải tài liệu. Điều kiện xác minh và chi nhánh hoạt động áp dụng khi tạo, sửa, gửi và công khai.
