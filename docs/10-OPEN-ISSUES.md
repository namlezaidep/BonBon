# Open issues, owner/legal gates
Do not silently promote PROPOSED or DELEGATED_DECISION to CONFIRMED. Master Prompt confirmed scope, seven roles, approve-first, identities, price/deposit/fee mechanics, dispute clocks, notification. Remaining gate table (record owner decision date, source, revision, acceptance impact).

| ID | Status | Required decision / evidence | Blocks |
|---|---|---|---|
| AP01 | OWNER_APPROVAL_REQUIRED | fee %; eligible rent definition; rounding/tax invoices/revenue treatment; approved version | real quote/fee recognition |
| AP02 | OWNER_APPROVAL_REQUIRED | segment list + deposit amount; evidence standards, deduction categories/caps/undisputed refund and damage beyond deposit | live checkout/deduction |
| AP03 | LEGAL_REVIEW_REQUIRED | effective valid notice proof/failed delivery, exact dispute filing cutoff, authority/escalation and contract enforceability | deduction/dispute finalization |
| AP04 | OWNER_APPROVAL_REQUIRED | provider payout eligibility, partial payout/refund/cancellation/no-show/early/late/extension matrices, recovery balance/liability, exception authority | real refunds/payout |
| AP05 | LEGAL_REVIEW_REQUIRED | payment collection/holding deposit and transfers, banking/payment partner contract, KYC/contract/insurance/accident/tax responsibilities, invoices/accounting | production money/legal launch |
| AP06 | LEGAL_REVIEW_REQUIRED | privacy basis, consent, data retention by class, legal holds, deletion/access, cross-border storage, KYC documents and breach response | real PII/storage |
| AP07 | OWNER_APPROVAL_REQUIRED | vehicle segment, geography, max/min days/time slots/buffer readiness, pickup/return procedure, price bounds, service fee config | policy freeze |
| AP08 | OWNER_APPROVAL_REQUIRED | privileged MFA, role assignment/IC/executive named staff, scope escalation and on-call owner | privileged production |
| AP09 | NOT_VERIFIED | actual PostgreSQL track_commit_timestamp availability, commit marker proof/recovery, timestamp retention, range exclusion and race integration tests | exact deadline and checkout implementation |
| AP10 | NOT_VERIFIED | payment gateway signed authoritative paidAt, merchant scope, allocation, lookup/idempotency, refund/payout and sandbox availability | real money |
| AP11 | OWNER_APPROVAL_REQUIRED | storage/email provider, deliverability and in-app notice proof, template/contact consent, callback operating staffing/holiday coverage | live notification |
| AP12 | OWNER_APPROVAL_REQUIRED | migrate selected legacy inventory/account/identity only with rights and consent; finance records reconcile; sale archive & retention; password reset strategy | migration |
| AP13 | NOT_VERIFIED | actual infra capacity/network, Docker/Postgres/Prisma compatibility, worker clocks and restore, version pin, cost/RPO/RTO | environment readiness |
| AP14 | NOT_VERIFIED | B1.65 confirmed MP02; separate B1.1–B1.64 marketplace source not located; no implied approval from old purchase B1 | reconcile if provided |
| AP15 | OWNER_APPROVAL_REQUIRED | reporting precision, search/ranking, support SLAs general, moderation, cancellation reason and incident escalation | pilot release |
| AP16 | OWNER_APPROVAL_REQUIRED | legacy 5-year retention PROPOSED (E07); approve actual class-specific schedule with legal | deletion jobs |

Development fixtures use synthetic identities and explicit test config, no actual company/customer funds. Design may proceed while gates open; each applicable gate must pass before enabling the corresponding feature. Any proposed DD promoted requires versioned approval.
