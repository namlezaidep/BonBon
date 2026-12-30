# Quét virus (SEC20, AP18c)

Trạng thái: **thiết kế, chưa triển khai**. PENDING_OWNER_APPROVAL, PENDING_LEGAL_REVIEW, BLOCKED_EXTERNAL_DEPENDENCY. Hệ thống không gửi tệp ra ngoài và không có trạng thái `CLEAN`.

## Vị trí tích hợp

Mọi tệp bằng chứng đi qua `inspectEvidenceFile`, rồi được lưu trong cùng transaction với audit. Quét đặt **sau khi lưu, trước khi cho tải**, để thời gian quét không giữ khóa hồ sơ. Nơi tải duy nhất là `GET case-evidence/:id/content`. Bằng chứng Prompt 10 và 12 chưa có API tải.

## Trạng thái

Dòng bằng chứng bất biến (trigger chặn sửa), nên kết quả quét nằm ở bảng riêng, chỉ ghi thêm: tệp, hash, trạng thái, tên và phiên bản bộ quét, thời điểm.

| Trạng thái | Ý nghĩa | Tải về |
|---|---|---|
| Không có dòng quét | Chưa quét (mọi tệp hiện nay) | Theo quyết định của OWNER |
| `PENDING_SCAN` | Đang chờ, hoặc bộ quét lỗi | Chặn |
| `CLEAN` | Bộ quét thật đã trả kết quả sạch cho đúng hash này | Cho phép theo quyền |
| `REJECTED` | Phát hiện mã độc | Chặn, giữ tệp để điều tra, báo STAFF |

- Chỉ worker quét được ghi `CLEAN`; phải có tên và phiên bản bộ quét. Lỗi hoặc quá giờ giữ `PENDING_SCAN`.
- `REJECTED` không xóa bằng chứng và không tự kết luận người gửi có lỗi.

## Lựa chọn

| Phương án | Tệp rời hệ thống | Ghi chú |
|---|---|---|
| Bộ quét tự vận hành (ví dụ ClamAV) | Không | Cần máy chủ, cập nhật mẫu, giám sát |
| Dịch vụ của nhà cung cấp lưu trữ đám mây | Có, trong tài khoản BonBon | Gắn với lựa chọn object storage (AP17b) |
| API quét của bên thứ ba | Có | Cần hợp đồng xử lý dữ liệu, xóa sau khi quét, nơi đặt máy chủ |

Khuyến nghị kỹ thuật: bộ quét tự vận hành, vì ảnh hiện trường và giấy tờ không phải rời hệ thống.

## Cần phê duyệt

OWNER: phương án, chi phí, có chặn tải tệp cũ chưa quét không, ai xử lý tệp `REJECTED`. LEGAL: chia sẻ dữ liệu cá nhân với bên xử lý, thông báo cho khách, thời hạn lưu tệp nhiễm mã độc.
