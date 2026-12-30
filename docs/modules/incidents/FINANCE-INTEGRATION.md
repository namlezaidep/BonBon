# Chi phí, đối soát và khấu trừ cọc

- `incident_cost_record` chỉ ghi thêm. Chi phí do provider có `incident:manage`, STAFF hoặc FINANCE ghi; khoản đã thu do FINANCE ghi.
- Thiệt hại có chứng từ: dùng hóa đơn nếu có, nếu không dùng báo giá; cộng chi phí khác.
- Khấu trừ cọc, bảo hiểm, khách trả và provider đóng góp được cộng chung. Khoản ghi mới làm tổng vượt thiệt hại có chứng từ bị trả 409. Số bảo hiểm thực tế vẫn được ghi và gắn cờ `overRecovered`.
- Sự cố chỉ tạo **bản nháp** trong `DepositDeductionsService`. Gửi duyệt, xét duyệt, quyền khiếu nại và hoàn cọc giữ nguyên quy trình Prompt 10. Trần thiệt hại được kiểm tra lại khi duyệt và khi giải quyết khiếu nại.
- Đề xuất khấu trừ tạo ngoài sự cố không được tính tự động, chỉ hiện cảnh báo.
- Module không ghi sổ cái, không tạo hoàn tiền, không giữ hay chặn giải ngân. Giữ tiền provider khi có sự cố: `OWNER_APPROVAL_REQUIRED`, **chưa triển khai**.
