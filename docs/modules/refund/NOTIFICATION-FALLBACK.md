# Notification & Phone Fallback (B1.54–B1.65)

- Kênh `IN_APP` và `EMAIL` lưu và theo dõi độc lập trong `notification_delivery`. Lỗi `EMAIL` không bao giờ làm hỏng `IN_APP`.
- Retry Email (`notification-policy.ts`): 1 lần gửi ban đầu + 3 lần retry tại `+5`, `+10`, `+15` phút (tổng 4 lần). Quá 4 lần đánh dấu `FAILED` và gắn `staff_alerted_at`.
- Retry thủ công chỉ gửi đến email đã xác minh hiện tại, bắt buộc ghi `reason` và audit log.
- **Phone Call Fallback (B1.63–B1.65)**: tái sử dụng `phoneCallGate()` từ `@bonbon/shared` — chỉ gọi số điện thoại đã xác minh hiện tại, tối đa **3 lần / 24 giờ**, khoảng cách tối thiểu **2 giờ**, dừng ngay khi `REACHED`, hết lượt báo `UNREACHABLE`. Ghi log bất biến tại `phone_contact_attempt`. Không dừng hoặc kéo dài SLA tranh chấp.
