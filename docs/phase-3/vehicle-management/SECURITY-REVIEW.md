# Rà soát bảo mật Vehicle Module

- API xác thực qua guard mặc định và truy vấn quyền DB. Mutations BFF kiểm tra origin và action header, chỉ chuyển tiếp endpoint được liệt kê.
- DTO chặn trường lạ. Giao dịch kiểm tra version, định danh, scope và vai trò xem xét. Dữ liệu cá nhân không đi vào audit log. Snapshot xét duyệt chi tiết giữ ở DB và dành cho STAFF.
- Chỉ cho tải JPEG, PNG, WebP tĩnh, tối đa 4 MiB/tệp trước và sau chuẩn hóa, tối đa 16 triệu pixel đầu vào. Tài liệu trả dạng attachment, có no-store và nosniff. Trang công khai chỉ lấy ảnh đại diện đã chuẩn hóa và projection công khai.
- Ràng buộc DB kiểm tra VIN và chặn sửa giá lịch sử. Frontend BFF giới hạn kích thước body. Tệp tĩnh được kiểm tra chữ ký, MIME, giải mã và mã hóa lại.
- Quét dependency xử lý GHSA-f763-mv98-7rv9 bằng pin MySQL driver bắc cầu trong Prisma CLI. BonBon triển khai với PostgreSQL. Dữ liệu chạy thử là dữ liệu giả lập.

Thời hạn lưu bản quét, yêu cầu pháp lý và quy trình production cần xem xét trong [OPEN-DECISIONS.md](OPEN-DECISIONS.md).
