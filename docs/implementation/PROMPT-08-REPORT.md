# Bàn giao Prompt 08

Đã đối chiếu Foundation, Auth, Provider, Vehicle, Search và Pricing đang chạy. Dùng lại PricingSnapshotService, phiên bản giá/chính sách, KYC phiên bản mới nhất và quyền Business/Branch. Baseline Prompt 02–07 có 83 test đạt.

Triển khai theo thứ tự schema và state machine, tạo/duyệt/từ chối/hủy yêu cầu, xác nhận đồng hồ commit, worker và lazy expiry, đồng bộ Availability, sau đó là giao diện Customer, Provider và giám sát STAFF. Chỉ có thông báo in-app. Database dùng Booking, BookingPriceSnapshot, BookingPolicySnapshot, ApprovalMarker, BookingReservation và BookingEvent, cùng AuditEvent đã có.

Migration `202612210007_booking_approve_first` tạo bảng và exclusion constraint GiST. Migration `202612210008_booking_integrity` củng cố trạng thái ban đầu, deadline READY và điều kiện reservation. Hai migration bổ sung đã áp dụng trên PostgreSQL `bonbon_dev` và `bonbon_test`.

OWNER_APPROVAL_REQUIRED giữ nguyên cho mức cọc theo phân khúc, phí hủy, trả trễ, phụ phí, mức phạt và hoàn tiền. LEGAL_REVIEW_REQUIRED giữ nguyên cho bảo hiểm, bồi thường và điều khoản pháp lý. AP09 có chứng cứ hiện hành trên PostgreSQL local cho trường hợp commit và cạnh tranh; chưa diễn tập khôi phục production hoặc đo thời hạn giữ bằng chứng sau restore. KYC thật, cổng thanh toán, bàn giao, trả xe và tài chính ngoài phạm vi.

Prompt 09 cần triển khai checkout cho cả khoản thuê và cọc, bằng chứng thanh toán đã kiểm tra và xác nhận thuê trong cùng khóa giao dịch với expiry. Trường hợp thanh toán muộn cần xử lý theo state machine, không hồi sinh booking đã hết hạn.

- [API](../modules/booking/API.md)
- [Quy trình và sequence](../modules/booking/BOOKING-WORKFLOW.md)
- [State machine](../modules/booking/STATE-MACHINE.md)
- [Kiểm thử](../modules/booking/TEST-REPORT.md)
