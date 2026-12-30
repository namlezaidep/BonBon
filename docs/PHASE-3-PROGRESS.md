# Tiến độ Phase 3 BonBon

## Master Prompt 15

**PARTIALLY COMPLETE**: luồng C2C và B2C chạy trọn từ đăng ký đến giải ngân với cổng, mức cọc và tỷ lệ phí giả lập. Đã sửa 8 lỗi tích hợp. Sản phẩm thật vẫn khóa thanh toán cho đến khi AP02 được duyệt; nộp CCCD/GPLX chưa có (AP06, AP08, AP16). Unit 75/75, auth 12/12, integration 68/68, Playwright 25/25, build đạt. Không có migration. Cụm PostgreSQL gốc trong thư mục Temp bị hỏng, cần khôi phục `bonbon_dev`. [Báo cáo](implementation/PROMPT-15-REPORT.md).

## Master Prompt 14.1

**PARTIALLY COMPLETE**: phần kỹ thuật xong, còn chờ quyết định. SEC19, SEC25–SEC27 đã sửa; SEC14–SEC18, SEC20–SEC24, SEC28, SEC29 chờ OWNER, LEGAL hoặc hạ tầng. AP18a–AP18g chưa được duyệt. Unit 75/75, auth 12/12, integration 56/56, Playwright 17/17 khi chạy từng file và chạy gộp. Không có migration; `bonbon_dev` chỉ được đọc. [Báo cáo](implementation/PROMPT-14-REPORT.md) · [Phạm vi Prompt 15](implementation/PROMPT-15-SCOPE.md).

## Master Prompt 14

Rà soát và sửa bảo mật xong trong phạm vi cục bộ. SEC01 đã sửa cùng SEC02–SEC13; SEC14–SEC23 còn mở. Unit 75/75, auth 12/12, integration 51/51, Playwright 17/17 cả khi chạy từng file và chạy gộp. Không có migration. Chờ quyết định AP18a–AP18e và AP17b–AP17i. Xem [báo cáo Prompt 14](implementation/PROMPT-14-REPORT.md) và [tài liệu bảo mật](security/README.md).

## Master Prompt 13

Code và kiểm thử xong cho sự cố, an toàn xe, bảo hiểm. Unit 71/71, auth 12/12, integration 41/41, Playwright 15/15 khi chạy từng file; **chạy gộp cả bộ chưa đạt** do giới hạn đăng nhập của API. Migration `202612210013_incident_insurance` đã áp dụng trên `bonbon_dev` và `bonbon_test` (14/14): 11 bảng, 19 trigger, 117 constraint, 39 index. Smoke test trên `bonbon_dev`: trigger và constraint 7/7, API 13/13. Bằng chứng chỉ gồm ảnh và PDF. Còn mở: AP17b–AP17i và SEC01 (MIME upload của Prompt 10, 12). Xem [báo cáo Prompt 13](implementation/PROMPT-13-REPORT.md) và [tài liệu module](modules/incidents/README.md).

## Master Prompt 12

**Hoàn thành triển khai kỹ thuật Hợp đồng thuê xe, Bàn giao, Nhận lại & đối chiếu tình trạng, Hoàn thành chuyến thuê (`COMPLETED`) và tích hợp outbox tài chính Prompt 11** trên PostgreSQL 17 (`bonbon_dev`, `bonbon_test`). Build `shared`/`api`/`web` pass (38 routes), unit test 60/60, auth unit 12/12, integration test 32/32 (`bonbon_test`), Playwright E2E `rental-ops.spec.ts` 1/1, `finance-payout.spec.ts` 1/1, `payment.spec.ts` 2/2 pass. Hiệu lực chữ ký điện tử (`AP05c`) giữ `LEGAL_REVIEW_REQUIRED`; tỷ lệ phí nền tảng/phí trả trễ giữ `OWNER_APPROVAL_REQUIRED`. Xem [báo cáo Prompt 12](implementation/PROMPT-12-REPORT.md).

## Master Prompt 11

**Hoàn thành triển khai kỹ thuật Platform Fee, Provider Bank Account & Payout, Double-Entry Finance Ledger và Reconciliation** trên PostgreSQL 17 (`bonbon_dev`, `bonbon_test`). Unit test 56/56, auth unit 12/12, integration test 29/29, Playwright E2E `finance-payout.spec.ts` 1/1 pass. Sự kiện hoàn thành chuyến thuê (`COMPLETED`) chờ Prompt 12; tỷ lệ Platform Fee và dịch vụ chuyển khoản ngân hàng thật giữ `OWNER_APPROVAL_REQUIRED` / `LEGAL_REVIEW_REQUIRED`. Xem [báo cáo Prompt 11](implementation/PROMPT-11-REPORT.md).

## Master Prompt 10

**Hoàn thành triển khai kỹ thuật Refund, Deposit Deduction, Customer Dispute, SLA 3 cấp 24/7, Internal Control và Notification/Phone Fallback B1.54–B1.65** trên PostgreSQL 17 (`bonbon_dev`, `bonbon_test`). Unit test 53/53, auth unit 12/12, integration test 28/28, Playwright E2E `refund-dispute.spec.ts` 1/1 và `payment.spec.ts` 2/2 pass. Refund thật qua VNPay chưa bật; chính sách tài chính/pháp lý giữ `OWNER_APPROVAL_REQUIRED` / `LEGAL_REVIEW_REQUIRED`. Xem [báo cáo Prompt 10](implementation/PROMPT-10-REPORT.md).

