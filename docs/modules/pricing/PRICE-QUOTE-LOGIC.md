# Báo giá và snapshot

Theo BR09/DD03, số ngày thuê là hiệu hai ngày lịch tại Việt Nam. Khoảng nửa mở `[ngày nhận, ngày trả)`, thuộc 1–30 ngày của MVP. Backend dùng lại bộ kiểm tra ngày Prompt 06. Giá và tiền thuê là chuỗi VND nguyên trong JSON. Phép nhân dùng BigInt, giá và subtotal cần biểu diễn được bằng NUMERIC(20,0). Giới hạn này là kỹ thuật, không áp mức giá thị trường.

`PricingSnapshotService.capture(tx, input)` đọc danh mục xe đủ điều kiện, bản giá hiệu lực mới nhất, thời điểm DB và các phiên bản chính sách áp dụng. Bản snapshot gồm xe, Provider hoặc Business, ID và số phiên bản giá, giá ngày, thời điểm, ngày thuê, số ngày, subtotal, VND và ID/nội dung phiên bản chính sách. API công khai bỏ Provider/Business ID nội bộ. Endpoint quote mở transaction RepeatableRead để báo giá từ một snapshot dữ liệu nhất quán.

Booking sau này phải gọi capture trong transaction tạo yêu cầu, chọn mức cô lập phù hợp, xác minh lịch riêng và lưu snapshot đã trả cùng booking. Booking cũ dùng snapshot đã lưu. Hiện không có bảng booking hoặc bảng lưu báo giá. Báo giá mới đọc lại giá tại thời điểm truy vấn. Thay đổi giá hoặc chính sách không đổi phiên bản đã gắn trong snapshot cũ.
