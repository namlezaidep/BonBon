# Kết quả kiểm thử bảo mật

## Prompt 14.1 (24/12/2026)

Integration và Playwright chạy trên `bonbon_test`.

| Bộ test | PASS | FAIL | SKIP | BLOCKED |
|---|---|---|---|---|
| Unit | 75 | 0 | 0 | 0 |
| Auth unit | 12 | 0 | 0 | 0 |
| Integration | 56 | 0 | 0 | 0 |
| Playwright từng file (10 file) | 17 | 0 | 0 | 0 |
| Playwright chạy gộp | 17 | 0 | 0 | 0 |

Build shared, API, web: PASS. Một trong 56 integration test là ma trận C2C, một là ma trận B2C; tổng 1.978 phép kiểm tra vai trò.

CSP được kiểm tra thêm trên bản build production chạy cục bộ: 6 trang, mọi script có nonce, không có lỗi CSP.

**Không có test tự động:** cảnh báo thiếu `BANK_ENCRYPTION_KEY`; giới hạn 100.000 định danh của bảng đếm đăng nhập; SEC14; rủi ro SEC22–SEC24 (chỉ tái hiện bằng script tạm, vì chưa có quy tắc được duyệt để khẳng định).

## Prompt 14

Chạy ngày 24/12/2026 trên `bonbon_test` (đã xác minh tên database trước khi chạy).

| Bộ test | Kết quả |
|---|---|
| Unit | PASS 75/75 |
| Auth unit | PASS 12/12 |
| Integration | PASS 51/51 |
| Build shared, API, web | PASS |
| Playwright từng file | PASS 17/17: security 2, foundation 1, identity 3, incident 2, payment 2, provider 3, refund-dispute 1, rental-ops 1, finance-payout 1, search 1 |
| Playwright chạy gộp | PASS 17/17 trong một lần chạy (3,9 phút) |

Không có test SKIP hoặc BLOCKED.

## Vì sao trước đây chạy gộp bị trượt

Mọi file dùng chung một API và một IP nên vượt 25 lần đăng nhập/phút. Cách sửa nằm ở test: `tests/e2e/auth-budget.ts` chờ đến lượt trước mỗi lần đăng nhập hoặc đăng ký, `playwright.config.ts` dùng một worker, và thời gian chờ mặc định dài hơn vì máy chủ dev biên dịch trang ở lần mở đầu. Giới hạn của API không đổi.

## Phạm vi chưa kiểm thử

- Quét virus, HTTPS, HSTS, proxy, tải lớn, nhiều tiến trình API.
- Cổng thanh toán và ngân hàng thật.
- SEC11 chỉ được xác minh bằng đọc mã.
