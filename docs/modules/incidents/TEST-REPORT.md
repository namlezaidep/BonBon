# Kết quả kiểm thử Prompt 13

Ngày 24/12/2026, trên `bonbon_test` (PostgreSQL 17). Không chạy trên `bonbon_dev`.

| Bộ | Kết quả |
|---|---|
| Unit | 71/71, trong đó sự cố 11 |
| Auth unit | 12/12 |
| PostgreSQL integration | 41/41, trong đó sự cố 9 |
| Playwright | 15/15 khi chạy từng file spec; sự cố 2 test, đủ 12 kịch bản |
| Build shared, api, web | Đạt |

## Playwright chạy cả bộ một lần: KHÔNG đạt
- `npm run test:e2e` với 6 worker: 6 đạt, 9 lỗi. Với 1 worker: 8 đạt, 7 lỗi.
- Nguyên nhân: các spec cùng IP vượt giới hạn 20 đăng ký và 25 đăng nhập mỗi phút (HTTP 429); chạy 6 worker còn quá 5 giây khi Next biên dịch lần đầu.
- Không nới giới hạn của API. Chạy từng file để mỗi lần có tiến trình API mới: `npx playwright test tests/e2e/<tên>.spec.ts --workers=1`.
- Chưa đo bộ E2E trước Prompt 13, nên không biết trước đó chạy gộp có đạt không. Spec sự cố có thêm lượt đăng nhập.
- `refund-dispute.spec.ts` lỗi do hàng chờ tài chính còn khoản hoàn cùng số tiền từ lần chạy trước. Đã giới hạn spec vào đúng booking của nó, giữ các kiểm tra; chạy lại đạt.

## Lưu ý chạy
- `incident.spec.ts` chỉ chạy trên `bonbon_test`.
- `next build` lỗi nếu shell đã nạp `NODE_ENV=development` từ `.env`.

## Chưa kiểm thử
Tải cao, quét virus, khôi phục backup vào server thật, thiết bị di động thật, gửi email thật.
