# Quy tắc Checkout

1. Khách hàng phải đăng nhập và là chủ sở hữu của Booking (`booking.customerId === actor.accountId`, nếu không trả `404`).
2. Booking phải ở trạng thái `APPROVED_AWAITING_PAYMENT`, `clockStatus === 'READY'`, còn trong cửa sổ `paymentExpiresAt` theo `clock_timestamp()` của PostgreSQL và có `booking_reservation` chưa giải phóng.
3. Backend chỉ đọc tiền thuê và tiền đặt cọc từ `booking_price_snapshot`. **Không** lấy giá mới nhất từ `vehicle_price` hay `rental_policy`.
4. DTO `CheckoutBookingDto` dùng `whitelist: true, forbidNonWhitelisted: true` — mọi request gửi kèm `amount`, `totalAmount`, `depositAmount`, `status` đều bị từ chối với HTTP `400`.
5. Nếu `depositAmount IS NULL` hoặc `depositPolicyVersionId IS NULL`, checkout bị khóa (`409 Conflict`) và màn hình preview hiển thị rõ `OWNER_APPROVAL_REQUIRED`. Không tự suy đoán số tiền cọc.
6. Mọi phép tính sử dụng số nguyên VND (`BigInt` / `numeric(20,0)`), không dùng số thực.
7. Trước khi tạo checkout, backend chạy `BookingClock.reconcileLocked` dưới cùng khóa xe (`vehicle` → `booking`) để tránh tạo giao dịch cho booking vừa quá hạn.
