# Workspace audit và nguồn chính thức

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


## Phạm vi
Root C:\Users\Nam\Downloads\ShowroomXe; dự án .NET bên trong ShowroomXe/ShowroomXe; root package chỉ là Playwright. Đã kiểm kê 85 Markdown legacy và lưu đường dẫn/title/hash ở evidence/legacy-doc-catalog.json. 319 tệp cũ (docs, source, DB + WAL/SHM, uploads, tests và root config; bỏ build/cache/log) được hash trước khi tạo tài liệu ở evidence/legacy-before.json. Việc đối chiếu nội dung tập trung vào các nguồn quyết định và audit quan trọng; không thay cho review từng dòng toàn bộ code hoặc dynamic test.
## Source precedence
| Nguồn | Vai trò |
|---|---|
| MP01 – Pasted text.txt (libfile_390144f3f4bc819188112e5604928d0a), mục IV/V/VII | Nguồn CONFIRMED mới nhất, ưu tiên tuyệt đối về quy tắc BonBon |
| Master Prompt migration – Pasted text(3).txt; docs/phase-0-migration/*.md (8) | định hướng + audit/PROPOSED, không tự xem proposal là phê duyệt |
| docs/PHASE-3.5-STEP-2.5-FINAL-OPEN-DECISIONS.md, đoạn đầu 30/11, A/C/D/E | A01–05 trực tiếp, A06/C/D/E delegated; chỉ phần thuê tương thích; phần phiếu lịch sử dưới details không hiệu lực |
| FINAL-CLOSURE-REPORT, BUSINESS-RULES-UPDATE-REPORT, BUSINESS-RULES-REVIEW, IMPLEMENTATION-PLAN | đối chiếu tiến độ và nguyên nhân lịch sử |
| docs/MASTER-EXECUTION/00–05, đặc biệt 05 Known Issues; PAYMENT-API-DOCUMENTATION, VNPAY-INTEGRATION, PAYMENT-DOMAIN, PAY test/architecture | bằng chứng lịch sử, gateway và rủi ro, không phải chính sách hiện hành |
| docs/audit, phase-3-handover, phase-3.1–3.4, PLAYWRIGHT, ui-ux | inventory, API, tests cũ, không phải rules mới |
Không tìm thấy tài liệu riêng có tên B1 xác nhận marketplace trong workspace/Library search. Các mục B1–B3 trong sổ cũ thuộc mua xe, không nhập. Nội dung chủ dự án gửi tại MP01 IV được dùng như quyết định chính thức; nếu có B1 khác, đối chiếu phiên bản trước khi thay đổi. Không lấy kết quả search không liên quan.
## Hệ thống cũ
ASP.NET Core 8, EF Core SQLite 8, JS web + WinForms, jwt/refresh, VNPay simulation và adapter. 13 controller gồm Auth/TaiKhoan/HangXe/Xe/DonThue/DonMua/ThayDoiDonThue/GiaoNhanXe/ThanhToan/SimulatedIpn/DoiSoat/LienHe/ThongKe. P0 đọc SQLite readonly ngày 19/12: 131 tài khoản (1 Admin), 9 hãng, 20 xe (13 ứng viên chưa bán có thể thuê, 7 đã bán), 49 ảnh phụ, 31 đơn thuê (28 thiếu snapshot giá), 71 đơn mua, 3 payment pending, 3 case và 3 event đối soát, 0 receipt, 287 refresh, 12 migration. quick_check ok/FK 0 tại lần đó. Không mở hoặc chạy lại DB cũ lần này, không coi thống kê là số cutover.
## Gaps và mâu thuẫn
| Phát hiện | Cách xử lý |
|---|---|
| approval và IPN lỗi race lịch sử; có legacy auto-approve | no revival/no pay-first; constraint DB + transaction; test race bắt buộc |
| A03 deadline từ commit, code UtcNow trước commit | giữ rule; thiết kế immutable marker + commit timestamp, gate proof |
| A04 unknown trạng thái | query hữu hạn, khóa phát thu trùng, reconciliation; không gia hạn deadline |
| 28 snapshot thiếu, 13 candidate chưa biết owner | quarantine; proof hoặc hai bên xác nhận; owner gate, không tạo host giả |
| B1–B7 mua/10% | REMOVE; giữ archive, không import mua |
| cọc thuê cũ 50%, hiện MP01 rent và security deposit cùng checkout | nghĩa vụ riêng, đủ 100% cả hai; số tiền theo policy phân khúc chưa duyệt |
| E05 một ngày làm việc | giữ SLA nội bộ reconciliation chung cũ; deposit dispute MP01 24/7 riêng; không lẫn timer |
| C01 branch staff vs C2C không có branch | platform Staff được phân công booking; business staff scope branch; admin exception audit |
| C06 phí trễ 60 phút / rounding | nội bộ estimate, chưa thu khi chưa thông qua policy |
| role Internal Control / executive không có trong 7 | permission profile chuyên biệt readonly / escalation, không thêm role thứ 8 mặc định; nhiệm vụ không kiêm tiền |
| Payout/refund chưa được merchant chứng minh | gate real merchant/contract/authority/legal; chỉ isolated mock fixtures |
| Sổ cũ single admin | provisioning nhiều actor, two-person refund, audit |
| P0 Git absent, docker/psql không có trong PATH khi kiểm | init riêng theo 15; chưa validate schema thật |
## Bằng chứng kiểm thử
P0 dựa báo cáo lịch sử 03/12 (Unit 126/126, integration 108/109, Playwright 49 pass + 1 skip PAY-03). Lượt khác khác số case. Không tuyên bố pass hôm nay; KNOWN: race/commit/merchant/Sandbox code 71, WinForms bypass legacy, no real refund. Phải chạy suite mới độc lập. Đánh giá legacy theo read-only, 17 báo cáo design mới không phải chứng nhận production.
