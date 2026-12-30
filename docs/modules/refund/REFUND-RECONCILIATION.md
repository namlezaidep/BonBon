# Đối soát hoàn tiền (Refund Reconciliation)

- Console Finance `/finance/doi-soat-hoan-tien` và API `GET /api/v1/finance/refunds/reconciliation` hiển thị:
  - Tổng hợp số lượng refund theo trạng thái (`pendingReview`, `approved`, `requiresReconciliation`, `succeeded`, `failed`).
  - Danh sách payment `REFUND_REQUIRED` / `PARTIALLY_PAID` từ Prompt 09 kèm số tiền đã thu, số tiền đã hoàn/đã giữ và danh sách exception liên kết.
- Xử lý refund timeout (`REQUIRES_RECONCILIATION`) qua `POST /api/v1/finance/refunds/:id/reconcile` bắt buộc `reason` (8–500 ký tự), và `gatewayReference` khi đánh dấu `SUCCEEDED`. Ghi `refund_event` và `audit_event` bất biến.
