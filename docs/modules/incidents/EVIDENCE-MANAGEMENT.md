# Bằng chứng

**Phạm vi hiện tại: ảnh JPG, PNG, WebP và PDF, tối đa 4 MB, lưu trong PostgreSQL.** Video, signed URL và object storage **chưa được hỗ trợ**.

- Loại tệp xác định từ nội dung. MIME do client khai phải khớp, nếu không trả 400. PDF có nội dung chủ động (JavaScript, OpenAction…) bị từ chối. Đây không phải quét virus.
- Lưu nguyên byte gốc, không mã hóa lại. Metadata: SHA-256, kích thước, người tải, thời điểm.
- `case_evidence` và `evidence_blob` chỉ ghi thêm; trigger chặn sửa và xóa. Bản thay thế là dòng mới có `supersedesId`; chỉ người tải bản gốc được thay và mỗi bản chỉ thay một lần.
- Tải về qua `GET /case-evidence/:id/content`: kiểm tra quyền từng lần, ghi audit `CASE_EVIDENCE_DOWNLOADED`, trả dạng attachment với `nosniff` và `no-store`.

| Vai trò | Tải được |
|---|---|
| Khách | Ảnh, báo giá, hóa đơn; tài liệu nhạy cảm chỉ khi tự tải lên |
| Provider | Như trên, thêm tài liệu bảo hiểm |
| STAFF | Tất cả |
| FINANCE | Chỉ báo giá và hóa đơn sửa chữa |
| Kiểm soát nội bộ | Không tải; chỉ xem metadata đã ẩn |

## Chuyển sang object storage
Nghiệp vụ chỉ dùng interface `EvidenceStorage` và cột `storage_key`. Thêm một adapter và đổi provider `EVIDENCE_STORAGE`. Signed URL, nếu dùng, phải cấp sau bước kiểm tra quyền hiện có. Video còn cần giới hạn dung lượng mới, luồng tải lên khác và thêm loại vào constraint DB.
