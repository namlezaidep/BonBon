# API design review — 61 operations
Static count 61, no duplicate operationId, 48 have body DTO, all 61 use generic Result response. Review below enumerates each; all are design, not mounted. Phase 3 only /v1/auth/login, refresh, logout, /v1/me + /v1/health/live/readiness and Swagger technical endpoints. Login/refresh require dedicated token DTO; no register/verify/reset until OTP + privacy gates. Logout auth bearer, revoke family; /me derives actor. No real PII or finance endpoint.
| Method path | UC | Scope / auth | Body properties | Header/query/path params | Response review |
|---|---|---|---|---|---|
| POST /auth/register | UC01 | public; public/signature | contact,password | — | specific foundation or gated DTO needed |
| POST /auth/verify | UC01 | public; public/signature | contact,otp | — | specific foundation or gated DTO needed |
| POST /auth/login | UC01 | public; public/signature | contact,password | — | specific foundation or gated DTO needed |
| POST /auth/refresh | UC01 | public; public/signature | refreshToken | — | specific foundation or gated DTO needed |
| POST /auth/logout | UC01 | self; bearer | — | Idempotency-Key | specific foundation or gated DTO needed |
| POST /auth/password-reset | UC01 | public; public/signature | contact | — | specific foundation or gated DTO needed |
| GET /me | UC02 | self; bearer | — | — | specific foundation or gated DTO needed |
| PATCH /me | UC02 | self; bearer | expectedVersion,displayName | Idempotency-Key | specific foundation or gated DTO needed |
| POST /admin/accounts/{id}/lock | UC02 | ADMIN; bearer | expectedVersion,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /verifications | UC03 | CUSTOMER; bearer | kind,fileId | Idempotency-Key | generic Result → specific DTO required |
| POST /verifications/{id}/review | UC03 | STAFF; bearer | expectedVersion,decision,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /providers/individual | UC04 | CUSTOMER; bearer | fileId | Idempotency-Key | generic Result → specific DTO required |
| POST /providers/{id}/verify | UC04,UC05 | STAFF; bearer | expectedVersion,decision,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /providers/business | UC05 | self; bearer | legalName,fileId | Idempotency-Key | generic Result → specific DTO required |
| POST /providers/{id}/branches | UC05 | BUSINESS_OWNER; bearer | name | id,Idempotency-Key | generic Result → specific DTO required |
| POST /branches/{id}/memberships | UC05 | BUSINESS_OWNER; bearer | accountId,position | id,Idempotency-Key | generic Result → specific DTO required |
| POST /vehicles | UC06 | provider; bearer | providerId,plate,vin,segment,fileId | Idempotency-Key | generic Result → specific DTO required |
| POST /vehicles/{id}/transfer | UC06 | provider owner/manager; bearer | branchId,expectedVersion,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /listings | UC07 | provider; bearer | vehicleId,providerId,dailyPrice | Idempotency-Key,pickupDate,returnDate,location,segment,cursor | generic Result → specific DTO required |
| GET /listings | UC08 | public; public/signature | — | pickupDate,returnDate,location,segment,cursor | generic Result → specific DTO required |
| POST /listings/{id}/submit | UC07 | provider; bearer | expectedVersion | id,Idempotency-Key | generic Result → specific DTO required |
| POST /listings/{id}/review | UC07 | STAFF; bearer | expectedVersion,decision,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /listings/{id}/publish | UC07 | Host or BUSINESS OWNER/MANAGER; bearer | expectedVersion | id,Idempotency-Key | generic Result → specific DTO required |
| GET /listings/{id} | UC08 | public; public/signature | — | id | generic Result → specific DTO required |
| POST /quotes | UC09 | CUSTOMER; bearer | listingId,pickupDate,returnDate | Idempotency-Key | generic Result → specific DTO required |
| POST /bookings | UC09 | CUSTOMER; bearer | quoteId | Idempotency-Key | generic Result → specific DTO required |
| GET /bookings/{id} | UC09 | scoped; bearer | — | id | generic Result → specific DTO required |
| POST /bookings/{id}/approve | UC10 | provider booking scope; bearer | expectedVersion | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/reject | UC10 | provider booking scope; bearer | expectedVersion,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/checkout | UC11 | CUSTOMER own; bearer | expectedVersion | id,Idempotency-Key | generic Result → specific DTO required |
| GET /checkouts/{id} | UC11 | scoped; bearer | — | id | generic Result → specific DTO required |
| POST /webhooks/payment/{gateway} | UC11 | webhook; public/signature | — | gateway | generic Result → specific DTO required |
| POST /bookings/{id}/cancel | UC12 | scoped; bearer | expectedVersion,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/amendments | UC13 | scoped; bearer | expectedVersion,pickupDate,returnDate | id,Idempotency-Key | generic Result → specific DTO required |
| POST /amendments/{id}/consent | UC13 | party; bearer | expectedVersion,snapshotHash | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/contract | UC14 | authorized scope; bearer | expectedVersion | id,Idempotency-Key | generic Result → specific DTO required |
| POST /contracts/{id}/consent | UC14 | party; bearer | expectedVersion,snapshotHash | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/handover | UC14 | assigned handover staff; bearer | expectedVersion,actualAt,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/return | UC15 | assigned handover staff; bearer | expectedVersion,actualAt,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /vehicles/{id}/inspection | UC15 | scoped staff; bearer | expectedVersion,decision,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/incidents | UC16 | party; bearer | reason,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/deposit-proposals | UC17 | provider; bearer | amount,reason,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /deposit-proposals/{id}/adjudicate | UC17 | assigned reviewer; bearer | expectedVersion,decision,amount,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /disputes/{id}/file | UC18 | CUSTOMER; bearer | expectedVersion,reason,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /disputes/{id}/decision | UC18 | assigned independent reviewer; bearer | expectedVersion,decision,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/refunds | UC19 | FINANCE; bearer | amount,reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /refunds/{id}/approve | UC19 | FINANCE; bearer | expectedVersion,reason | id,Idempotency-Key | generic Result → specific DTO required |
| GET /bookings/{id}/fee | UC20 | FINANCE/scoped provider; bearer | — | id | generic Result → specific DTO required |
| GET /payouts/{id} | UC21 | FINANCE/scoped provider; bearer | — | id | generic Result → specific DTO required |
| POST /payouts/{id}/manual-review | UC21 | FINANCE; bearer | expectedVersion,reason,evidence | id,Idempotency-Key | generic Result → specific DTO required |
| POST /bookings/{id}/review | UC22 | CUSTOMER own; bearer | rating,body | id,Idempotency-Key | generic Result → specific DTO required |
| GET /reports | UC22 | authorized scope; bearer | — | — | generic Result → specific DTO required |
| POST /admin/role-grants | UC23 | ADMIN; bearer | accountId,role,reason | Idempotency-Key | generic Result → specific DTO required |
| POST /admin/cases/{id}/assign | UC23 | ADMIN; bearer | accountId,reason | id,Idempotency-Key | generic Result → specific DTO required |
| GET /notifications | UC24 | self; bearer | — | — | generic Result → specific DTO required |
| POST /deliveries/{id}/retry | UC24 | assigned STAFF; bearer | reason | id,Idempotency-Key | generic Result → specific DTO required |
| POST /deliveries/{id}/calls | UC24 | assigned STAFF; bearer | outcome,reason | id,Idempotency-Key | generic Result → specific DTO required |
| GET /audit | UC25 | authorized IC/ADMIN; bearer | — | — | generic Result → specific DTO required |
| POST /files/upload-url | UC03,UC06,UC14,UC25 | self; bearer | mime,bytes,sha256 | Idempotency-Key | generic Result → specific DTO required |
| POST /files/{id}/finalize | UC25 | self; bearer | sha256 | id,Idempotency-Key | generic Result → specific DTO required |
| GET /files/{id}/download-url | UC25 | scoped; bearer | — | id | generic Result → specific DTO required |

