# Báo cáo Prompt 15 — Tích hợp toàn hệ thống (30/12/2026)

Trạng thái: **PARTIALLY COMPLETE**. Luồng C2C và B2C chạy trọn từ đăng ký đến giải ngân trong môi trường giả lập. Sản phẩm thật vẫn dừng ở bước thanh toán vì chưa có mức tiền cọc được duyệt (AP02). Chưa commit.

## A. Module đã kiểm tra

| Nhóm | Trước Prompt 15 | Sau Prompt 15 |
|---|---|---|
| Tài khoản, provider, chi nhánh, xe, duyệt, tìm kiếm | Đã nối tới bước duyệt booking | Nối tiếp tới giải ngân |
| Booking → thanh toán | **Đứt**: booking tạo qua API không có tiền cọc nên checkout luôn trả 409 | Có điểm nối cho chính sách cọc; mặc định vẫn khóa (AP02) |
| Hợp đồng, bàn giao, trả xe | Đã nối | Thêm ô tải ảnh trên web |
| Khấu trừ, khiếu nại, hoàn tiền | API đủ; web thiếu bước tải bằng chứng, gửi duyệt, tạo yêu cầu hoàn | Đã có trên web |
| Phí, giải ngân, sổ cái | API đủ; web thiếu chuẩn bị và đối soát giải ngân | Đã có trên web |
| Nộp và duyệt CCCD, GPLX | Chưa có API và màn hình | Không đổi (AP06, AP08, AP16) |

## B. Kịch bản E2E

Chạy trên trình duyệt, API thật và PostgreSQL thật (`bonbon_test`).

| Kịch bản | File | Kết quả |
|---|---|---|
| A. C2C từ đăng ký (host bằng email, khách bằng số điện thoại) tới hoàn cọc và giải ngân | `system-c2c.spec.ts` | 1/1 đạt |
| B. B2C hai chi nhánh, nhân viên, điều chuyển xe, tới giải ngân | `system-b2c.spec.ts` | 1/1 đạt |
| C. Tranh lịch, từ chối, hết hạn thật, tiền về muộn, callback lặp/giả/sai tiền, trả một phần, hoàn tiền và giải ngân không rõ kết quả | `system-failures.spec.ts` | 4/4 đạt |
| D. Sự cố, bằng chứng, khấu trừ, khiếu nại, chuyển cấp SLA, hoàn phần cọc còn lại | `system-dispute.spec.ts` | 1/1 đạt |
| E. IDOR, sai chi nhánh, Internal Control, yêu cầu gửi trùng, đăng xuất | `system-security.spec.ts` | 1/1 đạt |

Tệp giả mạo được kiểm tra ở `security.spec.ts` có sẵn.

**Phần dùng dữ liệu tạo sẵn, không đi qua giao diện:**

- Kết quả duyệt CCCD/GPLX được ghi thẳng vào database test.
- Tiền cọc 5.000.000 và phí 10% là số giả lập, chỉ tồn tại trong test.
- Tài khoản STAFF, FINANCE, ADMIN, Internal Control do fixture cấp quyền.
- Kịch bản C tạo sẵn vài booking chờ thanh toán. Test hết hạn đặt cửa sổ còn 40 giây, sau đó worker thật xử lý.
- Kịch bản D lùi hạn SLA trong database, sau đó worker thật chuyển cấp. Phần bàn giao và hoàn thành chuyến gọi API.

## C. Tích hợp API và giao diện

- Điểm nối mới `DEPOSIT_POLICY` (`apps/api/src/pricing/deposit-policy.ts`). Bản mặc định không trả mức cọc nào. Khi AP02 được duyệt chỉ cần thay bản này.
- Playwright chạy API qua `tests/e2e/api-server.cjs`: ứng dụng thật, chỉ thay mức cọc cho xe mang tên mẫu dành riêng. Server này từ chối chạy ngoài `bonbon_test`.
- Web chỉ gọi API đã có, không thêm endpoint: bằng chứng và gửi duyệt khấu trừ; bằng chứng bàn giao, trả xe; tạo và đối soát hoàn tiền; chuẩn bị, kiểm tra lại và đối soát giải ngân; nhãn "Đã trả xe, chờ kiểm tra"; tiền cọc đã chốt trong booking.

