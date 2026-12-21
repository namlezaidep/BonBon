# Danh mục API Provider Management (`/api/v1`)

Mọi endpoint đều yêu cầu Bearer JWT hợp lệ, áp dụng `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`), chuẩn hóa lỗi `SanitizedErrorFilter`, `Cache-Control: no-store`, và tài liệu hóa trên Swagger (`/docs`, `/docs-json`).

## C2C Host
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| POST | `/hosts/register` | Bearer | Đăng ký hồ sơ C2C Host trên tài khoản hiện có |
| GET | `/hosts/me` | Bearer | Xem hồ sơ Host, liên hệ đã che và lịch sử xác minh |
| PATCH | `/hosts/me` | Bearer | Cập nhật họ tên pháp lý, thành phố, giới thiệu |
| GET | `/hosts/me/verifications` | Bearer | Liệt kê các phiên bản hồ sơ xác minh của mình |
| POST | `/hosts/me/verifications` | Bearer | Tạo hồ sơ xác minh mới hoặc phiên bản gửi lại |
| POST | `/hosts/me/verifications/:id/documents` | Bearer (chủ hồ sơ) | Thêm metadata tài liệu tham chiếu |
| POST | `/hosts/me/verifications/:id/submit` | Bearer (chủ hồ sơ) | Gửi hồ sơ chờ STAFF duyệt (bắt buộc 3 loại tài liệu) |

## Staff Review (Host & Business)
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| GET | `/staff/host-verifications` | STAFF | Hàng đợi hồ sơ Host |
| GET | `/staff/host-verifications/:id` | STAFF | Chi tiết hồ sơ Host + tài liệu + lịch sử |
| POST | `/staff/host-verifications/:id/review` | STAFF ≠ chủ hồ sơ | Chuyển sang `UNDER_REVIEW` |
| POST | `/staff/host-verifications/:id/approve` | STAFF ≠ chủ hồ sơ | Duyệt & cấp `INDIVIDUAL_HOST` |
| POST | `/staff/host-verifications/:id/reject` | STAFF ≠ chủ hồ sơ | Từ chối (lý do ≥ 5 ký tự) |
| POST | `/staff/host-verifications/:id/request-resubmission` | STAFF ≠ chủ hồ sơ | Yêu cầu bổ sung (lý do ≥ 5 ký tự) |
| GET | `/staff/business-verifications` | STAFF | Hàng đợi hồ sơ doanh nghiệp B2C |
| GET | `/staff/business-verifications/:id` | STAFF | Chi tiết hồ sơ doanh nghiệp |
| POST | `/staff/business-verifications/:id/review` | STAFF ∉ doanh nghiệp | Chuyển sang `UNDER_REVIEW` |
| POST | `/staff/business-verifications/:id/approve` | STAFF ∉ doanh nghiệp | Duyệt doanh nghiệp |
| POST | `/staff/business-verifications/:id/reject` | STAFF ∉ doanh nghiệp | Từ chối (lý do ≥ 5 ký tự) |
| POST | `/staff/business-verifications/:id/request-resubmission` | STAFF ∉ doanh nghiệp | Yêu cầu bổ sung (lý do ≥ 5 ký tự) |

## B2C Business, Branch & Employee
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| POST | `/businesses` | Bearer | Đăng ký doanh nghiệp B2C mới |
| GET | `/businesses` | Bearer | Danh sách doanh nghiệp đang tham gia |
| GET | `/businesses/:id` | Thành viên DN | Chi tiết doanh nghiệp & hồ sơ xác minh |
| PATCH | `/businesses/:id` | OWNER | Cập nhật thông tin cơ bản doanh nghiệp |
| POST | `/businesses/:id/verifications` | OWNER | Tạo hồ sơ xác minh doanh nghiệp |
| POST | `/businesses/:id/verifications/:vid/documents` | OWNER | Thêm metadata tài liệu pháp lý |
| POST | `/businesses/:id/verifications/:vid/submit` | OWNER | Gửi hồ sơ chờ STAFF duyệt (bắt buộc 4 loại tài liệu) |
| POST | `/businesses/:id/branches` | OWNER/MANAGER (DN đã duyệt) | Tạo chi nhánh |
| GET | `/businesses/:id/branches` | Thành viên DN | Danh sách chi nhánh |
| GET | `/businesses/:id/branches/:bid` | Thành viên DN | Chi tiết chi nhánh & nhân viên |
| PATCH | `/businesses/:id/branches/:bid` | OWNER/MANAGER tại CN (DN đã duyệt) | Cập nhật chi nhánh |
| POST | `/businesses/:id/branches/:bid/deactivate` | OWNER/MANAGER tại CN (DN đã duyệt) | Ngừng hoạt động chi nhánh (soft) |
| GET | `/businesses/:id/branches/:bid/permissions/check?capability=...` | Thành viên DN | Kiểm tra quyền theo ngữ cảnh tại Backend |
| GET | `/businesses/:id/employees` | Thành viên DN | Danh sách nhân viên & vai trò theo chi nhánh |
| GET | `/businesses/:id/employees/history` | Thành viên DN | Lịch sử phân quyền (append-only) |
| GET | `/businesses/:id/invitations` | OWNER/MANAGER | Danh sách lời mời |
| POST | `/businesses/:id/invitations` | OWNER/MANAGER (DN đã duyệt) | Mời nhân viên (không cho mời `OWNER`) |
| POST | `/businesses/:id/employees/:eid/assignments` | OWNER/MANAGER (DN đã duyệt) | Gán vai trò tại chi nhánh |
| PATCH | `/businesses/:id/employees/:eid/assignments/:aid` | OWNER/MANAGER (DN đã duyệt) | Đổi vai trò tại chi nhánh |
| POST | `/businesses/:id/employees/:eid/assignments/:aid/revoke` | OWNER/MANAGER (DN đã duyệt) | Thu hồi quyền tại chi nhánh (tức thời) |
| POST | `/businesses/:id/employees/:eid/suspend` | OWNER (DN đã duyệt) | Tạm ngừng nhân viên |
| POST | `/businesses/:id/employees/:eid/revoke` | OWNER (DN đã duyệt) | Thu hồi nhân viên (chặn xóa OWNER cuối) |
| POST | `/businesses/:id/employees/:eid/reactivate` | OWNER (DN đã duyệt) | Kích hoạt lại nhân viên |
| PATCH | `/businesses/:id/employees/:eid/owner` | OWNER (DN đã duyệt) | Cấp/gỡ quyền đồng sở hữu (chặn gỡ OWNER cuối) |

## Invitations & Ownership Evidence Foundation
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| GET | `/invitations/me` | Bearer | Danh sách lời mời khớp liên hệ đã xác minh |
| POST | `/invitations/:id/accept` | Bearer (khớp liên hệ + token) | Chấp nhận lời mời |
| POST | `/invitations/:id/decline` | Bearer (khớp liên hệ + token) | Từ chối lời mời |
| POST | `/providers/ownership-evidence` | Host / DN có quyền | Nộp bằng chứng quyền sở hữu/khai thác (B1.14/B1.15/B1.18) |
| GET | `/providers/:providerId/ownership-evidence` | Host / Thành viên DN | Xem danh sách bằng chứng của đơn vị vận hành |

*Lưu ý: Hợp đồng chuyển xe chi nhánh được triển khai tại `BranchTransferContractService` (nội bộ NestJS) để tích hợp nguyên tử với module `Vehicle` ở Prompt 05; không có endpoint giả trả dữ liệu ảo.*
