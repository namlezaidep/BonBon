# Bảo mật tệp bằng chứng

## Endpoint

| Endpoint | Ai được gửi | Khi nào |
|---|---|---|
| `POST handovers/:id/evidence` | Provider có `handover:record` đúng chi nhánh | Biên bản chưa hoàn tất |
| `POST returns/:id/evidence` | Như trên | Biên bản chưa hoàn tất |
| `POST deposit-deductions/:id/evidence` | Provider có `booking:process` đúng chi nhánh | DRAFT, SUBMITTED, UNDER_REVIEW, DISPUTED |
| Cùng endpoint, kèm `disputeId` | Khách của booking | Khiếu nại của chính họ đang mở |
| `POST incidents/:id/evidence`, chính sách và hồ sơ bảo hiểm | Theo [module sự cố](../modules/incidents/README.md) | |

Người ngoài nhận 404. Người được xem nhưng không được ghi (STAFF, FINANCE, Internal Control, khách ở biên bản) nhận 403.

**Đổi hợp đồng API:** ba endpoint đầu trước đây nhận JSON `mimeType` và `contentBase64`, nay chỉ nhận `multipart/form-data` với trường `file`. Chưa có màn hình web nào dùng định dạng cũ.

## Kiểm tra nội dung

Tất cả dùng chung `inspectEvidenceFile`; quy tắc nằm ở `apps/api/src/incidents/evidence-rules.ts`.

- Chỉ nhận JPEG, PNG, WebP, PDF, tối đa 4 MB. Loại tệp xác định từ byte đầu.
- MIME khai báo và phần mở rộng phải khớp loại thật.
- Ảnh phải giải mã được. PDF phải có phần kết thúc hợp lệ và không có JavaScript, OpenAction, Launch, tệp đính kèm.
- Từ chối tệp rỗng, tệp ghép HTML, SVG, PHP hoặc ZIP, tên có đường dẫn, ký tự điều khiển hoặc đuôi thực thi ở giữa.
- Không giải nén. Tên tệp của client không được lưu và không dùng làm đường dẫn.

Mỗi tệp lưu MIME đã xác minh, kích thước thật, SHA-256, người gửi, thời điểm và hồ sơ liên quan. Audit ghi cùng transaction. Không có API sửa hay xóa; trigger PostgreSQL cũng chặn.

## Chính sách loại tệp (AP18a: PENDING_OWNER_APPROVAL)

Đề xuất của chủ dự án: JPEG, PNG, PDF, tối đa 4 MB. **Khác hiện trạng ở một điểm: hệ thống còn nhận WebP** (đã có từ Prompt 13). Chưa bỏ WebP, chờ xác nhận.

| Lớp | Loại tệp | Giới hạn |
|---|---|---|
| 5 endpoint bằng chứng (handover, return, deduction, incident, tài liệu bảo hiểm) | JPEG, PNG, WebP, PDF qua một hàm chung | 4 MB |
| BFF `rentals`, `aftercare`, `incidents` | Chỉ chuyển multipart ở đường dẫn upload | 4 MB + 16 kB cho phần khung |
| Màn hình sự cố, bảo hiểm | `accept` JPEG, PNG, WebP, PDF | API kiểm tra |
| Bàn giao, trả xe, khấu trừ | Chưa có ô chọn tệp trên web | |
| Ảnh và giấy tờ xe (`vehicles/:id/media`) | JPEG, PNG, WebP: chính sách riêng của module Vehicle | 4 MB |
| Hồ sơ host, doanh nghiệp | Chỉ lưu thông tin tham chiếu, không nhận tệp | |

Nếu duyệt bỏ WebP: sửa `evidence-rules.ts`, `incident-ui.tsx` và test. Tệp WebP đã lưu vẫn phải tải được.

## Kiểm kê bằng chứng cũ (SEC21)

`bonbon_dev`, đọc ở chế độ chỉ đọc ngày 24/12/2026. Không xuất nội dung, không sửa hay xóa.

| Mục | Kết quả |
|---|---|
| Số tệp | 1 (`deposit_deduction_evidence`); bàn giao, trả xe, sự cố, bảo hiểm: 0 |
| Loại khai báo | `text/plain`, nhãn loại `INSPECTION_NOTE` |
| Định dạng thực tế | Văn bản UTF-8, 8 byte; đọc được |
| Hash | Khớp hash đã lưu, và trùng hash của chuỗi thử nghiệm `evidence` trong test cũ |
| Hồ sơ | Khấu trừ đã `FINALIZED` |
| Theo quy tắc mới | Bị từ chối nếu gửi lại; chưa quét virus |

Đề xuất: giữ nguyên tệp. Khi mở API tải bằng chứng Prompt 10 và 12, chỉ cho tải tệp qua được `inspectEvidenceFile` ở thời điểm tải; tệp khác chỉ hiện thông tin.

## Giới hạn

- **Không quét virus.** Hệ thống không ghi trạng thái `CLEAN`.
- Bộ kiểm tra PDF không đọc được đối tượng nén hoặc mã hóa.
- `text/plain` và `video/mp4` trước đây được nhận ở Prompt 10 và 12, nay bị từ chối vì chưa có cách xác minh nội dung. Giới hạn giảm từ 5 MB xuống 4 MB để thống nhất với Prompt 13. Xem AP18a.
- Chưa có API tải lại bằng chứng của Prompt 10 và 12.
