# Quy trình nghiệp vụ B2C Business

## 1. Đăng ký doanh nghiệp
- Người dùng có tài khoản `ACTIVE` và liên hệ đã xác minh đăng ký doanh nghiệp qua `POST /api/v1/businesses`.
- Hệ thống chuẩn hóa và kiểm tra duy nhất `tax_code` (mã số doanh nghiệp/MST).
- Tạo đồng thời `provider(type='B2C')`, `business(DRAFT)`, `business_employee(isOwner=true)` và `role_grant(BUSINESS_OWNER, scope_id=provider.id)`.
- Một `Account` có thể tham gia nhiều doanh nghiệp độc lập theo ngữ cảnh `business_id`.

## 2. Xác minh doanh nghiệp trước khi vận hành
- Doanh nghiệp phải hoàn thành 4 loại tài liệu tham chiếu pháp lý trước khi gửi duyệt (`DRAFT → PENDING`):
  1. `BUSINESS_REGISTRATION_REF`
  2. `LEGAL_REPRESENTATIVE_REF`
  3. `BUSINESS_RIGHT_TO_OPERATE_REF`
  4. `VEHICLE_EXPLOITATION_RIGHT_REF`
- **Cổng kiểm soát bắt buộc:** Khi `business.verification_status !== 'APPROVED'`, doanh nghiệp bị chặn **403** ở mọi thao tác vận hành (tạo/sửa/ngừng chi nhánh, mời/phân quyền nhân viên, chuyển xe).
- Người tạo doanh nghiệp hoặc bất kỳ nhân viên đang hoạt động nào của doanh nghiệp đều **bị cấm** tự xét duyệt (`business_verif_no_self_review` trigger + kiểm tra backend).
- Khi `REJECTED`/`NEEDS_RESUBMISSION`, doanh nghiệp bổ sung và gửi phiên bản mới; lịch sử bất biến lưu tại `business_verification_history`.

## 3. Trách nhiệm pháp lý doanh nghiệp (B1.16)
- `business` gắn 1-1 với `provider(type='B2C')` là đơn vị vận hành và chịu trách nhiệm chính với khách hàng đối với mọi xe B2C.
- Nhân viên (`business_employee` / `branch_employee_assignment`) thao tác thay mặt doanh nghiệp và không trở thành bên cung cấp độc lập.
- Các tiêu chí pháp lý chính thức và danh mục giấy tờ bắt buộc được đánh dấu `LEGAL_REVIEW_REQUIRED` trong [OPEN-DECISIONS.md](OPEN-DECISIONS.md).
