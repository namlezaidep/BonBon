# Lịch sử giá xe

Tiếp tục dùng bảng `vehicle_price` từ Prompt 05. Mỗi dòng chứa xe, người ghi, phiên bản xe, giá nguyên và thời điểm hiệu lực. Thay đổi hiện có hiệu lực ngay; thời điểm ghi lấy từ cùng trường hiệu lực. VND là tiền tệ cố định của module. Migration thêm cột `change_reason` cho lần ghi mới, giữ lịch sử cũ.

Giao dịch cập nhật khóa hàng Vehicle, kiểm tra Provider/chi nhánh hiện hành, phiên bản hồ sơ và quyền riêng. Nếu hai yêu cầu dùng cùng version, chỉ một yêu cầu thành công. Giá trước lấy từ phiên bản liền trước. Audit ghi giá trước, giá mới, mã xe và người thực hiện. Trigger Prompt 05 chặn UPDATE và DELETE đối với dòng giá.

Lịch sử nội bộ ghi CURRENT cho bản hiện hành và SUPERSEDED cho bản cũ. Khách chỉ đọc giá có hiệu lực của xe công khai.
