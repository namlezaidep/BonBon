# Khóa mã hóa tài khoản ngân hàng (SEC16, AP18e)

Trạng thái: **thiết kế, PENDING_OWNER_APPROVAL**. Chưa đổi khóa, schema hay dữ liệu.

## Hiện trạng

- AES-256-GCM, mỗi bản ghi một IV ngẫu nhiên. Chuỗi lưu là `iv:tag:data`, **không có mã khóa**.
- Khóa lấy từ `BANK_ENCRYPTION_KEY`; nếu thiếu thì dùng `JWT_SECRET`. API ghi cảnh báo khi khởi động ở trường hợp thứ hai.
- `bonbon_dev` chưa đặt `BANK_ENCRYPTION_KEY`. Cả 3 bản ghi đều mã hóa bằng `JWT_SECRET` (kiểm tra ở chế độ chỉ đọc, không in số tài khoản).
- **Rủi ro:** đổi `JWT_SECRET`, hoặc đặt `BANK_ENCRYPTION_KEY` rồi bỏ khóa cũ, sẽ làm các bản ghi này không giải mã được.
- API và log chỉ có 4 số cuối. Mã nguồn hiện chưa có luồng nào giải mã; kết nối ngân hàng thật sẽ cần.

## Thiết kế đề xuất

| Hạng mục | Đề xuất |
|---|---|
| Khóa | Khóa riêng 256 bit cho dữ liệu ngân hàng, tạo ngoài ứng dụng, lưu trong kho secret. Không dùng chung với JWT |
| Định dạng mới | `v2:<keyId>:iv:tag:data`. Chuỗi 3 phần cũ được hiểu là khóa `legacy` |
| Ràng buộc | Đưa ID tài khoản và provider vào AAD, để không chép được bản mã sang tài khoản khác |
| Cấu hình | Danh sách khóa đọc được và một `keyId` đang dùng để ghi |
| Khởi động | Ngoài môi trường giả lập, thiếu khóa riêng thì từ chối khởi động |
| Giải mã | Một chỗ duy nhất, chỉ cho luồng payout; có audit, không trả ra API |

Cột `account_number_encrypted` là `text`, nên định dạng mới không cần migration schema.

## Kế hoạch chuyển đổi

1. Sao lưu database và khóa cũ, để ở hai nơi khác nhau. Diễn tập khôi phục.
2. Triển khai bản đọc được cả hai định dạng, vẫn ghi định dạng cũ.
3. Bật ghi bằng khóa mới. Bản ghi mới dùng `v2`.
4. Mã hóa lại theo lô: khóa dòng, giải mã, so 4 số cuối, mã hóa, giải mã thử, rồi mới ghi. Bỏ qua tài khoản có payout đang xử lý. Dừng khi có lỗi đầu tiên.
5. Đối soát: số bản ghi `legacy` bằng 0, mọi bản ghi giải mã được.
6. Giữ khóa cũ tới khi hết hạn bản sao lưu cuối cùng dùng nó.

Mã hóa lại không được đổi trạng thái xác minh, vì số tài khoản không đổi. Đổi khóa về sau lặp lại bước 3–6. Quay lui: trước bước 6, cả hai khóa vẫn đọc được.

**Cho tới khi xong bước 5, không đổi `JWT_SECRET` của môi trường có dữ liệu ngân hàng.**

## Cần phê duyệt

Nơi giữ khóa (KMS hoặc kho secret) và chi phí; người được truy cập; chu kỳ đổi khóa; thời điểm mã hóa lại; thời hạn giữ khóa cũ.
