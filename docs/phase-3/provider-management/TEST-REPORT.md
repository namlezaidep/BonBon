# Báo cáo Kiểm thử — Master Prompt 04 (Provider Management)

**Ngày:** 21/12/2026 · **Môi trường:** Node 24.16.0, NestJS 11, Prisma 7.10.1, Next.js 16.5.3, PostgreSQL 17 (loopback `127.0.0.1:55432`), Playwright Chromium.

## 1. Kết quả tổng hợp

| Bộ kiểm thử | Lệnh chạy | Pass | Fail | Skip |
|---|---|---:|---:|---:|
| Unit (Design + Foundation + Shared + Provider) | `npm test` | 29 | 0 | 0 |
| Auth Unit | `npm run test:auth:unit` | 12 | 0 | 0 |
| Integration (PostgreSQL `bonbon_test`) | `npm run test:integration` | 20 | 0 | 0 |
| E2E Playwright (Chromium, Next BFF, API, `bonbon_dev`) | `npm run test:e2e` | 6 | 0 | 0 |
| **Tổng cộng** | | **67** | **0** | **0** |

## 2. Chi tiết kiểm chứng Prompt 04

- **Unit (`tests/unit/provider-management.test.mjs` — 8 test mới):** 5 chức danh cố định B1.9, chặn `VEHICLE_MANAGER` tạo/gửi xe mới (B1.11), `OWNER`/`MANAGER` chuyển xe (B1.13), `BOOKING_STAFF`/`HANDOVER_STAFF` bị chặn quyền tài chính/hoàn tiền, trần ủy quyền `MANAGER`, state machine xác minh, hàm chuẩn hóa tax code/branch code/VIN/engine/plate, và `assessVehicleIdentityMatch` không tự chống trùng bằng biển số đơn lẻ (B1.18).
- **Integration (`apps/api/test/provider.test.cjs` — 3 test tích hợp lớn):**
  1. Vòng đời C2C Host: đăng ký trên tài khoản hiện có, từ chối đăng ký trùng (409), yêu cầu đủ 3 tài liệu tham chiếu (400 nếu thiếu), không tự duyệt khi tải lên, chặn tự duyệt ở cả API (403) và trigger PostgreSQL, STAFF yêu cầu bổ sung -> gửi v2 -> STAFF duyệt -> đồng bộ `INDIVIDUAL_HOST` và `audit_event`.
  2. Vòng đời B2C Business: chặn tạo chi nhánh khi chưa xác minh (403), chặn tự duyệt, STAFF duyệt, chặn IDOR chéo doanh nghiệp (403), tạo nhiều chi nhánh, trùng mã (409), cấm mời `OWNER` (400), chặn outsider chấp nhận lời mời giả mạo (403), nhân viên chấp nhận lời mời giữ `MANAGER` tại CN1 và `VEHICLE_MANAGER` tại CN2, kiểm tra `vehicle:create_or_submit` = `true` (CN1) / `false` (CN2), `MANAGER` không cấp được `MANAGER`/`OWNER`, chặn tự nâng quyền, bảo vệ `OWNER` cuối cùng (409), hợp đồng chuyển xe `BranchTransferContractService` chặn khi còn cam kết khách hàng & ghi bảng append-only, thu hồi quyền có hiệu lực ngay, ngừng hoạt động chi nhánh giữ nguyên lịch sử.
  3. Bằng chứng sở hữu/khai thác: chuẩn hóa VIN, chặn trùng VIN đơn vị vận hành khác (409), trùng biển số đơn lẻ chỉ cảnh báo `PLATE_ONLY_NEEDS_MANUAL_REVIEW`.
- **E2E (`tests/e2e/provider.spec.ts` — 2 spec mới):** toàn bộ luồng 10 bước trên trình duyệt thật (đăng ký Host, nộp hồ sơ, đăng ký Business, nộp hồ sơ, kiểm tra chặn `/staff/xet-duyet`, STAFF duyệt cả Host và Business, tạo 2 chi nhánh, mời nhân viên, nhân viên chấp nhận lời mời, outsider bị chặn vào `/doanh-nghiep/<id>`), cùng kiểm tra responsive 375px.

## 3. Lỗi gặp phải & cách xử lý
1. Test tích hợp sở hữu xe đầu tiên trả `400` thay vì `201` do payload test gửi thừa trường `kind` trong khi DTO chỉ nhận `documentKind` — xác nhận `ValidationPipe` (`forbidNonWhitelisted`) hoạt động đúng; đã sửa payload test và chạy lại đạt `20/20`.
2. `tests/e2e/provider.spec.ts` gặp `SyntaxError: Cannot use 'import.meta' outside a module` khi Playwright nạp `.spec.ts` theo CommonJS — đã chuyển sang `require(...)` và chạy lại đạt `6/6`.
