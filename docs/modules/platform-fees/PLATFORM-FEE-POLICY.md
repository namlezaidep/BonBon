# Platform Fee Policy

- Đơn vị tỷ lệ: **basis points** (`fee_rate_bps` từ `0` đến `10000`, `100 bps = 1.00%`), không dùng số thực.
- C2C và B2C **bắt buộc** dùng cùng một tỷ lệ (`CHECK` constraint trên `applicable_provider_types = ARRAY['C2C','B2C']`).
- **Không tự chọn tỷ lệ phí production** (`OWNER_APPROVAL_REQUIRED`). Chỉ dữ liệu test cô lập mới được tạo policy thử nghiệm.
