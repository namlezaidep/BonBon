# Báo cáo kiểm thử Search

Trước thay đổi, chạy lại baseline Prompt 02–05 trên BonBon và có 72/72 test đạt. Kiểm tra nền tảng dùng PostgreSQL local, không đọc dữ liệu thuê cũ.

| Kiểm tra | Kết quả cuối |
|---|---|
| Unit | 37/37 |
| Auth unit | 12/12 |
| Integration | 22/22 |
| Playwright | 8/8 |
| TypeScript, build NestJS và Next.js | Đạt |
| Prisma validate/generate | Đạt |
| Prisma migrate | Cả hai migration áp dụng trên bonbon_dev và bonbon_test |
| npm audit | 0 lỗ hổng |
| Lint | Dự án chưa cấu hình script lint |

Tổng cộng 79/79 test. Khi thêm ca xác minh hết hạn, fixture ban đầu cho ngày hết hạn trước ngày duyệt nên bị CHECK của PostgreSQL chặn. Đã sửa mốc duyệt giả lập theo thứ tự hợp lệ và chạy lại integration.

- Unit tra cứu kiểm tra múi giờ, ngày lịch không hợp lệ, trạng thái giữ lịch, release, biên nửa mở và thiếu nguồn.
- Integration chạy NestJS và PostgreSQL, kiểm tra tìm có/không dấu, lọc kết hợp, thứ tự giá, phân trang, giới hạn, provider không hợp lệ, cổng ảnh/tài liệu và đọc đồng thời.
- Playwright kiểm tra khách ẩn danh, tìm xe, lọc, nhảy sang chi tiết, gallery, nhập ngày, giữ bộ lọc khi quay lại, kết quả trống và lỗi khoảng ngày.
- Query dùng tham số Prisma an toàn, một câu lệnh danh sách và count đồng nhất, đọc lịch theo lô. Chỉ nhận limit đến 24. Không lấy dữ liệu cá nhân từ các truy vấn công khai.

## Hiệu năng cục bộ

Đo trực tiếp hai truy vấn bằng PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` trên database thử nghiệm với 1.200 xe giả lập trong transaction. Sau khi cập nhật thống kê kế hoạch, truy vấn danh sách mặc định mất khoảng 96 ms và tìm từ khóa, sắp xếp giá, trang 2 mất khoảng 221 ms. Cả hai trả 12 xe. Mẫu từ khóa có tổng đúng 1.200. Đã rollback dữ liệu thử và xác nhận còn 0 xe benchmark. Kết quả chỉ phản ánh mẫu tổng hợp và môi trường local. Truy vấn giá, chuỗi và tổng kết quả cần đo lại theo phân bố dữ liệu production.

## Rà soát mã và dữ liệu

Danh sách, chi tiết và ảnh cùng kiểm tra view quyền công khai. Đã thử chuỗi tìm như ký tự SQL, UUID của xe ngoài danh mục, lấy ảnh của xe khác và truy cập ảnh tài liệu. 319/319 tệp ShowroomXe khớp SHA-256 baseline.
