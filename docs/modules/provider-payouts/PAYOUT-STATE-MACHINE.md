# Payout State Machine

- `WAITING_FOR_COMPLETION` → `PENDING_RECONCILIATION` | `READY` | `ON_HOLD` | `CANCELLED`
- `PENDING_RECONCILIATION` → `READY` | `ON_HOLD` | `MANUAL_REVIEW_REQUIRED` | `CANCELLED`
- `ON_HOLD` → `READY` | `PENDING_RECONCILIATION` | `MANUAL_REVIEW_REQUIRED` | `CANCELLED`
- `READY` → `PROCESSING` | `ON_HOLD` | `CANCELLED` | `MANUAL_REVIEW_REQUIRED`
- `PROCESSING` → `SUCCEEDED` | `FAILED` | `UNKNOWN`
- `FAILED` → `PROCESSING` | `MANUAL_REVIEW_REQUIRED` | `CANCELLED`
- `UNKNOWN` → `SUCCEEDED` | `FAILED` | `MANUAL_REVIEW_REQUIRED`
- `MANUAL_REVIEW_REQUIRED` → `PROCESSING` | `SUCCEEDED` | `FAILED` | `ON_HOLD` | `CANCELLED`
- `SUCCEEDED` và `CANCELLED` là trạng thái kết thúc.

Bảo vệ kép ở `payout-state.ts` và trigger `provider_payout_scope_guard`.

## Quy tắc bổ sung (Prompt 15)

- Gọi `prepare` lại khi lệnh đang `WAITING_FOR_COMPLETION`, `PENDING_RECONCILIATION` hoặc `ON_HOLD` sẽ xét lại điều kiện. Số tiền đổi thì lệnh cũ thành `CANCELLED` và có lệnh mới. Từ `READY` trở đi trả 409.
- `execute` kiểm tra lại khiếu nại và ngoại lệ thanh toán. Nếu bị chặn, lệnh `READY` chuyển sang `ON_HOLD` và API trả 409.
- Lệnh `MANUAL_REVIEW_REQUIRED` có lần chuyển gần nhất chưa rõ kết quả chỉ được gửi lại sau `MARK_FAILED`.
