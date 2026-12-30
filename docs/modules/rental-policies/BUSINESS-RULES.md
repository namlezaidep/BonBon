# Quy tắc phát hành chính sách thuê

- BonBon quản lý Platform Policy. ADMIN tạo hoặc gửi. ADMIN độc lập xét duyệt. Provider không được chỉnh sửa hoặc ngừng bản BonBon.
- C2C Host hợp lệ và B2C OWNER/MANAGER có quyền theo xe/chi nhánh có thể soạn và gửi Provider Policy. STAFF độc lập xét duyệt. Ứng dụng chặn người tạo, tác giả, chủ/quản lý xe và nhân viên cùng doanh nghiệp tự duyệt.
- Chính sách nền tảng đang có hiệu lực ưu tiên theo nhóm. Provider không được kích hoạt bản xung đột cùng nhóm. Khi khách tra cứu, ưu tiên này được kiểm tra lại theo thời điểm hiệu lực.
- ASSUMPTION kỹ thuật. Điều khoản có thể kích hoạt ở lượt này chỉ gồm hướng dẫn vận hành trong danh sách kiểm soát cho nhận/trả, ghi nhận nhiên liệu/vệ sinh và thông báo sự cố. Văn bản tùy chỉnh được soạn và gửi nhưng bị chặn khi kích hoạt. Không có seed chính sách tự động.

| Trạng thái còn mở | Phạm vi |
|---|---|
| OWNER_APPROVAL_REQUIRED | Phụ phí, hủy và hoàn tiền, phí vệ sinh, vượt quãng đường, trả trễ, phạt và các mức tiền. |
| LEGAL_REVIEW_REQUIRED | Chứng từ và điều kiện người thuê bổ sung, giới hạn sử dụng, bảo hiểm, bồi thường và trách nhiệm sự cố. |
| OWNER_APPROVAL_REQUIRED | Quy tắc phạm vi Platform theo phân khúc khi có danh mục phân khúc đã duyệt. Phạm vi Prompt 07 là toàn hệ thống hoặc chính sách từng xe. |

Các mục trên không đi vào báo giá hoặc phần chính sách có hiệu lực. Xem [các quyết định hiện hành](../../OPEN-DECISIONS-AND-APPROVALS.md).
