# Thiết kế Module Quản lý Nhà cung cấp (Provider Management)

**Ngày:** 21/12/2026 · **Phạm vi:** Master Prompt 04 — C2C Host, B2C Business, Branch, Employee, Ownership & Transfer Foundation.

## 1. Kiến trúc tổng quan

Module `ProvidersModule` (`apps/api/src/providers/`) tuân theo kiến trúc Modular Monolith của BonBon và mở rộng trực tiếp trên nền tảng Authentication/RBAC/Audit của Prompt 02 và Prompt 03 mà không viết lại module Auth hay tạo bảng trùng lặp.

```mermaid
flowchart TD
  Account["Account (Prompt 03)"] --> Provider["Provider (C2C / B2C)"]
  Provider --> Host["C2CHost"]
  Provider --> Business["Business (B2C)"]
  Host --> HostVerif["HostVerification (versioned)"]
  HostVerif --> HostDocs["HostVerificationDocument"]
  HostVerif --> HostHist["HostVerificationHistory (append-only)"]
  Business --> BizVerif["BusinessVerification (versioned)"]
  BizVerif --> BizDocs["BusinessVerificationDocument"]
  BizVerif --> BizHist["BusinessVerificationHistory (append-only)"]
  Business --> Branch["BusinessBranch (soft-deactivate)"]
  Business --> Emp["BusinessEmployee"]
  Emp --> Assign["BranchEmployeeAssignment (B1.12)"]
  Branch --> Assign
  Business --> Invite["BusinessInvitation (hashed token)"]
  Emp --> RoleHist["EmployeeRoleHistory (append-only)"]
  Provider --> Ownership["VehicleOwnershipEvidence (B1.14/B1.15)"]
  Provider --> Operator["VehicleOperatorRelationship (B1.18)"]
  Business --> Transfer["BranchTransferHistory (B1.13)"]
```

## 2. Cấu trúc mã nguồn

- `packages/shared/src/index.ts`: hằng số, enums cố định (5 vị trí B2C theo B1.9), ma trận phân quyền `BUSINESS_POSITION_CAPABILITIES`, `canPositionPerform`, `canAssignPosition`, `canTransitionVerification`, các hàm chuẩn hóa `normalizeTaxCode`, `normalizeBranchCode`, `normalizeVin`, `normalizeEngineNumber`, `normalizePlate`, và `assessVehicleIdentityMatch` (B1.18).
- `apps/api/src/providers/provider-common.ts`: DTO bằng chứng metadata, `ProviderAccessService`, khóa bi quan (`lockBusiness`, `lockHost`, `lockProvider`), masking liên hệ, băm token SHA-256.
- `apps/api/src/providers/host/`: đăng ký C2C Host, cập nhật hồ sơ, vòng đời xác minh có phiên bản, hàng đợi xét duyệt của `STAFF`.
- `apps/api/src/providers/business/`: đăng ký/xác minh B2C Business, quản lý chi nhánh (soft deactivate), quản lý nhân viên, lời mời bảo mật và phân quyền theo ngữ cảnh chi nhánh.
- `apps/api/src/providers/ownership/`: nền tảng bằng chứng quyền sở hữu/quyền khai thác (B1.14/B1.15/B1.18) và hợp đồng `BranchTransferContract` (B1.13) sẵn sàng tích hợp với Prompt 05 (Vehicle module).
- `apps/web/app/api/providers/[...path]/route.ts`: Next.js BFF proxy có allowlist đường dẫn nghiêm ngặt, kiểm tra CSRF origin và chuyển tiếp cookie `HttpOnly` sang Bearer JWT.

## 3. Ranh giới với Prompt 05 (Vehicle Management)

Prompt 04 **không** tạo bảng `vehicle` trùng lặp và **không** tạo endpoint giả trả dữ liệu mẫu cho nghiệp vụ xe/chuyển xe. Thay vào đó, Prompt 04 cung cấp:
- Bảng `vehicle_ownership_evidence`, `vehicle_operator_relationship`, và `branch_transfer_history` dùng `vehicle_ref_id` để Prompt 05 gắn khóa ngoại hoặc đồng bộ.
- `BranchTransferContractService` kiểm tra quyền `OWNER`/`MANAGER` trên cả chi nhánh nguồn và đích, chặn chuyển xe khi có cam kết khách hàng đang hoạt động, và ghi lịch sử bất biến.
