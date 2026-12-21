# RBAC và quyền theo ngữ cảnh

`RolesModule` dùng `@Roles` và `RolesGuard`. Guard đọc role hiện hành từ PostgreSQL sau xác thực. JWT và dữ liệu frontend không quyết định quyền. Các nhãn `CUSTOMER`, `STAFF`, `ADMIN`, `FINANCE` được xét global khi grant đang hiệu lực, không có scope, branch hay profile chuyên biệt.

`INDIVIDUAL_HOST`, `BUSINESS_OWNER` và `BUSINESS_STAFF` được kiểm tra bằng `hasProviderRole` với provider và branch phù hợp. `BUSINESS_STAFF` cần branch. Quyền tenant không hợp nhất giữa hai provider hoặc hai chi nhánh. Module provider tương lai phải phân giải provider/branch từ tài nguyên và quan hệ nghiệp vụ. Foundation hiện không có API cấp grant nhà cung cấp hoặc sửa membership.

| API dưới `/api/v1` | Quyền và kết quả |
|---|---|
| `GET /admin/identity-access` | Bearer và ADMIN đang hiệu lực. Dùng để kiểm tra trang quản trị tối thiểu. |
| `POST /admin/role-grants` | Bearer, ADMIN và profile `ROLE_PROVISIONER` riêng. DTO chỉ chấp nhận `STAFF`, `ADMIN`, `FINANCE`, UUID tài khoản và lý do. Thành công 201. |

API cấp quyền bị tắt mặc định bởi `BONBON_SYNTHETIC_ROLE_GRANTS=false`. Khi bật trong hệ thử, code khóa hai account theo thứ tự UUID, đọc lại quyền và phiên, cấm tự cấp, cấm profile Internal Control và cấm grant trùng hiệu lực. Grant thử có hạn 7 ngày và được audit. Fixture tích hợp tạo provisioner giả lập qua quyền kiểm thử riêng. Provisioning thật, MFA, quy trình thu hồi quyền vận hành và policy IC đầy đủ cần duyệt AP08.

Portal `/quan-tri` yêu cầu API kiểm quyền. Tài khoản không đủ quyền được chuyển tới `/khong-co-quyen`; truy cập trực tiếp vào API vẫn trả 403.
