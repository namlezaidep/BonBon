# Rà soát Bảo mật — Provider Management

| Nguy cơ | Cơ chế phòng vệ đã triển khai | Kiểm chứng |
|---|---|---|
| IDOR / Cross-business access | `ProviderAccessService.requireBusinessMember` luôn tra `business_employee` đang `ACTIVE` của đúng `business_id` trên PostgreSQL. | Integration test + E2E (outsider bị chặn 403 / `/khong-co-quyen`) |
| Cross-branch access | Kiểm tra quyền chỉ đối chiếu bản ghi `branch_employee_assignment` khớp chính xác `branch_id`, không hợp nhất vai trò giữa các chi nhánh. | Integration test (`MANAGER` CN1 ≠ `VEHICLE_MANAGER` CN2) |
| Privilege escalation / Self-promotion | Cấm tự gán/sửa quyền chính mình, cấm `MANAGER` cấp `OWNER`/`MANAGER`, cấm đề xuất `OWNER` trong lời mời. | Unit + Integration test |
| Unauthorized verification / Self-review | `@Roles('STAFF')` trên route xét duyệt; API kiểm tra và DB trigger (`host_verif_no_self_review`, `business_verif_no_self_review`) chặn tự duyệt kể cả khi tài khoản có quyền `STAFF`. | Integration test (cả API 403 và raw SQL trigger error) |
| Forged business invitation | Token mời ngẫu nhiên 256-bit, chỉ lưu SHA-256 hash; chấp nhận lời mời bắt buộc khớp đồng thời token VÀ `verified_contact` của tài khoản đang đăng nhập. | Integration test (outsider cầm token vẫn bị chặn 403) |
| Last OWNER removal | Khóa bi quan dòng `business` (`FOR UPDATE`) kiểm tra số lượng `is_owner=true` đang hoạt động trước khi thu hồi/tạm ngừng/hạ quyền. | Integration test (409) |
| Mass assignment | `ValidationPipe({whitelist:true, forbidNonWhitelisted:true})` trên toàn bộ DTO. | Integration test (gửi thừa `kind` bị trả 400) |
| Sensitive data exposure & logging | Không lưu số CCCD/GPLX thô hay nội dung file; chỉ lưu metadata + SHA-256 + `storage_key` nội bộ; không log `storage_key`, token mời hay thông tin nhạy cảm; liên hệ luôn được che (`maskContact`). | Code review + unit/integration test |
| Tampering audit & history | Trigger PostgreSQL chặn mọi `UPDATE`/`DELETE` trên `audit_event`, `host_verification_history`, `business_verification_history`, `employee_role_history`, `branch_transfer_history`. | Integration test (raw `DELETE` bị reject) |
| BFF CSRF & path traversal | Next.js `/api/providers/[...path]` kiểm tra `allowedMutation` (Origin/Host/`X-BonBon-Action`), whitelist prefix đường dẫn và chặn segment bất thường (`..`, ký tự đặc biệt). | Build + E2E Playwright |
| **Lưu ý môi trường** | `devInviteToken` chỉ được trả về khi `BONBON_SYNTHETIC_ONLY === 'true'` và `NODE_ENV !== 'production'`. Khi triển khai production cần thay bằng dịch vụ gửi email/SMS đã được phê duyệt (`AP11`). | Đã ghi nhận trong OPEN-DECISIONS.md |