## Cross-cutting requirements
AuthN bearer JWT verified issuer/audience/expiry/session; AuthZ current account + grant + assignment resource join; not caller-supplied provider id. Validate DTO whitelist, forbid unknown, UUIDs, date and bounds; forbid amounts picked by frontend, use server snapshot. List cursor stable ID tie-break, sort whitelist, filters typed, bounded page size proposal, no raw plate/KYC; pagination query schema not finalized. Idempotency scoped actor+command+key/hash, replay result or 409 different payload; optimistic version; signed webhook raw bytes + provider lookup and durable ACK; sensitive mutation audit correlation; 429 throttled/Retry-After; stable structured 400/401/403/404/409/422/503. For /deliveries/{id}/calls actor and time server-generated, lock delivery and reject fourth/too soon; version/idempotency enforced; no SLA pause. All response redaction tests pending; finance commands remain absent.

## Tái kiểm tra ngày 21/12/2026

- Đặc tả mục tiêu có 61 operation. Runtime Foundation dùng tiền tố `/v1`, hiện chỉ có auth, `GET /me` và hai endpoint health. Kết quả kiểm thử Swagger và API ghi trong [TEST-REPORT.md](TEST-REPORT.md).
- DTO của POST `/listings` đang khai báo cả năm tham số tìm kiếm của GET. Khi hoàn thiện hợp đồng search, bỏ các tham số này khỏi POST. Tách sort/filter/cursor theo từng endpoint liệt kê, xác định thứ tự mặc định ổn định và giới hạn server-side. AP07/AP15 còn mở.
- `POST /auth/logout` của Foundation trả 204 và thu hồi cả family. Sau lần thành công, token cũ nhận 401. Target contract liệt kê `Idempotency-Key` cho logout. Việc đồng bộ hợp đồng target cần chỉ rõ hành vi replay. Các API booking/checkout/refund chưa được mở. Quyền, giá, số tiền và trạng thái do backend xác định từ quyền hiện hành, snapshot và bằng chứng nghiệp vụ.
