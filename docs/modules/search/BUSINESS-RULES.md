# Quy tắc tìm xe

Xe phải APPROVED, PUBLISHED và READY, không có cờ trùng chưa giải quyết. Provider và phiên hồ sơ xác minh mới nhất đã duyệt và còn hiệu lực, tài khoản chủ còn hoạt động, B2C có chi nhánh hoạt động. Xe cần quyền khai thác còn hiệu lực đúng provider/chi nhánh, ảnh đại diện và giá hiện hành. API cũng kiểm tra các trường công khai bắt buộc trước khi đưa vào danh mục.

Danh mục dùng whitelist trường công khai. C2C hiện nhãn cá nhân đã xác minh. B2C hiện tên doanh nghiệp, không trả thông tin đại diện, hồ sơ, địa chỉ đăng ký hoặc tài khoản. Điểm nhận xe lấy đúng pickupLocation của xe. Ảnh công khai là ảnh PHOTO đang có trong hồ sơ; chứng từ luôn riêng tư. Giá hiển thị từ phiên bản có hiệu lực mới nhất. Tiền cọc giữ trạng thái chờ chính sách.

**ASSUMPTION**: lọc loại xe dùng trường `category`. Chưa có danh mục phân khúc thị trường hoặc địa giới riêng. Thêm ID hãng, phân khúc chuẩn hoặc tìm bán kính sẽ cần dữ liệu nguồn và mapping đã thống nhất. Không có điểm đánh giá để dùng cho sắp xếp.

Từ khóa chuẩn hoá khoảng trắng, không phân biệt hoa thường và dấu tiếng Việt. Mỗi từ khớp một phần tên xe hoặc điểm nhận. Bộ lọc hãng, dòng, loại xe, hộp số, nhiên liệu khớp chuỗi chuẩn hoá. Địa điểm khớp một phần điểm nhận. Giá lọc theo khoảng bao gồm hai biên; không áp dụng giới hạn giá kinh doanh mới.
