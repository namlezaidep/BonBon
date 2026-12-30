# Sự cố, an toàn xe và bảo hiểm

Module `apps/api/src/incidents/` (Prompt 13). Migration `202612210013_incident_insurance`. Web: `incident-portal.tsx`, `insurance-portal.tsx`, BFF `/api/incidents/[...path]`.

Ba khái niệm tách riêng: **báo cáo sự cố** (ai cũng báo được trong phạm vi của mình), **xác minh** (BonBon xử lý), **hồ sơ bảo hiểm** (ghi lại trao đổi với đơn vị bảo hiểm).

| File | Trách nhiệm |
|---|---|
| `incident-state.ts` | Luật thuần: trạng thái, quyền xem bằng chứng, khóa tự động, đối soát khoản bù đắp |
| `incident-access.ts` | Vai trò và phạm vi theo booking, provider, branch; thứ tự khóa; ghi event và audit |
| `incidents.service.ts` | Báo, đọc, bổ sung, phân loại, phân công, kết quả |
| `evidence.service.ts`, `evidence-storage.ts` | Tệp bằng chứng và cổng lưu trữ |
| `vehicle-safety.service.ts`, `vehicles/vehicle-safety.ts` | Khóa và mở khóa xe |
| `insurance.service.ts` | Tài liệu bảo hiểm và hồ sơ yêu cầu |
| `incident-finance.service.ts`, `incident-recovery.ts` | Chi phí, đối soát, đề xuất khấu trừ cọc |
| `incident-escalation.worker.ts` | Chuyển cấp (khi có cấu hình) và hết hạn tài liệu bảo hiểm |

Mọi thao tác ghi khóa dòng `vehicle` trước, rồi `vehicle_incident`. Đổi thứ tự này có thể gây deadlock với booking và khấu trừ cọc.

Xem thêm: [Vòng đời](INCIDENT-LIFECYCLE.md) · [Bằng chứng](EVIDENCE-MANAGEMENT.md) · [An toàn xe](VEHICLE-SAFETY.md) · [Tài liệu bảo hiểm](INSURANCE-POLICY.md) · [Hồ sơ bảo hiểm](INSURANCE-CLAIM.md) · [Tài chính](FINANCE-INTEGRATION.md) · [Quyền](RBAC.md) · [Kiểm thử](TEST-REPORT.md)
