# Module người dùng và liên hệ

`Account` là identity duy nhất theo B1.1. `VerifiedContact` gắn email hoặc điện thoại chuẩn hóa vào account và phân biệt chưa xác minh qua `verifiedAt`. `Session` và `ContactChallenge` giữ credential phiên và bằng chứng dùng một lần. Mật khẩu chỉ tồn tại dưới dạng Argon2id trong DB. Account lưu `createdAt`, `updatedAt` và trạng thái `PENDING_CONTACT`, `ACTIVE` hoặc `LOCKED`.

| API dưới `/api/v1` | Hành vi |
|---|---|
| `GET /me` | Lấy danh tính từ JWT và phiên đã kiểm tra. Trả ID, ngày tạo, role global đang hiệu lực và liên hệ đã che một phần cùng trạng thái xác minh. |
| `POST /me/contacts` | Tra phiên hiện hành trong giao dịch, thêm liên hệ chưa xác minh và phát challenge. Liên hệ tồn tại trả 409. |

`/tai-khoan` dùng BFF của Next để hiển thị trạng thái đăng nhập, liên hệ và quyền. Người dùng có thể thêm liên hệ, đổi mật khẩu, làm mới phiên và đăng xuất. URL của các trang biểu mẫu chỉ chứa route.

## Hồ sơ định danh B1.3 và B1.4

`IdentityDocumentReview` chỉ chứa loại CCCD/GPLX, version, trạng thái, reviewer, lý do, mốc quyết định và thời hạn. Không có số giấy tờ, hình ảnh, URL tải lên hay giấy tờ thật. Quy trình dự kiến là `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED/REJECTED`. Hồ sơ bị từ chối có thể gửi lại bằng version mới; trạng thái thu hồi được ghi nhận. Kiểm tra đủ hai loại giấy tờ hợp lệ là nền tảng cho booking sau này. Chính sách áp dụng version mới nhất đã được kiểm thử như một đề xuất kỹ thuật, chưa gắn vào route thuê xe. Việc phân công STAFF, lưu chứng từ, masking và kích hoạt quy trình thật phụ thuộc AP06/AP08/AP16.

## Migration và khôi phục

`202612210001_identity_auth` mở rộng các bảng `verified_contact`, `session` và `role_grant`, rồi thêm `contact_challenge` và `identity_document_review`. Migration có transaction PostgreSQL, giữ unique contact Foundation và cho phép record session cũ chưa có idle deadline. Rotation đầu tiên của session cũ sẽ đặt idle deadline. Không thay đổi migration Foundation đã áp dụng.

Nếu deploy lỗi, dừng dịch vụ và kiểm tra trạng thái transaction cùng `_prisma_migrations`. Chỉ dùng `prisma migrate resolve --rolled-back` cho migration được ghi thất bại sau khi xác nhận DDL đã rollback. Nếu migration đã áp dụng nhưng bản ứng dụng cần quay lui, giữ dữ liệu và schema mở rộng. Tạm dừng xác thực trong lúc xử lý, kiểm tra session và dùng bản ứng dụng sửa lỗi trước khi mở lại. Khi cần quay lui toàn bộ database, dùng bản sao lưu và kiểm chứng trên một database BonBon riêng trước khi chuyển dịch vụ. Thử rollback DDL trong schema tạm đã xác nhận có 7 bảng trong giao dịch và schema biến mất sau rollback.
