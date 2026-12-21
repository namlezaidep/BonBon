# BonBon — Project Charter

**Version:** 0.1.0 · **Cập nhật:** 19/12/2026 · **Trạng thái:** DESIGN BASELINE — chờ các gate trong 10; không phải implementation/Production sign-off.

Nguồn: MP01 (Master Prompt 01, 19/12, tài liệu người dùng), P0 (8 báo cáo Phase 0), LEG-A/C/D/E (sổ quyết định 30/11), DD (quyết định ủy quyền ghi ở 03). Mọi chính sách chưa xác nhận được ghi ở 10.


## Mục đích
BonBon là marketplace chuyên thuê ô tô tự lái tại Việt Nam (VND), kết nối khách, cá nhân và doanh nghiệp cung cấp xe; BonBon vận hành, xác minh và quản lý luồng tài chính theo chính sách đã duyệt. Không mua/bán xe, không xe kèm tài xế trong MVP (phạm vi tự lái là CONFIRMED).
## Đầu ra
Khách tìm xe, xác minh CCCD/GPLX, yêu cầu đặt, thanh toán sau duyệt, nhận/trả xe, khiếu nại/đánh giá. Host và business quản lý xe, listing, giá ngày, lịch, booking, chứng từ/payout. Nhân viên vận hành xử lý hồ sơ và giao nhận theo phân công. FINANCE xử lý tiền tách nhiệm vụ. Admin quản trị và Internal Control giám sát độc lập.
## Stack và phạm vi
Next.js App Router, TypeScript, Tailwind/shadcn/ui; NestJS REST Modular Monolith; PostgreSQL/Prisma; Docker Compose, background jobs, structured logging; Redis chỉ khi cần; Unit, integration, API, Playwright. Không copy giao diện/thương hiệu dịch vụ khác. Không microservices. Legacy ShowroomXe không sửa/xóa; tạo thư mục BonBon riêng, chưa scaffold app, chưa cài dependency.
## Success metrics
1. 25 use cases có actor/precondition/flow/permission/data/audit/acceptance và trace.
2. Bảy role và chức vụ branch độc lập, kiểm scope phía server.
3. Chỉ một listing active/xe vật lý; reservation không overlap ở DB; cạnh tranh loser 409.
4. Approve-first, 30 phút UTC từ commit, checkout đủ rent+cọc; IPN không revive; không duplicate capture/refund/payout.
5. Deposit dispute 24/48/24/24 liên tục; notification/phone audit; Internal Control readonly.
6. Mọi gate tiền/KYC/legal/privacy có chủ trách nhiệm và bằng chứng, no production launch trước phê duyệt.
## Release gates
G0 catalog/audit; G1 nghiệp vụ và approval; G2 design, schema, OpenAPI + review; G3 init dev/test độc lập; G4 implementation slices; G5 data rehearsal, Sandbox/UAT; G6 Production riêng. Gate hiện tại: tài liệu G1/G2 để review, chưa code nghiệp vụ/production. Kết quả chỉ được đánh dấu đạt nếu có bằng chứng thực nghiệm.
## Bộ tài liệu
00–11: charter, audit, rules, register, permissions, flows, state machines, exceptions, security, finance, approvals, acceptance. 12–16: kiến trúc, DB/ERD, API, init plan, kiểm chứng. Design/ chứa schema SQL/Prisma và OpenAPI draft; evidence/ chứa catalog và kiểm tra hash.
