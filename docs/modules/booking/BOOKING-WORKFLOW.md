# Quy trình gửi và duyệt

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as Booking API
  participant D as PostgreSQL
  participant P as Nhà cung cấp
  C->>A: Báo giá và gửi phiên bản được xác nhận
  A->>D: Khóa xe, kiểm tra KYC, lịch, lưu REQUESTED và snapshot
  D-->>A: Commit yêu cầu và sự kiện thông báo
  P->>A: Duyệt yêu cầu
  A->>D: Khóa xe và booking, kiểm tra lại, thêm marker và giữ lịch
  D-->>A: Commit duyệt
  A->>D: Đọc timestamp commit từ xmin của marker
  D-->>A: Ghi hạn thanh toán = commit + 30 phút
  C->>A: Đọc trạng thái và múi giờ server
```

Customer cần tài khoản đang hoạt động, liên hệ đã xác minh, không có dấu hạn chế thuê, phiên CCCD/GPLX mới nhất còn hiệu lực. Quyết định xét giấy tờ phải có người duyệt với quyền STAFF tại thời điểm duyệt. Booking dùng lại hồ sơ xác minh hiện có; giao diện nộp giấy tờ và cổng xác minh sản xuất không thuộc lượt này.

C2C Host chỉ xử lý xe của mình. B2C OWNER, MANAGER và BOOKING_STAFF cần phạm vi hiện hành đúng chi nhánh theo ma trận quyền. Khách không duyệt yêu cầu của mình. Xác thực và quyền kiểm tra ở Backend. Xe cần công khai, có giá và chính sách hiệu lực; bước duyệt kiểm tra lại xe, Customer, quyền và lịch.

ASSUMPTION kỹ thuật cho lượt này: điểm nhận là vị trí công khai của xe; yêu cầu đang chờ không có SLA duyệt mới; yêu cầu có ngày nhận trước ngày hiện tại tại Việt Nam không được duyệt. Yêu cầu chờ còn lưu để khách hủy hoặc Provider từ chối. Countdown dùng thời gian server và gọi lại API khi tới mốc 0.
