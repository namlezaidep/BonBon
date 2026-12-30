# Module Hợp đồng, Bàn giao, Trả xe & Hoàn thành chuyến thuê (`rentals`)

Module `apps/api/src/rentals/` nối chuỗi nghiệp vụ cốt lõi:

`Booking (CONFIRMED) -> Contract (ACTIVE) -> Handover (HANDOVER_COMPLETED) -> IN_PROGRESS -> Return (RETURN_COMPLETED) -> RETURN_PENDING_INSPECTION -> Completion (COMPLETED) -> Prompt 11 Finance Outbox`

## Cấu trúc mã nguồn

- `rental-state.ts` — hàm thuần (Node 24 strip-only safe): enum trạng thái, chuẩn hóa & hash SHA-256 snapshot hợp đồng, đối chiếu tình trạng bàn giao ↔ trả xe (`compareHandoverAndReturn`).
- `rental.dto.ts` — DTO validation (`CreateContractDto`, `ReviseContractDto`, `ChecklistDto`, `UploadRentalEvidenceDto`, `CustomerReturnConfirmDto`, `ExceptionNoteDto`).
- `rentals.service.ts` — nghiệp vụ phát hành/sửa đổi/chấp thuận hợp đồng, bàn giao 2 bên, trả xe & so sánh, kiểm tra điều kiện hoàn thành, xác nhận hoàn thành và đồng bộ outbox Prompt 11.
- `rentals.controller.ts` — REST API dưới tiền tố `/api/v1/`.
- `rentals.module.ts` — kết nối `AuditModule`, `BookingClockModule`, `VehiclesModule`, `RolesModule`, `PlatformFeesModule`, `ProviderPayoutsModule`.

## Tài liệu chi tiết

- [Hợp đồng thuê xe](CONTRACT.md)
- [Bàn giao xe](HANDOVER.md)
- [Nhận lại xe & đối chiếu](RETURN.md)
- [Vòng đời Booking & điều kiện hoàn thành](BOOKING-LIFECYCLE.md)
- [Tích hợp Platform Fee & Provider Payout](FINANCE-INTEGRATION.md)
- [Báo cáo kiểm thử](TEST-REPORT.md)
