# System architecture
BonBon v0.1 design, not deployed; DD16. Modular monolith with independently run worker process using shared domain modules; no microservices/Redis default.

```mermaid
flowchart LR
 C[Customer / host / business / staff] --> W[Next.js App Router]
 W -->|HTTPS REST /v1| A[NestJS API]
 G[Payment gateway sandbox / approved provider] -->|signed webhook| A
 A --> P[(PostgreSQL)]
 A --> S[Private object storage]
 P --> J[NestJS worker: jobs / outbox]
 J --> P
 J --> G
 J --> E[Verified email provider]
 J --> N[In-app notifications / call task]
 I[Internal Control] --> W
```

## Modules / boundaries
| Module | Owns | Depends on |
|---|---|---|
| Identity & access | user/contact/session/role/permission | audit |
| Verification | KYC, host/business verification/evidence | identity, storage |
| Provider & branch | business/individual/positions/assignment | verification |
| Fleet & listing | physical vehicle/right/history/branch/readiness/listing/price | provider, verification, storage |
| Discovery & quote | filter/projection, immutable quote | listing, policies, reservation read |
| Booking & availability | request/approve/reservation/clock/cancel/amend | quote, fleet, identity, policy |
| Contract & handover | consent/evidence/checklist/custody/return | booking, fleet, storage |
| Payments | checkout/attempt/receipt/allocation/obligation | booking, adapter, ledger |
| Deposit & disputes | held balance/proposal/notice/deadline/tier/decision | handover, payments, case, notification |
| Finance ledger | journal, refund, payout, reconcile | payments, deposit, booking, policy |
| Support & review | incidents/complaints/reviews | booking, access, storage |
| Notification | outbox delivery/retry/phone task | verified contact |
| Audit & reporting | immutable events, masked projections | all event sources |
| Policy/admin | versioned policy, approvals/profile assignment | authz, audit |

Avoid circular Nest imports: cross-module orchestration application services use command/query ports and transactional unit-of-work; shared primitives only (money/date/id/error). Domain modules own writes, report read-model no cross writes; explicit atomic workflows booking+payment, return+custody, journal+allocations and audit/outbox. Separate DTOs/public projections; do not expose ORM entities. API identity/claims context scope each request.
```mermaid
sequenceDiagram
 participant P as Provider
 participant A as API
 participant D as DB
 participant W as Worker
 participant G as Gateway
 P->>A: Approve with version
 A->>D: Tx reserve + marker + status + audit/outbox
 D-->>A: Commit
 W->>D: Resolve marker commit instant; deadline
 A->>D: Customer checkout eligibility + stable command
 W->>G: Initiate checkout (idempotency)
 G->>A: Signed receipt
 A->>D: Tx dedup + verify allocations + state + outbox
 D-->>A: Commit
 A-->>G: ACK
```

## Runtime, durability, scheduling
Worker scans DB jobs with unique dedup_key and leased rows FOR UPDATE SKIP LOCKED; lease expiry reclaim, backoff and dead-letter case; retries not assumed exactly once. No external network call within long DB transaction. Provider timeout stays UNKNOWN and lookup uses persisted request key; provider guarantees AP10. Enforce UTC server synchronized clock; approval markers actual PG commit timestamp checked separately AP09; deadline expiry independent worker and lazy recheck. Sweep payment expiry, gateway reconciliation, pending approvals, document expiry, amendments, deposit notice and tier timers, notification retries/call tasks, refund/payout commands, outbox dispatch, read projections, legal retention only after approved. Job start/finish/error/correlation audit; alerts queue latency, pending timestamp, unknown money, breach, notification unreachable, DB constraints, restore.
- Storage adapters local dev private/minio-compatible proposed, production approved private object store and signed access; evidence metadata DB, quarantine scan before review.
- Observability structured JSON (correlation, actor masked, route, error code, duration), metrics and alert thresholds owner-approved; health liveness/readiness distinguish DB/storage/gateway. Explicit stable errors 07.
- Deployment local Compose web/api/worker/postgres + optional mail catcher/object emulation; CI builds/lint/typecheck/migration+tests; staging only synthetic/sandbox; production separate environment backups/secrets/TLS and signed release. Redis only after demonstrated need. No init performed.
- Source references for technical design: PostgreSQL range/exclusion https://www.postgresql.org/docs/current/rangetypes.html ; btree_gist https://www.postgresql.org/docs/current/btree-gist.html ; commit timestamp https://www.postgresql.org/docs/current/functions-info.html ; Prisma custom migrations https://www.prisma.io/docs/orm/prisma-migrate/workflows/customizing-migrations . Compatibility must be verified using actual chosen versions.