## D. Nhất quán dữ liệu

- Hai yêu cầu trùng lịch được duyệt cùng lúc: một thành công, một nhận 409, còn đúng một lịch giữ.
- Kịch bản A và B: thu 7.000.000, hoàn cọc 5.000.000, phí 200.000, giải ngân 1.800.000. Bút toán của mỗi booking cân bằng, số phải trả provider về 0.
- Checkout, hoàn tiền, giải ngân gửi song song: mỗi loại chỉ thực hiện một lần.
- Sổ cái chỉ ghi phí và giải ngân. Tiền thu, cọc, khấu trừ và hoàn tiền chưa có bút toán (SEC28, AP18f), nên chưa thể đối soát cọc bằng sổ cái.

## E. Bảo mật và phân quyền

- Khách khác không đọc được booking, thanh toán và hồ sơ chuyến. Provider khác và nhân viên chi nhánh khác không đọc hoặc sửa được xe, không lập được hợp đồng.
- ADMIN, STAFF, Internal Control không chuẩn bị được giải ngân. Internal Control không ghi được dữ liệu tài chính.
- ADMIN vẫn được duyệt và thực hiện **hoàn tiền** theo `docs/modules/refund/REFUND-WORKFLOW.md`. Điều này lệch với yêu cầu "ADMIN không vượt FINANCE" của Prompt 15. Tôi giữ nguyên và ghi thành AP19a.

## F. Lỗi đã sửa

Lỗi 1–7 đều được tái hiện trên bản build cũ trước khi sửa. Test hồi quy: `apps/api/test/system-integration.test.cjs`.

| # | Lỗi | Cách sửa |
|---|---|---|
| 1 | Chuyển được xe sang chi nhánh khác khi xe đã trả nhưng chưa kiểm tra | Tính `RETURN_PENDING_INSPECTION` là booking đang mở |
| 2 | Chuẩn bị giải ngân quá sớm làm lệnh kẹt vĩnh viễn | Chuẩn bị lại sẽ xét lại điều kiện; nếu số tiền đổi thì hủy lệnh cũ, tạo lệnh mới |
| 3 | Dùng lại khóa chống trùng cho booking khác thì nhận về lệnh giải ngân của booking cũ | Trả 409 |
| 4 | Giải ngân xác nhận qua đối soát không ghi phí chuyển khoản | Dùng chung một bộ bút toán |
| 5 | Lệnh chưa rõ kết quả, sau khi chuyển sang xem xét thủ công, có thể bị gửi tiền lần hai | Phải xác nhận tiền chưa chuyển rồi mới gửi lại |
| 6 | Khiếu nại mở sau khi lệnh đã sẵn sàng không chặn việc chuyển tiền | Kiểm tra lại lúc thực hiện, chuyển lệnh sang tạm giữ |
| 7 | Cổng báo kết quả cho giao dịch đã đóng hoặc đã trả một phần thì API lỗi 500 và mất dấu khoản tiền | Ghi ngoại lệ chờ hoàn tiền, không xác nhận booking |
| 8 | Hoàn thành chuyến bị đánh dấu đã đồng bộ giải ngân dù lệnh đang bị chặn (tìm thấy khi đọc mã, có test sau khi sửa) | Chỉ đánh dấu khi lệnh sẵn sàng |

## G. Còn tồn tại

- Hoàn tiền thuê sau hoàn thành: số giải ngân lớn hơn số phải trả trong sổ cái (1.880.000 so với 1.840.000 trong test có sẵn). Bên nào chịu phần hoàn là quyết định AP04d, AP18f.
- Khi giải quyết khiếu nại, nếu tạo yêu cầu hoàn cọc thất bại thì hệ thống không báo lỗi. Finance phải tự tạo yêu cầu.
- HANDOVER_STAFF không mở được chi tiết chuyến (SEC29, AP18g).
- SEC14–SEC18, SEC20–SEC24, SEC28 giữ nguyên trạng thái.

