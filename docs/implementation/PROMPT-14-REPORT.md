# Báo cáo Prompt 14 — Security hardening

Trạng thái: **COMPLETE** trong phạm vi mã nguồn cục bộ. Chưa commit. Không phải xác nhận sẵn sàng production.

## Kết quả

- SEC01 đã sửa ở mọi endpoint nhận bằng chứng của Prompt 10 và 12, có test nội dung và quyền.
- Sửa thêm 12 vấn đề SEC02–SEC13; còn mở 10 mục SEC14–SEC23. Danh sách, bằng chứng và test: [SECURITY-BASELINE](../security/SECURITY-BASELINE.md).
- Kiểm thử: unit 75/75, auth 12/12, integration 51/51, build đạt, Playwright 17/17 khi chạy từng file và 17/17 khi chạy gộp. [Chi tiết](../security/SECURITY-TEST-REPORT.md).

## Thay đổi hành vi cần biết

- Upload bằng chứng khấu trừ, bàn giao, trả xe chuyển từ JSON base64 sang `multipart/form-data`; bỏ `text/plain` và video; tối đa 4 MB (AP18a).
- Tổng khấu trừ trên một booking không vượt tiền cọc đang giữ.
- Sửa biên bản sau khi provider xác nhận thì phải xác nhận lại.
- Provider không còn thấy IP và thiết bị của khách.

## Database

Không có migration, không đổi schema. `bonbon_dev` chỉ được đọc; cả hai database vẫn 14/14 migration và 85 bảng. Test chỉ ghi vào `bonbon_test`.

## Chờ quyết định

AP18a–AP18e mới; AP17b–AP17i giữ nguyên trạng thái. Xem [quyết định mở](../OPEN-DECISIONS-AND-APPROVALS.md).

# Prompt 14.1 — Xử lý tiếp và chuẩn bị quyết định (24/12/2026)

Trạng thái: **PARTIALLY COMPLETE**. Phần kỹ thuật đã xong; các mục còn lại chờ OWNER, LEGAL hoặc hạ tầng.

- **Đã sửa:** SEC19 (CSP có nonce), SEC25 (yêu cầu hoàn cọc bị tính thừa), SEC26 (Internal Control thấy dữ liệu nhận dạng), SEC27 (500 khi xác nhận bàn giao). Giảm rủi ro SEC15; cảnh báo cho SEC16.
- **Phát hiện mới, chờ quyết định:** SEC24, SEC28, SEC29.
- **AP18a–AP18e:** đều chưa được duyệt. Có phân tích hoặc thiết kế: [tệp](../security/FILE-UPLOAD-SECURITY.md), [đăng nhập](../security/AUTHENTICATION-SESSION.md), [quét virus](../security/VIRUS-SCANNING.md), [hoàn tiền](../security/REFUND-DEDUCTION-REVIEW.md), [khóa](../security/BANK-KEY-MANAGEMENT.md).
- **Bằng chứng cũ:** 1 tệp trên `bonbon_dev`, là dữ liệu thử; giữ nguyên.
- **Ma trận vai trò:** 1.978 phép kiểm tra. [Chi tiết](../security/AUTHORIZATION-IDOR.md).
- **Kiểm thử:** [kết quả](../security/SECURITY-TEST-REPORT.md).
- **Database:** không có migration; `bonbon_dev` chỉ được đọc.
- **Tiếp theo:** [phạm vi Prompt 15](PROMPT-15-SCOPE.md).
