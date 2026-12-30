# Rà soát hoàn tiền và khấu trừ cọc (AP18d)

Tái hiện trên `bonbon_test` với cọc 5.000.000 và tiền thuê 2.000.000. Không có thao tác nào trên `bonbon_dev`.

## Đang đúng

- Tạo refund với cùng khóa idempotency chỉ ra một bản ghi.
- Duyệt hoặc chạy cùng một refund ba lần đồng thời: một lần 201, hai lần 409, một lượt gọi cổng.
- Tổng refund không vượt tổng đã thu. Tổng khấu trừ không vượt tiền cọc.
- Payout chưa rõ kết quả không chạy lại được.

## Đã sửa

**SEC25.** Khi giải quyết khiếu nại, hệ thống tạo yêu cầu hoàn cọc mà không trừ phần cọc đã có yêu cầu hoàn. Đã hoàn 1.000.000, chốt khấu trừ 0 thì vẫn tạo thêm 5.000.000. Nay tạo 4.000.000. Yêu cầu vẫn chờ Finance duyệt.

## Cần OWNER quyết định, chưa đổi

| ID | Đã tái hiện | Câu hỏi |
|---|---|---|
| SEC22 | Hoàn hết cọc rồi vẫn đề xuất khấu trừ đủ 5.000.000 (201) | Có cho khấu trừ sau khi cọc đã hoàn không? Nếu có, thu từ đâu? |
| SEC22 | Sau khi hoàn đủ 5.000.000, vẫn tạo thêm được yêu cầu loại hoàn cọc 2.000.000, lấy vào tiền thuê | Giới hạn yêu cầu hoàn cọc theo tiền cọc còn giữ? |
| SEC23 | Một người FINANCE tạo, duyệt và chạy cùng một refund (đều 201) | Có bắt buộc hai người không, từ mức tiền nào? |
| SEC24 | Refund chưa rõ kết quả chạy lại được, tạo lượt gọi cổng thứ hai. Nếu lượt đầu thực ra đã thành công, khách nhận tiền hai lần | Bắt buộc đối soát trước khi chạy lại, như quy tắc payout B1.27–B1.29? |
| SEC28 | Chỉ phí nền tảng và payout ghi sổ cái. Thu tiền, giữ cọc, khấu trừ và hoàn tiền không ghi, nên số dư `DEPOSIT_LIABILITY` không phản ánh cọc đang giữ | Quy tắc hạch toán cho từng sự kiện |
| SEC28 | Đối soát refund thành `SUCCEEDED` không đóng ngoại lệ thanh toán liên quan, trong khi chạy thành công thì có | Có đóng tự động không? |

SEC24 cho phép chạy lại theo `docs/modules/refund/REFUND-STATE-MACHINE.md` và trigger của database, nên không tự đổi. Khuyến nghị: xử lý SEC24 trước khi nối cổng hoàn tiền thật.

## Payout: thấy khi đọc mã, chưa tái hiện

- Dùng lại khóa idempotency của payout cho một booking khác sẽ nhận về payout của booking cũ, thay vì báo lỗi.
- Số tiền payout không tự trừ phần tiền thuê đã hoàn nếu chưa có bút toán điều chỉnh phí. Cần OWNER xác nhận quy tắc.

Đưa vào kịch bản đối chiếu tiền của [Prompt 15](../implementation/PROMPT-15-SCOPE.md).