## H. Kiểm thử

| Bộ test | Trước khi sửa | Sau khi sửa |
|---|---|---|
| Unit | 75/75 | 75/75 |
| Auth unit | 12/12 | 12/12 |
| Integration | 56/56 | 68/68 |
| Playwright | 17/17 | 25/25 (chạy gộp) |
| Build shared, API, web | API đạt; web chưa chạy | Đạt |

Không bỏ qua test nào. Test cũ không bị sửa, chỉ mở rộng fixture dùng chung và cấu hình Playwright.

## I. Migration và database

- Không có migration mới, không đổi schema.
- **Cụm PostgreSQL gốc đang hỏng.** Thư mục `%TEMP%\BonBon-MP02-Embedded-PG\cluster` mất nhiều file hệ thống từ khoảng 14:54 ngày 29/12, nhiều khả năng do Windows dọn thư mục Temp. Tôi không khởi động hay sửa cụm này.
- Đã sao chép nguyên trạng cụm hỏng sang `C:\Users\Nam\BonBon-Backups\2026-12-30-damaged-cluster-copy\`.
- Mọi test ở trên chạy trên cụm PostgreSQL 17.12 tạm, chỉ có `bonbon_test` mới (14 migration có sẵn và seed). `bonbon_dev` không được đọc hoặc ghi.
- Bản sao lưu sạch gần nhất: `C:\Users\Nam\BonBon-Backups\2026-12-24-pre-prompt-13\`, trước migration 13.

## J. Git

Nhánh `main`, HEAD `adc83a32c892cc85d855f64eff3111244d260b95`, không commit. Trước khi bắt đầu đã có 144 mục chưa commit, tất cả được giữ nguyên.

- **Mới:** `apps/api/src/pricing/deposit-policy.ts`, `apps/api/test/{system-integration.test,synthetic-deposit}.cjs`, `tests/e2e/{api-server.cjs,system-flow.ts,system-c2c.spec.ts,system-b2c.spec.ts,system-failures.spec.ts,system-dispute.spec.ts,system-security.spec.ts}`, báo cáo này.
- **Sửa API:** `pricing.module.ts`, `bookings.service.ts`, `booking-schedule.module.ts`, `payment-webhook.service.ts`, `provider-payouts.service.ts`, `rentals.service.ts`.
- **Sửa web:** `aftercare-portal.tsx`, `booking-portal.tsx`, `finance-portal.tsx`, `payment-portal.tsx`, `rental-ops-portal.tsx`.
- **Sửa test và tài liệu:** `incident-fixture.cjs`, `playwright.config.ts`, `README.md`, `PAYOUT-STATE-MACHINE.md`, ba sổ theo dõi trong `docs/`.

## K. Bị chặn

| Loại | Mục |
|---|---|
| OWNER | AP02 mức cọc (chặn mọi thanh toán thật), AP01 tỷ lệ phí, AP04a–d, AP18a–g, AP19a |
| LEGAL | AP03, AP05a–c, AP06, AP08, AP16 (giấy tờ định danh), AP17b–i |
| Bên ngoài | VNPay sandbox/production, chuyển khoản và hoàn tiền thật, email/SMS thật, hãng bảo hiểm, quét virus |

Kết quả với cổng giả lập không chứng minh tích hợp thật hoạt động.

## L. Đề xuất Prompt 16

1. Chốt AP02 và AP01, rồi cài bảng cọc được duyệt vào `DEPOSIT_POLICY`.
2. Chốt AP06, AP08, AP16, rồi làm luồng nộp và duyệt CCCD/GPLX.
3. Chốt AP18f, rồi ghi sổ cái cho tiền thu, cọc, khấu trừ và hoàn tiền.
4. Chuyển PostgreSQL ra khỏi thư mục Temp, có sao lưu định kỳ và thử khôi phục.
