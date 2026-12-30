# Vòng đời sự cố

`REPORTED → ACKNOWLEDGED → TRIAGED → (INVESTIGATING | WAITING_FOR_* | INSURANCE_REVIEW | RESOLUTION_PENDING) → RESOLVED → CLOSED`. `RESOLVED` và `CLOSED` có thể sang `REOPENED`. `CANCELLED` chỉ đi từ `REPORTED`, `ACKNOWLEDGED`, `TRIAGED`.

Bảng chuyển trạng thái nằm ở `incident-state.ts` và trigger `incident_guard_update()`; unit test so khớp hai nơi.

- Báo sự cố chỉ cần booking hoặc xe, loại và mức độ. `requestKey` chống tạo trùng khi gửi lại.
- Khách báo được khi booking ở trạng thái trong `customerReportableBookings`.
- `TRIAGED` chỉ đạt qua `POST /incidents/:id/triage`. Yêu cầu bằng chứng chuyển sang `WAITING_FOR_CUSTOMER` hoặc `WAITING_FOR_PROVIDER`.
- `RESOLVED` cần một `incident_resolution` ghi sau lần mở lại gần nhất. `CLOSED` và `CANCELLED` cần mọi hồ sơ bảo hiểm đã đóng hoặc hủy.
- Kết quả ghi nguồn quyết định, bên ra quyết định, thời điểm, căn cứ và bằng chứng. `BONBON_CASE_CLOSURE` không được xác định trách nhiệm hay ghi số tiền.
- Mỗi thay đổi cần `version` hiện tại; sai version trả 409. Mô tả và mức độ ban đầu không sửa được; thông tin bổ sung là event mới.
- Chuyển cấp: `INCIDENT_CRITICAL_ACK_MINUTES` chưa đặt thì không chạy (`OWNER_APPROVAL_REQUIRED`).
