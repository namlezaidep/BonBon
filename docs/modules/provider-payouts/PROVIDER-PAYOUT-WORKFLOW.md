# Provider Payout Workflow

1. Kiểm tra đủ điều kiện: booking `COMPLETED`, có `platform_fee_snapshot`, payment `SUCCEEDED`, không còn dispute/exception chặn, có tài khoản ngân hàng chính đã `VERIFIED`, không trùng payout và `netAmount > 0`.
2. Công thức: `Provider Net Amount = Eligible Rental Amount - (Platform Fee - Fee Adjustments)` (không chứa `DEPOSIT`, không trừ phí chuyển khoản vì BonBon chịu theo B1.28).
3. Nếu chưa `COMPLETED`, payout chỉ ở trạng thái preview `WAITING_FOR_COMPLETION` và bị chặn thực thi.
4. Khi `FINANCE` thực hiện giải ngân (độc lập, không cần `ADMIN` đồng phê duyệt theo B1.30), hệ thống lưu `recipient_snapshot`, gọi `MockPayoutGateway`, ghi `provider_payout_attempt` và hạch toán sổ cái khi `SUCCEEDED`.
