# Quyết định mở & hạng mục cần phê duyệt (Prompt 04)

## 1. Quyết định kỹ thuật đã tự chọn (`DELEGATED_DECISION`)
- **DD-P04-01:** Tạo bảng neo `provider` (`type = 'C2C'|'B2C'`) thống nhất để `role_grant.scope_id` và module Vehicle/Booking (Prompt 05+) tham chiếu cùng một định danh duy nhất.
- **DD-P04-02:** Bắt buộc doanh nghiệp có `verification_status === 'APPROVED'` trước khi tạo/sửa/ngừng chi nhánh, mời/phân quyền nhân viên và chuyển xe (chỉ cho phép cập nhật thông tin cơ bản và nộp hồ sơ xác minh khi đang `DRAFT`/`PENDING`/`NEEDS_RESUBMISSION`).
- **DD-P04-03:** Tài liệu xác minh lưu ở dạng metadata tham chiếu (`storage_key`, `sha256`, `mime_type`, `size_bytes`) — chưa tích hợp object storage bên ngoài hoặc quét virus file nhị phân ở giai đoạn synthetic local.
- **DD-P04-04:** Không tạo bảng `vehicle` trùng lặp hay API giả chuyển xe ở Prompt 04; thay vào đó xuất `BranchTransferContractService` và bảng `branch_transfer_history` / `vehicle_ownership_evidence` / `vehicle_operator_relationship` cho Prompt 05.
- **DD-P04-05:** Trả `devInviteToken` chỉ trong chế độ `BONBON_SYNTHETIC_ONLY=true` && `NODE_ENV!=='production'` để kiểm thử luồng mời nhân viên khi chưa có nhà cung cấp email/SMS thật.
- **DD-P04-06:** Các quy tắc B1.5, B1.9, B1.10, B1.11, B1.12, B1.13, B1.14, B1.15, B1.16, B1.18 được xác nhận trực tiếp từ nội dung Master Prompt 04; các quy tắc khác trong khoảng B1.6–B1.64 ngoài nguồn trực tiếp vẫn giữ trạng thái mở tại `AP14`.

## 2. Cần phê duyệt nghiệp vụ (`OWNER_APPROVAL_REQUIRED`)
- **OA-P04-01:** Thời hạn hiệu lực của hồ sơ xác minh C2C Host và B2C Business (hiện đang đặt mặc định kỹ thuật 365 ngày khi `APPROVED`).
- **OA-P04-02:** Quy trình thông báo kết quả xét duyệt (email/SMS/in-app thật) và nhân sự SLA xét duyệt (gắn với `AP11`).
- **OA-P04-03:** Thời hạn hiệu lực lời mời nhân viên (hiện đặt mặc định kỹ thuật 7 ngày) và chính sách tái kích hoạt nhân viên đã bị thu hồi.
- **OA-P04-04:** Quy trình xét duyệt nâng cao khi phát hiện trùng biển số hoặc trùng số máy nhưng khác VIN (`ENGINE_MATCH_REVIEW`, `PLATE_ONLY_NEEDS_MANUAL_REVIEW`).
- **OA-P04-05:** Chính sách phân công nhiều người xét duyệt chéo (four-eyes) đối với doanh nghiệp có quy mô đội xe lớn.

## 3. Cần rà soát pháp lý (`LEGAL_REVIEW_REQUIRED`)
- **LR-P04-01:** Điều kiện pháp lý chính thức để cá nhân (C2C) và doanh nghiệp (B2C) được phép kinh doanh/cho thuê xe tự lái tại Việt Nam.
- **LR-P04-02:** Danh mục giấy tờ pháp lý bắt buộc chính thức đối với Host, doanh nghiệp và xe bên thứ ba (thuê lại/ký gửi/ủy quyền).
- **LR-P04-03:** Phân định trách nhiệm pháp lý và bồi thường giữa chủ sở hữu xe, đơn vị vận hành (Host/Business) và nền tảng BonBon.
- **LR-P04-04:** Thời hạn lưu trữ hồ sơ định danh, bằng chứng pháp lý, lịch sử xác minh và nhật ký phân quyền theo pháp luật Việt Nam (gắn `AP06`/`AP16`).
- **LR-P04-05:** Quy định xử lý dữ liệu cá nhân (mã hóa, lưu trữ, đồng thuận, quyền xóa/truy cập dữ liệu của chủ thể) khi bật dữ liệu thật.
- **LR-P04-06:** Các điều khoản cam kết pháp lý có thể phát sinh trách nhiệm tài chính trước khi mở vận hành thương mại.
