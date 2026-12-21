# Thay đổi Cơ sở dữ liệu — Migration `202612210002_provider_management`

## 1. Bảo toàn dữ liệu hiện có
- Không sửa đổi hai migration trước (`202612190001_foundation`, `202612210001_identity_auth`).
- Không xóa hoặc thay đổi bất kỳ bản ghi nào của module Authentication (`account`, `verified_contact`, `session`, `role_grant`, `contact_challenge`, `identity_document_review`, `audit_event`).
- Toàn bộ DDL chạy trong giao dịch `BEGIN; ... COMMIT;` trên cả `bonbon_dev` và `bonbon_test`.

## 2. Các bảng mới (17 bảng)
1. `provider`: neo định danh nhà cung cấp (`C2C`/`B2C`), unique `(id, type)`, partial unique `one_c2c_provider_per_account`.
2. `c2c_host`: hồ sơ Host cá nhân liên kết 1-1 `account` và composite FK tới `provider(id, 'C2C')`.
3. `host_verification`: phiên bản xét duyệt C2C Host (`UNIQUE(host_id, version)`).
4. `host_verification_document`: metadata tài liệu tham chiếu (SHA-256, MIME whitelist, size ≤ 10MB, không lưu nội dung file hay số CCCD thô).
5. `host_verification_history`: lịch sử xét duyệt bất biến (append-only trigger).
6. `business`: hồ sơ doanh nghiệp B2C (`tax_code` unique, composite FK tới `provider(id, 'B2C')`).
7. `business_verification`: phiên bản xét duyệt doanh nghiệp.
8. `business_verification_document`: metadata tài liệu pháp lý doanh nghiệp.
9. `business_verification_history`: lịch sử xét duyệt doanh nghiệp bất biến.
10. `business_branch`: chi nhánh (`UNIQUE(business_id, code)`, `UNIQUE(business_id, id)` cho composite FK, soft deactivate qua `status='INACTIVE'`).
11. `business_employee`: thành viên doanh nghiệp (`UNIQUE(business_id, account_id)`, cờ `is_owner`).
12. `branch_employee_assignment`: phân quyền theo từng chi nhánh (5 vị trí cố định theo B1.9, composite FK giữ toàn vẹn trong cùng doanh nghiệp, partial unique index chỉ cho các bản ghi `ACTIVE`).
13. `employee_role_history`: lịch sử phân quyền bất biến.
14. `business_invitation`: lời mời nhân viên (lưu `token_hash` SHA-256, partial unique index cho lời mời `PENDING`).
15. `vehicle_ownership_evidence`: bằng chứng quyền sở hữu/quyền khai thác xe (B1.14/B1.15).
16. `vehicle_operator_relationship`: liên kết đơn vị vận hành đang hoạt động (partial unique index theo `normalized_vin` và `vehicle_ref_id`; **cố ý không đặt** unique theo `normalized_plate` đơn lẻ theo B1.18).
17. `branch_transfer_history`: lịch sử điều chuyển xe giữa chi nhánh (B1.13, append-only trigger, `CHECK (from_branch_id <> to_branch_id)`).

## 3. Ràng buộc bảo mật cấp PostgreSQL
- `host_verif_no_self_review` trigger: cấm chủ hồ sơ tự xét duyệt `host_verification`.
- `business_verif_no_self_review` trigger: cấm người tạo hoặc thành viên đang hoạt động tự xét duyệt `business_verification`.
- Append-only triggers tái sử dụng `reject_audit_modification()` cho 4 bảng lịch sử.
- Tất cả FK dùng `ON DELETE RESTRICT ON UPDATE RESTRICT` để bảo vệ lịch sử pháp lý/nghiệp vụ.
