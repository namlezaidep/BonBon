# Quy trình nghiệp vụ C2C Host

## 1. Đăng ký trở thành C2C Host
- Người dùng đã đăng nhập với tài khoản `ACTIVE` và có ít nhất một liên hệ đã xác minh (`email`/`phone`) gọi `POST /api/v1/hosts/register`.
- **Không** tạo tài khoản mới; một `Account` có duy nhất một hồ sơ `C2CHost` và một bản ghi `Provider` (`type = 'C2C'`).
- Thông tin liên hệ luôn lấy từ `verified_contact` của tài khoản và che một phần (`maskContact`) khi hiển thị.

## 2. Xác minh C2C Host (B1.5)
- Hồ sơ xác minh được quản lý theo phiên bản (`version = 1, 2, ...`).
- Trước khi chuyển `DRAFT → PENDING`, Host bắt buộc đính kèm 3 loại bằng chứng metadata:
  1. `IDENTITY_VERIFICATION_REF`: tham chiếu xác minh danh tính (không lưu số CCCD thô).
  2. `VEHICLE_REGISTRATION_REF`: tham chiếu giấy đăng ký xe.
  3. `OWNERSHIP_OR_RIGHT_TO_RENT_REF`: bằng chứng sở hữu hợp pháp hoặc quyền khai thác/cho thuê xe.
- Hệ thống **không bao giờ** tự động phê duyệt khi tải tài liệu lên.
- Chuyển trạng thái: `DRAFT → PENDING → UNDER_REVIEW → APPROVED / REJECTED / NEEDS_RESUBMISSION`.
- `REJECTED` và `NEEDS_RESUBMISSION` bắt buộc nhập lý do tối thiểu 5 ký tự. Host tạo phiên bản mới để gửi lại; lịch sử cũ được giữ nguyên trong `host_verification_history` (append-only).

## 3. Phân quyền và chống tự duyệt
- Chỉ tài khoản có vai trò toàn cục `STAFF` mới truy cập `/api/v1/staff/host-verifications`.
- Host không thể tự duyệt hồ sơ của chính mình kể cả khi đồng thời giữ vai trò `STAFF`. Quy tắc được chặn ở **cả tầng API lẫn trigger PostgreSQL** (`host_verif_no_self_review`).
- Khi `APPROVED`, hệ thống tự động cấp `role_grant` `INDIVIDUAL_HOST` với `scope_id = provider.id` và ghi `audit_event`.
