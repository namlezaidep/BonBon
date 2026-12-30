# Bảo mật & RBAC (Prompt 11)

- **B1.30**: Chỉ **`FINANCE`** được quyền độc lập xác minh tài khoản ngân hàng, chuẩn bị, thực hiện, retry, đối soát payout và nhập lô sao kê. **`ADMIN`** không mặc định có quyền thực hiện manual payout (`403 Forbidden`).
- **`INTERNAL_CONTROL`**: chỉ xem báo cáo tổng quan, ledger, phí, payout và ghi chú kiểm soát; bị chặn `403` khỏi mọi thao tác ghi tài chính.
- Số tài khoản ngân hàng mã hóa AES-256-GCM tại rest, luôn che mờ khi trả API, không ghi vào log.
- Ledger, Fee Snapshot, Fee Adjustment, Payout Event đều bất biến ở tầng PostgreSQL.
