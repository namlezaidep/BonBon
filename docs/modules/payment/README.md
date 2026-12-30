# Payment Module BonBon

Module thanh toán xử lý checkout gộp tiền thuê xe và tiền đặt cọc sau khi nhà cung cấp duyệt yêu cầu thuê (`APPROVED_AWAITING_PAYMENT`). Hệ thống tách biệt rõ phân bổ `RENTAL_FEE` và `DEPOSIT` (B1.32–B1.33, tiền đặt cọc do BonBon giữ hộ, không phải doanh thu), xác minh giao dịch qua IPN phía máy chủ, chống tạo giao dịch trùng và hỗ trợ đối soát tài chính.

| Thành phần | Đường dẫn |
|---|---|
| Module API | `apps/api/src/payments/` |
| VNPay Adapter (v2.1.0) | `apps/api/src/payments/gateways/vnpay/` |
| Mock Gateway (chỉ local dev/test) | `apps/api/src/payments/gateways/mock/` |
| BFF Proxy | `apps/web/app/api/payments/[...path]/route.ts` |
| UI Khách hàng | `/yeu-cau-thue/[id]/thanh-toan`, `/thanh-toan/[paymentId]`, `/thanh-toan/ket-qua`, `/thanh-toan/mock/[attemptId]` |
| UI Finance / Staff | `/staff/thanh-toan` |

**Lưu ý môi trường**: Hiện chưa có thông tin merchant VNPay Sandbox thật; VNPay Adapter v2.1.0 đã kiểm thử chữ ký/IPN cục bộ qua test tích hợp, **chưa** xác minh trực tiếp với máy chủ VNPay Sandbox thật. Production bị khóa cứng khi `BONBON_SYNTHETIC_ONLY=true`.

- [Quy trình thanh toán](PAYMENT-WORKFLOW.md)
- [State machine](PAYMENT-STATE-MACHINE.md)
- [Quy tắc checkout](CHECKOUT-RULES.md)
- [Phân bổ tiền thuê & cọc](PAYMENT-ALLOCATION.md)
- [Tích hợp VNPay](VNPAY-INTEGRATION.md)
- [Bảo mật IPN](IPN-SECURITY.md)
- [Chống trùng lặp (Idempotency)](IDEMPOTENCY.md)
- [Đối soát & ngoại lệ](RECONCILIATION.md)
- [API Payment](PAYMENT-API.md)
- [Báo cáo kiểm thử](TEST-REPORT.md)
