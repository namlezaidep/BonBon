# Báo cáo Prompt 13 — Sự cố, an toàn xe và bảo hiểm

Trạng thái: **code xong, migration đã có trên cả `bonbon_dev` và `bonbon_test`**. Kiểm thử đạt, riêng Playwright chạy gộp cả bộ chưa đạt. Chưa commit.

## Đã triển khai
| Stage | Kết quả |
|---|---|
| 0 | Backup hai DB ra `C:\Users\Nam\BonBon-Backups\2026-12-24-pre-prompt-13`, số dòng 74/74 bảng khớp; ba skill được nhận diện |
| 1 | Domain, 11 bảng, trigger trạng thái và bất biến |
| 2 | Bằng chứng ảnh và PDF, khóa an toàn xe nối với tìm kiếm, booking, checkout, bàn giao |
| 3 | Tài liệu bảo hiểm và hồ sơ yêu cầu bảo hiểm |
| 4 | Chi phí, đối soát, bản nháp khấu trừ cọc, thông báo |
| 5 | API, RBAC, BFF, giao diện |
| 6 | Unit, integration, Playwright |
| 7 | `docs/modules/incidents/`, changelog, tiến độ, quyết định mở |

## Đã kiểm thử
Unit 71/71, auth 12/12, integration 41/41, build đạt. Playwright 15/15 khi chạy từng file; **chạy gộp cả bộ không đạt** do giới hạn đăng nhập. Chi tiết: [TEST-REPORT](../modules/incidents/TEST-REPORT.md).

## Migration trên `bonbon_dev`
`202612210013_incident_insurance` áp dụng thành công ngày 24/12/2026 lúc 12:13 (giờ Việt Nam), được chủ dự án cho phép, xác minh trực tiếp bằng PostgreSQL.

- Migration history 14/14, checksum khớp file; 13 migration trước giữ nguyên.
- Thêm 11 bảng, 19 trigger (đều bật), 117 constraint (đều đã validate), 39 index (không có index lỗi). Schema khớp `bonbon_test`.
- Smoke test trigger và constraint: 7/7, chạy trong transaction rồi ROLLBACK.
- Smoke test API: 13/13, chỉ gọi thao tác đọc.
- Sau migration không có dòng nào được thêm hay sửa trong các bảng nghiệp vụ.
- Chưa kiểm chứng trên `bonbon_dev`: ẩn xe bị khóa khỏi tìm kiếm, vì database này chưa có xe công khai. Hành vi này đã đạt trên `bonbon_test`.

## Chưa triển khai
- Video, signed URL, object storage; quét virus.
- Giữ tiền provider khi có sự cố.
- Tự xử lý booking sắp tới của xe bị khóa.
- Kết nối đơn vị bảo hiểm, cứu hộ, cơ quan chức năng.

## Chờ cấu hình
`INCIDENT_CRITICAL_ACK_MINUTES`: chưa đặt thì không chuyển cấp tự động.

## Chờ OWNER / LEGAL
AP17b–AP17i trong [quyết định mở](../OPEN-DECISIONS-AND-APPROVALS.md).

## Thay đổi vào module cũ
- Checkout và xác nhận nhận xe từ chối xe đang bị khóa; xác nhận nhận xe khóa dòng xe trước.
- Khấu trừ gắn sự cố bị giới hạn theo thiệt hại có chứng từ. Khấu trừ không gắn sự cố giữ nguyên.
- `refund-dispute.spec.ts` chỉ thao tác trên khoản hoàn của chính nó.

## Backlog bảo mật
Upload bằng chứng khấu trừ cọc (Prompt 10), bàn giao và trả xe (Prompt 12) vẫn tin MIME do client khai. **Chưa sửa.** Theo dõi tại SEC01 trong [backlog bảo mật](../OPEN-DECISIONS-AND-APPROVALS.md#backlog-bảo-mật). Upload của Prompt 13 không bị vấn đề này.

## Bước tiếp theo
- Quyết định các mục AP17b–AP17i.
- Xử lý SEC01.
- Quyết định cách chạy gộp bộ Playwright mà không nới giới hạn đăng nhập của API.
