# State Machine Thanh toán

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> PENDING
  CREATED --> FAILED
  CREATED --> EXPIRED
  CREATED --> REQUIRES_RECONCILIATION
  PENDING --> PROCESSING
  PENDING --> SUCCEEDED: đủ cả tiền thuê & đặt cọc trước hạn
  PENDING --> FAILED
  PENDING --> EXPIRED: booking hết hạn 30 phút
  PENDING --> PARTIALLY_PAID: chỉ 1 khoản thành công
  PENDING --> REQUIRES_RECONCILIATION: timeout / sai số tiền / sai tiền tệ
  PENDING --> REFUND_REQUIRED: tiền về sau khi booking hết hạn
  PROCESSING --> SUCCEEDED
  PROCESSING --> FAILED
  PROCESSING --> EXPIRED
  PROCESSING --> PARTIALLY_PAID
  PROCESSING --> REQUIRES_RECONCILIATION
  PROCESSING --> REFUND_REQUIRED
  PARTIALLY_PAID --> REQUIRES_RECONCILIATION
  PARTIALLY_PAID --> REFUND_REQUIRED
  PARTIALLY_PAID --> SUCCEEDED
  REQUIRES_RECONCILIATION --> SUCCEEDED
  REQUIRES_RECONCILIATION --> FAILED
  REQUIRES_RECONCILIATION --> PARTIALLY_PAID
  REQUIRES_RECONCILIATION --> REFUND_REQUIRED
  REQUIRES_RECONCILIATION --> EXPIRED
  EXPIRED --> REQUIRES_RECONCILIATION: tiền về muộn
  EXPIRED --> REFUND_REQUIRED: tiền về muộn cần Finance xử lý
```

- `SUCCEEDED`, `FAILED` và `REFUND_REQUIRED` là trạng thái kết thúc trong phạm vi Prompt 09 (Refund Module thuộc Prompt 10).
- `EXPIRED` **không bao giờ** chuyển ngược về `SUCCEEDED` hay kéo `Booking` sang `CONFIRMED`.
- Chuyển trạng thái được bảo vệ kép tại `payment-state.ts` và trigger PostgreSQL `payment_scope_guard`.
- Trigger `booking_hold_state` chặn mọi lệnh chuyển `booking.status = 'CONFIRMED'` nếu thiếu bản ghi `payment` `SUCCEEDED` đủ tiền hoặc thiếu 1 trong 2 allocation `RENTAL_FEE`/`DEPOSIT` đã `SUCCEEDED`.
