# Tích hợp VNPay (API v2.1.0)

Adapter đặt tại `apps/api/src/payments/gateways/vnpay/vnpay.adapter.ts` và helper ký/xác minh thuần tại `vnpay-crypto.ts`.

## Thông số kỹ thuật

- Phiên bản API: `vnp_Version = '2.1.0'`, `vnp_Command = 'pay'`, `vnp_CurrCode = 'VND'`.
- Đơn vị tiền tệ: `vnp_Amount = amountVnd * 100`.
- Thời gian `vnp_CreateDate` và `vnp_ExpireDate` định dạng `yyyyMMddHHmmss` theo múi giờ `Asia/Ho_Chi_Minh`.
- Sắp xếp tham số theo alphabet, mã hóa `encodeURIComponent(value).replace(/%20/g, '+')`.
- Thuật toán chữ ký: **HMAC-SHA512** với `VNPAY_HASH_SECRET`.
- Xác minh chữ ký: dùng `crypto.timingSafeEqual` để chống timing attack.

## Mã phản hồi IPN (`RspCode`)

| `RspCode` | `Message` | Khi nào trả về |
|---|---|---|
| `00` | `Confirm Success` | IPN hợp lệ đã ghi nhận (bao gồm cả kết quả thất bại từ ngân hàng hoặc tiền đến muộn đã lưu ngoại lệ) để dừng retry |
| `01` | `Order not found` | Không tìm thấy `vnp_TxnRef` |
| `02` | `Order already confirmed` | IPN trùng lặp hoặc payment đã `SUCCEEDED` |
| `04` | `Invalid amount` | Sai số tiền hoặc sai đơn vị tiền tệ |
| `97` | `Invalid signature` | Sai chữ ký HMAC-SHA512 |
| `99` | `Unknown error` | Sai merchant hoặc kết quả chưa xác định |

## Trạng thái môi trường

- **Mock Gateway**: đã triển khai và kiểm thử đầy đủ (unit, integration, E2E); bị khóa cứng ngoài môi trường `development`/`test` có `BONBON_SYNTHETIC_ONLY=true`.
- **VNPay Adapter v2.1.0**: đã kiểm thử tạo URL, ký/xác minh HMAC-SHA512, IPN codes qua integration test nội bộ.
- **VNPay Sandbox thật**: **chưa được kiểm thử trực tiếp** vì workspace hiện chưa có sandbox credentials (`VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`).
- **Production**: **chưa bật** (`validateEnv` chặn `VNPAY_ENV=production` khi `BONBON_SYNTHETIC_ONLY=true`).