## Master Prompt 09

**Hoàn thành triển khai Payment Module cục bộ với Mock Gateway và VNPay Adapter v2.1.0** trên PostgreSQL 17 (`bonbon_dev`, `bonbon_test`). Củng cố `approved_at`/`payment_expires_at` ghi trực tiếp trong transaction duyệt booking. Unit test 49/49, auth unit 12/12, integration test 26/26, Playwright E2E `payment.spec.ts` 2/2 và `provider.spec.ts` 3/3 pass. Chưa kiểm chứng với VNPay Sandbox thật (thiếu credentials) và production bị khóa. Xem [báo cáo Prompt 09](implementation/PROMPT-09-REPORT.md).

## Master Prompt 08

Hoàn thành Booking approve-first, snapshot giá/chính sách bất biến, GiST exclusion chống trùng lịch, worker hết hạn 30 phút và màn hình Customer/Provider/STAFF. Xem [báo cáo Prompt 08](implementation/PROMPT-08-REPORT.md).

## Master Prompt 07

Hoàn thành Pricing & Rental Policies với phiên bản chính sách bất biến, báo giá VND nguyên và xét duyệt STAFF/ADMIN. Xem [báo cáo Prompt 07](implementation/PROMPT-07-REPORT.md).

## Master Prompt 06

Hoàn thành Search công khai, chi tiết xe và adapter lịch thuê theo lô. Xem [báo cáo Prompt 06](implementation/PROMPT-06-REPORT.md).

## Master Prompt 05

Đăng xe C2C/B2C, duyệt STAFF, ảnh và chứng từ, giá có lịch sử, listing và chống trùng VIN đã được triển khai. Adapter điều chuyển mặc định trả UNKNOWN cho đến khi Prompt 07 xác minh cam kết. Xem [bàn giao Vehicle Module](phase-3/vehicle-management/IMPLEMENTATION-REPORT.md).

## Master Prompt 04

**Hoàn thành module Quản lý Nhà cung cấp (C2C Host + B2C Business + Branch + Employee + Ownership/Transfer Foundation)** trên môi trường local synthetic với PostgreSQL 17. Xem đầy đủ tài liệu tại [docs/phase-3/provider-management/](phase-3/provider-management/IMPLEMENTATION-REPORT.md).

- C2C Host: đăng ký trên tài khoản hiện có, xác minh có phiên bản (B1.5), đính kèm metadata tài liệu, chống tự duyệt (API + DB trigger), hàng đợi xét duyệt `STAFF`.
- B2C Business: đăng ký, cổng xác minh trước khi vận hành, quản lý chi nhánh (soft deactivate, B1.10), quản lý nhân viên & lời mời bảo mật (token SHA-256), phân quyền theo ngữ cảnh 5 chức danh cố định (B1.9, B1.11, B1.12), bảo vệ `OWNER` cuối cùng, thu hồi tức thời.
- Nền tảng B1.13/B1.14/B1.15/B1.18: bằng chứng quyền sở hữu/khai thác, liên kết đơn vị vận hành duy nhất theo VIN/vehicle_ref, và hợp đồng chuyển xe `BranchTransferContractService` sẵn sàng cho Prompt 05 (Vehicle Management).

## Master Prompt 03

**Hoàn thành phạm vi module xác thực local với provider giả lập.** Lần chạy cuối có 54 test pass, build thành công và migration đã chạy trên hai database BonBon. Việc xác minh Docker runtime của Foundation vẫn mở.

Tái kiểm tra Foundation cho thấy PostgreSQL native, Prisma, NestJS, Next.js, Git và bộ test chạy được. Compose CLI xác thực cấu hình. Docker Engine vẫn thiếu trên máy hiện tại. B1.1–B1.4 là nguồn xác nhận trực tiếp từ Prompt 03, bổ sung phần nguồn còn thiếu của AP14. Các quy tắc B1.5–B1.64 ngoài phạm vi được cấp vẫn chờ nguồn.

| Hạng mục | Phạm vi triển khai |
|---|---|
| Identity và Auth | Đăng ký, thêm/xác minh liên hệ, login, JWT, refresh, logout, reset và đổi mật khẩu trong môi trường giả lập. |
| RBAC | Guard mặc định, quyền DB, contextual provider/branch, cấp role nội bộ với cổng thử giới hạn. |
| Web | Các màn hình xác thực tiếng Việt, profile, trạng thái truy cập và BFF cookie. |
| DB | Migration `202612210001_identity_auth` bổ sung challenge và mô hình lịch sử review giấy tờ, giữ dữ liệu Foundation. |
| Gate | KYC thật, MFA và provisioning production, gửi email/SMS thật, tenant nghiệp vụ, xe, booking và thanh toán giữ ngoài phạm vi. |

Xem [Auth](modules/AUTH-MODULE.md), [User](modules/USER-MODULE.md), [RBAC](modules/RBAC-MODULE.md), [rà soát bảo mật](security/AUTH-SECURITY-REVIEW.md) và [báo cáo test](testing/AUTH-TEST-REPORT.md).
