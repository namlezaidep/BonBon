# Báo cáo triển khai Master Prompt 12 — Rental Contract, Vehicle Handover & Return

## 1. Tổng quan

Đã triển khai hoàn chỉnh chuỗi nghiệp vụ **Hợp đồng thuê xe → Chấp thuận hợp đồng → Bàn giao xe → Nhận lại & đối chiếu tình trạng → Hoàn thành chuyến thuê (`COMPLETED`) → Đồng bộ outbox tài chính Prompt 11** trên workspace `C:\Users\Nam\Downloads\ShowroomXe\BonBon`.

Không có thay đổi Git bị xóa/reset/commit; không chạm thư mục `ShowroomXe` cũ; không tự ý kích hoạt chính sách phí/phạt hay dịch vụ chữ ký điện tử thương mại.

## 2. Cơ sở dữ liệu & Migration

- Migration `apps/api/prisma/migrations/202612210012_contract_handover_return/migration.sql` đã áp dụng trên cả `bonbon_dev` và `bonbon_test` (tổng 13 migrations).
- Mở rộng `booking_status_check` thêm `'RETURN_PENDING_INSPECTION'`.
- Thêm 7 bảng: `rental_contract`, `rental_contract_acceptance`, `vehicle_handover`, `vehicle_handover_evidence`, `vehicle_return`, `vehicle_return_evidence`, `rental_completion_event`.
- Ràng buộc bảo vệ dữ liệu:
  - Partial unique index `rental_contract_one_active_per_booking_idx` (`WHERE status = 'ACTIVE'`).
  - Unique constraints chống trùng handover, return và completion event trên mỗi booking.
  - Trigger bất biến cho `snapshot_json`/`snapshot_hash` hợp đồng đã phát hành, biên bản bàn giao/trả xe đã xác nhận và bằng chứng đính kèm (chặn `DELETE`/`UPDATE`).
  - Nâng cấp `booking_guard_update()`, `booking_check_reservation_state()`, `booking_require_hold_state()` ép buộc thứ tự `CONFIRMED -> IN_PROGRESS -> RETURN_PENDING_INSPECTION -> COMPLETED` phải khớp bản ghi hợp đồng/bàn giao/trả xe/hoàn thành thực tế.

## 3. Mã nguồn mới & chỉnh sửa

### Mới
- Backend (`apps/api/src/rentals/`): `rental-state.ts`, `rental.dto.ts`, `rentals.service.ts`, `rentals.controller.ts`, `rentals.module.ts`.
- Frontend BFF & UI:
  - `apps/web/app/api/rentals/[...path]/route.ts`
  - `apps/web/components/rental-ops-portal.tsx`
  - `apps/web/app/yeu-cau-thue/[id]/hop-dong-va-ban-giao/page.tsx`
  - `apps/web/app/nha-cung-cap/van-hanh/page.tsx`
  - `apps/web/app/nha-cung-cap/van-hanh/[id]/page.tsx`
  - `apps/web/app/staff/van-hanh/page.tsx`
- Kiểm thử:
  - `tests/unit/rental-contract-ops.test.mjs`
  - `apps/api/test/rental-ops.test.cjs`
  - `tests/e2e/rental-ops.spec.ts`
- Tài liệu: `docs/modules/rentals/` (7 file) và `docs/implementation/PROMPT-12-REPORT.md`.

### Chỉnh sửa
- `apps/api/prisma/schema.prisma` (thêm 7 models & relations).
- `apps/api/src/bookings/booking-state.ts` (thêm `RETURN_PENDING_INSPECTION`, `START_TRIP`, `MARK_RETURNED`, `COMPLETE_TRIP`).
- `apps/api/src/app.module.ts`, `apps/api/src/bootstrap.ts` (đăng ký `RentalsModule`, nâng Swagger lên `0.11.0`).
- `apps/web/components/booking-portal.tsx` (liên kết sang màn hình hợp đồng & bàn giao).
- `apps/api/test/finance-payout.test.cjs` & `tests/e2e/finance-payout.spec.ts` (bỏ shortcut tắt trigger, tạo đầy đủ bản ghi hợp đồng/bàn giao/trả xe/hoàn thành thật).
- `docs/CHANGELOG.md`, `docs/PHASE-3-PROGRESS.md`, `docs/OPEN-DECISIONS-AND-APPROVALS.md`.

## 4. Rà soát bảo mật & RBAC (đã siết trước khi chốt)

- Bổ sung kiểm tra quyền `authorizeBookingView` cho `GET /api/v1/bookings/:bookingId/completion-check` (chặn IDOR, trả `404` cho người ngoài phạm vi).
- Bổ sung kiểm tra quyền (`STAFF`/`ADMIN`/`FINANCE` hoặc provider scope `handover:record`, cấm `INTERNAL_CONTROL`) cho `POST /api/v1/bookings/:bookingId/completion-sync`.
- Bổ sung khóa `lockBookingVehicle` + `SELECT ... FOR UPDATE` trong `reviseContract` và chuyển kiểm tra `deposit_deduction` / `customer_dispute` đang mở vào **bên trong** transaction đã khóa của `completeRental` để chống race condition.
- Kiểm tra phân quyền C2C/B2C đúng `businessId` + `branchId` (đã có integration test cô lập Branch A vs Branch B).
- Chặn provider tự chấp thuận hợp đồng thay khách, chặn MIME thực thi, giới hạn bằng chứng `<= 5 MB`.

## 5. Kết quả kiểm thử & Build

| Hạng mục | Kết quả |
|---|---|
| `npm run build` (`shared`, `api`, `web`) | PASS (38 routes Next.js) |
| Unit tests (`npm test`) | 60/60 PASS |
| Auth unit tests (`npm run test:auth:unit`) | 12/12 PASS |
| PostgreSQL integration (`bonbon_test`, toàn bộ `test/*.test.cjs`) | 32/32 PASS |
| Playwright E2E `rental-ops.spec.ts` | 1/1 PASS |
| Playwright E2E `finance-payout.spec.ts` | 1/1 PASS |
| Playwright E2E `payment.spec.ts` | 2/2 PASS |

Xem chi tiết tại [TEST-REPORT.md](../modules/rentals/TEST-REPORT.md).

## 6. Hạng mục giữ nguyên trạng thái chờ phê duyệt / rà soát

- **`LEGAL_REVIEW_REQUIRED` (`AP05c`)**: Hiệu lực pháp lý của `IN_APP_CONFIRMATION` (chưa tích hợp nhà cung cấp chữ ký điện tử thương mại), nội dung điều khoản hợp đồng và lưu trữ bằng chứng.
- **`OWNER_APPROVAL_REQUIRED` (`AP01`, `AP02`, `AP04a–d`)**: Tỷ lệ Platform Fee production (khi chưa duyệt, `fee_sync_status` giữ `BLOCKED_POLICY` an toàn), mức cọc theo phân khúc, phí trả trễ/hủy/phạt.
- **Ngoài phạm vi Prompt 12**: Xử lý tai nạn/bảo hiểm, tranh chấp pháp lý bồi thường, chuyển khoản ngân hàng thật.
