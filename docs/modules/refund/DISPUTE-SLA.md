# SLA & Escalation (B1.41–B1.53)

`DisputeSlaWorker` chạy định kỳ mỗi 30 giây liên tục **24/7** (gồm cuối tuần và ngày lễ):

| Cấp | Vai trò | Thời hạn |
|---:|---|---:|
| 1 | `STAFF` | 48 giờ kể từ lúc khách gửi khiếu nại |
| 2 | `SENIOR_ADMIN` | +24 giờ sau khi hoàn tất escalation cấp 2 |
| 3 | `EXECUTIVE` | +24 giờ sau khi hoàn tất escalation cấp 3 |

- Quá hạn cấp 3 → đánh dấu `SERIOUSLY_OVERDUE`.
- **Không** tự động hoàn tiền khi quá SLA; tiền cọc đang tranh chấp tiếp tục được giữ.
- Internal Control (`role_grant.profile = 'INTERNAL_CONTROL'`) được theo dõi SLA, xem hồ sơ (che mờ ID mặc định) và ghi `internal_control_note` (`DELAY_CAUSE`, `EXPLANATION_REQUEST`, `RECOMMENDATION`). Bị chặn `403` khỏi mọi thao tác duyệt khấu trừ, giải quyết tranh chấp hoặc xử lý hoàn tiền.
