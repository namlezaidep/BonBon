# Refund Gateway

- Hiện triển khai `MockRefundGateway` (`apps/api/src/refunds/mock-refund.gateway.ts`), chỉ bật khi `BONBON_SYNTHETIC_ONLY=true` và `NODE_ENV` là `development`/`test`.
- Hỗ trợ mô phỏng `SUCCEED`, `FAIL`, `TIMEOUT` (chuyển `REQUIRES_RECONCILIATION`).
- Tích hợp hoàn tiền thật qua VNPay Refund API **chưa bật** do chưa có merchant credentials và chưa có phê duyệt production.
- Không lưu secrets, payload request/response đều lọc qua `sanitizePayload()`.
