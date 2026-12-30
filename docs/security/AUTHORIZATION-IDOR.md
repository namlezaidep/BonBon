# Phân quyền và IDOR

Quyền kiểm tra ở API theo ba lớp: đăng nhập, vai trò, rồi quan hệ với hồ sơ (khách của booking, provider, chi nhánh, vị trí).

## Đã kiểm thử

- **Toàn bộ route:** test đọc danh sách route từ ứng dụng. Mọi route ngoài danh sách công khai trả 401 khi chưa đăng nhập. Khách không vào được route `staff/`, `finance/`, `admin/`, `internal-control/`.
- **Đổi ID:** khách khác, host khác và người ngoài thử ID của booking, xe, provider, thanh toán, refund, khấu trừ, khiếu nại, sự cố, hợp đồng, bàn giao, tài khoản ngân hàng. Kết quả là 403 hoặc 404, và danh sách của họ không chứa các ID đó.
- **B2C:** nhân viên chi nhánh B không thấy hồ sơ chi nhánh A. HANDOVER_STAFF không tạo khấu trừ. Nhân viên bị thu hồi mất quyền ngay với token cũ.
- **FINANCE:** không thêm được bằng chứng khấu trừ, bàn giao.
- **Internal Control:** chỉ đọc; không ghi được đối soát, ghi nhận phí, bằng chứng, kể cả khi có thêm vai trò FINANCE.
- **Sự cố, bảo hiểm:** `incident.test.cjs`. **Payout:** `finance-payout.test.cjs`. **Business, branch:** `provider.test.cjs`.
- **BFF:** mỗi proxy chỉ chuyển tiếp danh sách đường dẫn cố định; `security.spec.ts` kiểm tra upload qua proxy.

## Ma trận vai trò (Prompt 14.1)

`apps/api/test/rbac-matrix.test.cjs`: 1.978 phép kiểm tra. Kỳ vọng lấy từ bảng quyền đã duyệt, không lấy từ hành vi của code.

- **Vai trò:** khách của chuyến, khách khác, host của xe, host khác, OWNER, MANAGER, VEHICLE_MANAGER, BOOKING_STAFF, HANDOVER_STAFF ở chi nhánh của xe; MANAGER, BOOKING_STAFF, HANDOVER_STAFF ở chi nhánh khác; STAFF, ADMIN, FINANCE, INTERNAL_CONTROL.
- **Module:** booking, thanh toán, refund, khấu trừ, khiếu nại, payout, tài khoản ngân hàng, phí, sổ cái, hợp đồng, bàn giao, trả xe, sự cố, bằng chứng, bảo hiểm.
- **Loại:** đọc và ghi, theo chủ sở hữu, doanh nghiệp, chi nhánh.

| Hành động chính | Được phép |
|---|---|
| Sửa hợp đồng | OWNER, MANAGER, BOOKING_STAFF, host, STAFF, ADMIN |
| Ghi bàn giao, trả xe, bằng chứng | OWNER, MANAGER, HANDOVER_STAFF, host |
| Đề xuất khấu trừ | OWNER, MANAGER, BOOKING_STAFF, host |
| Duyệt khấu trừ, giải quyết khiếu nại | STAFF, ADMIN |
| Tạo refund / duyệt, chạy refund | STAFF, ADMIN, FINANCE / ADMIN, FINANCE |
| Xác minh ngân hàng, payout, nhập sao kê | FINANCE |
| Xử lý sự cố, hồ sơ bảo hiểm | STAFF, ADMIN |
| Tải ảnh sự cố | Khách, OWNER, MANAGER, VEHICLE_MANAGER, host, STAFF, ADMIN |
| Ghi chú kiểm soát | ADMIN, INTERNAL_CONTROL |

**Internal Control:** ma trận gửi yêu cầu ghi hợp lệ và đều bị từ chối; các route ghi còn lại được gọi với nội dung rỗng và không route nào thành công. Test cũng đọc mọi màn hình trong ma trận họ được phép. Không có liên hệ, ID khách, tên host, VIN, tên và số tài khoản, số hợp đồng bảo hiểm.

Phép kiểm tra "được phép" nghĩa là vượt qua bước phân quyền, có thể nhận 409 do trạng thái.

## Giới hạn

HANDOVER_STAFF không mở được chi tiết chuyến (SEC29). Ma trận chưa gồm quản lý nhân viên, chi nhánh, đăng xe, giá và chính sách; các phần này có test trong `provider.test.cjs`. Internal Control vẫn đọc nguyên văn lý do khiếu nại và ghi chú do người dùng nhập, nội dung đó có thể chứa thông tin cá nhân. Hệ thống chưa có chức năng export tệp.
