# Đề xuất phạm vi Prompt 15 — Kiểm thử end-to-end toàn hệ thống

Trạng thái: **đề xuất, chưa triển khai**.

## Mục tiêu

Chạy một chuyến thuê từ đăng ký tới đối soát tài chính **qua giao diện và API thật của BonBon**, không tạo tắt dữ liệu trong database giữa chừng. Hiện các test tạo sẵn dữ liệu cho từng đoạn, nên chưa có test nào nối toàn bộ. Chạy trên `bonbon_test`.

## Đã có thể kiểm thử

| Luồng | Test hiện có | Prompt 15 nối thêm |
|---|---|---|
| Đăng ký, xác minh, đăng nhập | `identity.spec.ts` | Dùng tài khoản này cho cả chuyến |
| Host và doanh nghiệp đăng ký, xét duyệt | `provider.spec.ts` | Nối sang đăng xe |
| Đăng xe, duyệt xe, giá, chính sách | `provider.spec.ts` | Nối sang tìm kiếm |
| Tìm xe, gửi yêu cầu, provider duyệt | `provider.spec.ts`, `search.spec.ts` | Nối sang thanh toán |
| Thanh toán tiền thuê và cọc | `payment.spec.ts` | Cổng giả lập |
| Hợp đồng, bàn giao, trả xe, hoàn thành | `rental-ops.spec.ts` | Kèm bằng chứng |
| Sự cố, bảo hiểm, khóa xe | `incident.spec.ts` | Sự cố giữa chuyến |
| Khấu trừ, khiếu nại, hoàn cọc | `refund-dispute.spec.ts` | Cổng giả lập |
| Phí nền tảng, payout, sổ cái, đối soát | `finance-payout.spec.ts` | Sau khi chuyến thật sự hoàn thành |

## Kịch bản đề xuất

1. C2C không sự cố: đăng ký tới payout, hoàn đủ cọc.
2. B2C hai chi nhánh: nhân viên đúng vị trí làm từng bước, chi nhánh khác không thấy.
3. Có hư hỏng: bằng chứng, khấu trừ, khiếu nại, hoàn phần cọc còn lại.
4. Sự cố nghiêm trọng giữa chuyến: khóa xe, chặn booking mới, mở khóa bởi STAFF.
5. Nhánh lỗi: thanh toán một phần, hết hạn, IPN lặp, payout chưa rõ kết quả.

Sau mỗi kịch bản, đối chiếu tổng tiền thu, cọc, khấu trừ, hoàn, phí và payout.

## Cần kiểm thử thêm

- Ô chọn tệp bằng chứng cho bàn giao, trả xe, khấu trừ trên web: API và BFF đã có, giao diện chưa có. Cần chốt có làm trong Prompt 15 không.
- HANDOVER_STAFF không mở được trang chi tiết chuyến (SEC29), nên kịch bản 2 sẽ vướng ở bước bàn giao.
- Hai người thao tác đồng thời trên trình duyệt; thời hạn 24 giờ khiếu nại và SLA cần cách điều khiển thời gian trong test.
- Ma trận quyền cho quản lý nhân viên, giá và chính sách.

## Chờ OWNER/LEGAL

| Luồng | Mục |
|---|---|
| Tỷ lệ phí nền tảng thật; test chỉ dùng tỷ lệ giả định | Chính sách phí đang chờ duyệt |
| Khấu trừ sau hoàn cọc, hai người duyệt, chạy lại refund, hạch toán cọc | AP18d, AP18f |
| Loại tệp bằng chứng | AP18a |
| Giữ tiền provider, booking tương lai của xe bị khóa | AP17e, AP17f |
| Mức bồi thường, bảo hiểm, trách nhiệm | AP17g, AP17h |
| Hiệu lực chữ ký điện tử | AP05c |

Prompt 15 kiểm tra hành vi hiện tại ở các điểm này và ghi rõ là tạm thời.

## Chưa thể kiểm thử

| Tích hợp | Tình trạng |
|---|---|
| VNPay thật hoặc sandbox | Adapter có test chữ ký, chưa có thông tin kết nối |
| Hoàn tiền và chuyển khoản ngân hàng thật | Chỉ có cổng giả lập |
| Email, SMS | Chỉ có hộp thư giả lập |
| Quét virus, lưu trữ đối tượng, hãng bảo hiểm | Chưa có |
| HTTPS, proxy, nhiều tiến trình API | Chưa có hạ tầng |

Kết quả với cổng giả lập không được báo cáo là tích hợp thật đã hoạt động.

## Điều kiện bắt đầu

Chủ dự án duyệt phạm vi này, quyết định có làm ô chọn tệp hay không, và trả lời AP18g (SEC29).
