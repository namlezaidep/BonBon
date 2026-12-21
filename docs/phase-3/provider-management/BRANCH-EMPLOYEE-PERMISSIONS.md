# Phân quyền Chi nhánh & Nhân viên B2C (B1.9–B1.13)

## 1. Năm chức danh cố định (B1.9)
Hệ thống chỉ hỗ trợ đúng 5 chức danh cố định (không hỗ trợ tự tạo vai trò tùy chỉnh):

| Quyền hạn | OWNER | MANAGER | VEHICLE_MANAGER | BOOKING_STAFF | HANDOVER_STAFF |
|---|:-:|:-:|:-:|:-:|:-:|
| `business:update` | Có | Không | Không | Không | Không |
| `branch:manage` | Có | Có (theo chi nhánh) | Không | Không | Không |
| `employee:manage_business` / `grant_owner` | Có | Không | Không | Không | Không |
| `employee:manage_branch` | Có | Có (chỉ cấp 3 vai trò thấp hơn) | Không | Không | Không |
| `vehicle:create_or_submit` (B1.11) | Có | Có | **Không** | Không | Không |
| `vehicle:update_existing` / `allocate` | Có | Có | Có | Không | Không |
| `vehicle:transfer_branch` (B1.13) | Có | Có (cần quyền cả 2 CN) | Không | Không | Không |
| `booking:process` | Có | Có | Không | Có | Không |
| `handover:record` | Có | Có | Không | Không | Có |
| `finance:modify` / `refund:approve` | Không | Không | Không | **Không** | **Không** |

## 2. Phân quyền theo ngữ cảnh Business & Branch (B1.12)
- Cùng một nhân viên có thể giữ vai trò khác nhau tại từng chi nhánh (ví dụ: `MANAGER` tại Chi nhánh 1 và `VEHICLE_MANAGER` tại Chi nhánh 2).
- `ProviderAccessService.requireBusinessCapability()` luôn đối chiếu **chính xác** `(accountId, businessId, branchId)` từ cơ sở dữ liệu PostgreSQL, tuyệt đối không hợp nhất quyền giữa hai chi nhánh hoặc hai doanh nghiệp.

## 3. Bảo vệ an toàn nhân sự và thu hồi tức thời
- **Không tự nâng quyền:** nhân viên không được tự thay đổi vị trí hoặc cờ `isOwner` của chính mình.
- **Không mời `OWNER`:** `InviteEmployeeDto` từ chối mọi đề xuất `OWNER` (400).
- **Giới hạn ủy quyền của `MANAGER`:** `MANAGER` chỉ được mời/gán `VEHICLE_MANAGER`, `BOOKING_STAFF`, `HANDOVER_STAFF` trong phạm vi chi nhánh được giao; không được sửa đổi `OWNER` hoặc `MANAGER`.
- **Bảo vệ `OWNER` cuối cùng:** giao dịch khóa dòng `business` (`FOR UPDATE`) chặn thu hồi, tạm ngừng hoặc hạ quyền `OWNER` cuối cùng của doanh nghiệp (409).
- **Thu hồi có hiệu lực ngay:** thu hồi vai trò cập nhật đồng thời `branch_employee_assignment` và `role_grant.revoked_at` trong cùng transaction; mọi kiểm tra quyền kế tiếp bị từ chối ngay.
- **Không xóa cứng chi nhánh:** chỉ hỗ trợ chuyển trạng thái `ACTIVE → INACTIVE` kèm lý do và giữ nguyên lịch sử.
