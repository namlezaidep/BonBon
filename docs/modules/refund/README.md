# Refund, Deposit Deduction & Customer Dispute Module

Module xử lý hoàn tiền, đề xuất khấu trừ tiền đặt cọc, khiếu nại khách hàng, SLA 3 cấp liên tục 24/7, giám sát Kiểm soát nội bộ (Internal Control), thông báo đa kênh độc lập và quy tắc gọi điện dự phòng B1.65.

| Thành phần | Đường dẫn |
|---|---|
| Refund API | `apps/api/src/refunds/` |
| Deposit Deduction & Dispute API | `apps/api/src/deposit-deductions/` |
| Notifications & Phone Fallback | `apps/api/src/notifications/` |
| BFF Proxy | `apps/web/app/api/aftercare/[...path]/route.ts` |
| UI Portal | `apps/web/components/aftercare-portal.tsx` |

- [Quy trình hoàn tiền](REFUND-WORKFLOW.md)
- [Refund State Machine](REFUND-STATE-MACHINE.md)
- [Chính sách hoàn tiền](REFUND-POLICY.md)
- [Refund Gateway](REFUND-GATEWAY.md)
- [Đối soát hoàn tiền](REFUND-RECONCILIATION.md)
- [Khấu trừ tiền đặt cọc](DEPOSIT-DEDUCTION.md)
- [Khiếu nại khách hàng](CUSTOMER-DISPUTE.md)
- [SLA & Escalation](DISPUTE-SLA.md)
- [Thông báo & Phone Fallback](NOTIFICATION-FALLBACK.md)
- [API Reference](REFUND-API.md)
- [Bảo mật & RBAC](SECURITY.md)
- [Báo cáo kiểm thử](TEST-REPORT.md)
