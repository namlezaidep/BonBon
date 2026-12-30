# Bảo mật BonBon

Kết quả rà soát Prompt 14 và 14.1 (24/12/2026), trên mã nguồn cục bộ và `bonbon_test`. Đây không phải chứng nhận sẵn sàng production.

| Tài liệu | Nội dung |
|---|---|
| [SECURITY-BASELINE](SECURITY-BASELINE.md) | Danh sách phát hiện, mức độ, trạng thái |
| [FILE-UPLOAD-SECURITY](FILE-UPLOAD-SECURITY.md) | Quy tắc tệp bằng chứng (SEC01) |
| [AUTHENTICATION-SESSION](AUTHENTICATION-SESSION.md) | Đăng nhập, phiên, cookie, CSRF |
| [AUTHORIZATION-IDOR](AUTHORIZATION-IDOR.md) | Quyền theo vai trò và theo hồ sơ |
| [API-DATA-SECURITY](API-DATA-SECURITY.md) | Validation, header, lỗi, dữ liệu tài chính |
| [BANK-KEY-MANAGEMENT](BANK-KEY-MANAGEMENT.md) | Thiết kế khóa mã hóa tài khoản ngân hàng |
| [VIRUS-SCANNING](VIRUS-SCANNING.md) | Thiết kế quét virus |
| [REFUND-DEDUCTION-REVIEW](REFUND-DEDUCTION-REVIEW.md) | Rà soát hoàn tiền và khấu trừ |
| [SECURITY-TEST-REPORT](SECURITY-TEST-REPORT.md) | Kết quả kiểm thử |
| [AUTH-SECURITY-REVIEW](AUTH-SECURITY-REVIEW.md) | Rà soát xác thực ở giai đoạn trước |

Thêm endpoint nhận tệp: dùng `EvidenceUpload()` và `inspectEvidenceFile()` trong `apps/api/src/incidents/evidence-storage.ts`. Thêm route công khai: phải bổ sung vào danh sách `open` trong `apps/api/test/security.test.cjs`, nếu không test sẽ trượt.
