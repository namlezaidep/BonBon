# Refund State Machine

- `REQUESTED` → `PENDING_REVIEW` | `APPROVED` | `REJECTED` | `CANCELLED`
- `PENDING_REVIEW` → `APPROVED` | `REJECTED` | `CANCELLED`
- `APPROVED` → `PROCESSING` | `CANCELLED` | `FAILED` | `REQUIRES_RECONCILIATION`
- `PROCESSING` → `SUCCEEDED` | `FAILED` | `REQUIRES_RECONCILIATION`
- `REQUIRES_RECONCILIATION` → `SUCCEEDED` | `FAILED` | `PROCESSING`
- `SUCCEEDED`, `FAILED`, `REJECTED`, `CANCELLED` là trạng thái kết thúc.

Bảo vệ kép ở `refund-state.ts` và trigger PostgreSQL `refund_scope_guard`. Trạng thái `SUCCEEDED` bắt buộc có `gateway_reference` và `completed_at` (`CHECK` constraint).
