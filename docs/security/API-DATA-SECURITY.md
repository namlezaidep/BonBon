# API và dữ liệu

| Hạng mục | Hiện trạng |
|---|---|
| Validation | DTO với whitelist; trường lạ trả 400. Client không gửi được số tiền thanh toán, trạng thái, phí, payout |
| SQL | Truy vấn thô dùng tham số; không ghép chuỗi từ đầu vào |
| XSS | React tự escape, không có `dangerouslySetInnerHTML` |
| SSRF, open redirect | Địa chỉ gọi ra và chuyển hướng là cấu hình, không lấy từ người dùng |
| Kích thước | API JSON 100 kB, tệp 4 MB. BFF hợp đồng và khấu trừ: JSON 100 kB (trước là 8 MB) |
| Rate limit | 60/phút mỗi route mỗi IP; route xác thực chặt hơn |
| Header API | helmet, `Cache-Control: no-store`, không có `X-Powered-By` |
| Header web | `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. CSP đặt trong `proxy.ts`: script cần nonce theo request, chỉ tải tài nguyên cùng nguồn. Style nội tuyến còn được phép. Vì có nonce, mọi trang render theo request |
| Lỗi | Chỉ trả mã, thông báo chung và correlation ID. Lỗi 500 ghi log correlation ID, tên và mã lỗi |
| IPN | Kiểm tra chữ ký, số tiền, chống lặp (`payment.test.cjs`) |
| Môi trường | API từ chối khởi động nếu không phải cấu hình giả lập cục bộ |

## Bất biến tài chính và vận hành

- Tổng khấu trừ trên một thanh toán không vượt tiền cọc. Khoản đã chốt tính theo số cuối cùng.
- Refund, exception và allocation phải cùng một thanh toán.
- Hệ thống chỉ tạo yêu cầu refund chờ duyệt, không tự chi tiền.
- Audit, bằng chứng, xe và khách của booking không sửa được, kể cả ở tầng PostgreSQL. Lịch thuê không trùng nhờ exclusion constraint.
- Xe bị khóa an toàn không đặt, thanh toán, nhận được (`incident.test.cjs`). Đóng sự cố không tự mở khóa xe.
