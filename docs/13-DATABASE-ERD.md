# PostgreSQL / Prisma data design
Design only: design/schema.sql and design/schema.prisma are drafts, no DB migration run. SQL owns native advanced constraints; Prisma models represent core entities and scalar foreign keys, relations/custom migration must be synchronized before implementation. All table names snake_case; UUID keys, UTC timestamptz, calendar date daterange, integer VND numeric(20,0); FK RESTRICT, soft state, no cascading deletion financial proof. JSONB for bounded versioned immutable snapshot/evidence metadata only, not core balances.

```mermaid
erDiagram
 ACCOUNT ||--o{ VERIFIED_CONTACT : owns
 ACCOUNT ||--o{ ROLE_GRANT : holds
 ACCOUNT ||--o{ VERIFICATION : submits
 ACCOUNT ||--o{ SESSION : opens
 PROVIDER ||--o{ BRANCH : has
 PROVIDER ||--o{ MEMBERSHIP : employs
 ACCOUNT ||--o{ MEMBERSHIP : assigned
 BRANCH ||--o{ MEMBERSHIP : scope
 PROVIDER ||--o{ VEHICLE_RIGHT : holds
 VEHICLE ||--o{ VEHICLE_RIGHT : documented
 VEHICLE ||--o{ LISTING : advertises
 PROVIDER ||--o{ LISTING : publishes
 LISTING ||--o{ BOOKING : requested
 ACCOUNT ||--o{ BOOKING : renter
 VEHICLE ||--o{ RESERVATION : blocks
 BOOKING ||--o{ RESERVATION : holds
 BOOKING ||--o{ BOOKING_VERSION : snapshot
 BOOKING ||--o{ AMENDMENT : proposes
 BOOKING ||--o{ OBLIGATION : pays
 BOOKING ||--o{ CHECKOUT : initiates
 CHECKOUT ||--o{ PAYMENT_ATTEMPT : attempts
 PAYMENT_RECEIPT ||--o{ ALLOCATION : allocates
 OBLIGATION ||--o{ ALLOCATION : fulfills
 BOOKING ||--o{ CONTRACT : consent
 BOOKING ||--o{ HANDOVER_RECORD : proof
 VEHICLE ||--o{ CUSTODY : possession
 BOOKING ||--o{ DISPUTE : deposit
 BOOKING ||--o{ CASE_RECORD : support
 BOOKING ||--o{ MONEY_COMMAND : settlement
 JOURNAL ||--o{ JOURNAL_LINE : posts
 OUTBOX ||--o{ DELIVERY : sends
 DELIVERY ||--o{ CONTACT_ATTEMPT : logs
```
## Tables and invariants
| Area | Tables | Guard |
|---|---|---|
| Identity/roles | account, verified_contact, session, role_grant, verification | normalized contact unique (pending/verified), token unique hash and family index; scoped grants/expiry, separate verification version |
| Provider | provider, branch, membership | provider verified/active, individual account or business owner; branch belongs to provider composite FK; scope active |
| Fleet | vehicle, vehicle_right, vehicle_branch_event, listing | unique normalized plate/VIN (nullable at draft), one active physical listing per vehicle partial unique; title proof before publish; current provider+branch and immutable history |
| Policy and booking | policy_version, quote, booking, booking_version, approval_marker, reservation, amendment | snapshot versions immutable; date [start,end); one reservation exclusion per physical vehicle; clock exactly actual commit proof, not created_at; amendment disjoint extra holds; lock booking/vehicle consistently |
| Custody & contract | contract, handover_record, custody | unique active physical custody partial; return clears custody/releases hold atomically; evidence and consent version fixed |
| Payment | obligation, checkout, payment_attempt, payment_receipt, allocation | rent/deposit unique by booking/version/type; merchant/gateway/provider reference+outcome unique; all verified allocations nonnegative; aggregates under lock |
| Cases | case_record, dispute, dispute_event | independent case type and SLA; dispute current tier and due_at, evidence events append-only |
| Finance | money_command, journal, journal_line | business command idempotency; requester≠approver where manual; reserve under booking/obligation/payable locks; verify sum debit=credit at posting |
| Messaging/evidence | file_asset, outbox, job, delivery, contact_attempt, audit_event, review, idempotency_record | private assets, unique event+recipient+channel; attempt log; audit immutable; review unique per booking; command key scoped actor+operation |

Approval transaction inserts reservation and immutable approval_marker (do not UPDATE marker); actual marker xmin to pg_xact_commit_timestamp with config enabled, persist proof immediately; PENDING timestamp blocks checkout/expiry, fail-closed case if absent. Postgres may discard old transaction metadata, prove recovery and age bound AP09. Repository transaction locks vehicle row then booking(s) in stable UUID order, or use documented serializable retries; lock payment obligations ordered; unique constraints last defense. Exclusion partial WHERE released_at IS NULL; update release at expiry/return/cancel commit; amendment extras not overlapping old reservation then release old/extras and replace final interval in same transaction. Catch SQLSTATE 23P01 → 409, 23505 → conflict/idempotent lookup.
Data strategy: staging separate read-only legacy extraction, mapping with old ID/source/hash, account reset/KYC re-verification, candidate 13 cars only after physical rights review; 7 sold and 71 sale records archive; 31 rental with 28 missing snapshots quarantine, 3 pending payments/cases reconcile without inventing money; preserve uploads/checksum and private docs rights. Dry run counts, duplicate/orphan report, rollback restore, owner finance acceptance. No production import or destructive cleanup.

## Cập nhật Phase 3 — Migration `202612210002_provider_management` (Prompt 04)

Đã triển khai thực tế trên PostgreSQL cục bộ (`bonbon_dev` và `bonbon_test`) 17 bảng cho module Quản lý nhà cung cấp (chi tiết tại [DATABASE-CHANGES.md](phase-3/provider-management/DATABASE-CHANGES.md)):
- Neo nhà cung cấp: `provider`
- C2C Host: `c2c_host`, `host_verification`, `host_verification_document`, `host_verification_history`
- B2C Business: `business`, `business_verification`, `business_verification_document`, `business_verification_history`
- Chi nhánh & Nhân sự: `business_branch`, `business_employee`, `branch_employee_assignment`, `employee_role_history`, `business_invitation`
- Nền tảng sở hữu & điều chuyển (chưa tạo bảng `vehicle`): `vehicle_ownership_evidence`, `vehicle_operator_relationship`, `branch_transfer_history`

## Cập nhật Phase 3 — Vehicle Management (Prompt 05)

```mermaid
erDiagram
    PROVIDER ||--o{ VEHICLE : operates
    BUSINESS_BRANCH o|--o{ VEHICLE : locates
    VEHICLE ||--o{ VEHICLE_MEDIA : has
    VEHICLE_OWNERSHIP_EVIDENCE o|--o| VEHICLE_MEDIA : documents
    VEHICLE ||--o{ VEHICLE_PRICE : prices
    VEHICLE ||--o{ VEHICLE_EVENT : records
```

Migration `202612210003_vehicle_management` dùng unique VIN chuẩn hóa. Biển số và số máy phục vụ đối chiếu. Liên kết đơn vị vận hành và lịch sử chi nhánh Prompt 04 tiếp tục dùng vehicle_ref. Xem [ràng buộc và lịch sử migration](phase-3/vehicle-management/DATABASE-CHANGES.md).
