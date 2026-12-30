---
name: bonbon-incident-ops
description: Quy tắc nghiệp vụ cho tai nạn, sự cố, bảo hiểm, an toàn xe và yêu cầu bồi thường hư hỏng trong BonBon. Chỉ dùng khi task liên quan Accident, Incident, Insurance, Vehicle Safety hoặc Damage Claim.
---

# BonBon incident operations

- Ưu tiên an toàn con người trước xử lý tài chính. Cảnh báo khẩn cấp không bị chặn bởi form dài.
- Không tự kết luận lỗi của Customer, Host, Business hay BonBon.
- Không tự quyết định bảo hiểm phải bồi thường; không tự đặt mức bồi thường.
- Không tự khấu trừ cọc, không tự đổi trạng thái tài chính.
- Không công khai bằng chứng hoặc hồ sơ nhạy cảm.
- Tách ba khái niệm: Incident Report, Investigation, Insurance Claim.
- Bảo toàn evidence; event và audit chỉ ghi thêm; không hard-delete hồ sơ đã có bằng chứng/quyết định.
- Sự cố nghiêm trọng phải chuyển cho người phụ trách.
- Chỉ dùng trạng thái và policy đã duyệt. Đóng Incident không tự mở khóa xe.
- Liên kết đúng Booking, Contract, Handover, Return, Finance.
- Khấu trừ cọc đi qua `apps/api/src/deposit-deductions`, không tạo luồng song song. Thông báo qua `apps/api/src/notifications`.

## Tham chiếu (đọc khi cần)
- `docs/OPEN-DECISIONS-AND-APPROVALS.md`: AP05a, AP05b, AP06
- `docs/modules/refund/DEPOSIT-DEDUCTION.md`, `docs/modules/finance/README.md`
- `docs/modules/rentals/HANDOVER.md`, `RETURN.md`, `FINANCE-INTEGRATION.md`
- `docs/modules/incidents/` (khi đã được tạo)
- `docs/implementation/PROMPT-13-REPORT.md`: trạng thái và bản đồ phụ thuộc
