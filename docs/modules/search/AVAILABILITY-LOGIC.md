# Tra cứu khả dụng

Ngày `YYYY-MM-DD` được diễn giải tại đầu ngày theo giờ Việt Nam UTC+07, trả metadata `Asia/Ho_Chi_Minh`. Ngày kết thúc phải sau ngày bắt đầu. Khoảng tra cứu là `[start, end)`. Hai khoảng giao nhau khi `record.start < end && start < record.end`. Lịch trả đúng lúc một khoảng khác bắt đầu không chặn vì biên phải mở. Đây là độ phân giải theo ngày; Prompt 07 cần thống nhất thêm nếu nhận/trả theo giờ.

| Trạng thái nguồn sau commit | Kết quả đối chiếu |
|---|---|
| APPROVED_AWAITING_PAYMENT, CONFIRMED, IN_PROGRESS | Bản ghi chưa release và giao khoảng sẽ chặn. |
| REQUESTED, REJECTED, CANCELLED, EXPIRED, RETURNED_PENDING_SETTLEMENT, COMPLETED | Không chặn. |
| Thiếu nguồn lịch hoặc snapshot chưa đầy đủ | UNKNOWN nếu chưa thấy xung đột đã xác minh. |
| Trạng thái chưa được ánh xạ và có khoảng giữ giao nhau | UNKNOWN, trừ khi đã có xung đột được xác minh. |

Nguồn đọc theo lô `ScheduleReader.read(vehicleIds, window)`. Prompt 08 nối nguồn này với reservation và trạng thái Booking thực tế đã commit. Availability không suy ra EXPIRED chỉ từ đồng hồ; giữ lịch sẽ chặn tới khi giao dịch hết hạn thực sự nhả reservation. Trường hợp nguồn không đầy đủ vẫn trả UNKNOWN. Xem [cơ chế giữ lịch](../booking/AVAILABILITY-AND-HOLD.md).

Việc tra cứu không thay đổi database và chỉ phản ánh thời điểm đọc. Booking kiểm tra lại trong giao dịch và dùng constraint PostgreSQL khi tạo giữ lịch. Xem [state machine](../../06-STATE-MACHINES.md) và [ERD](../../13-DATABASE-ERD.md).
