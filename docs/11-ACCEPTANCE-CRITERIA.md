# Acceptance criteria — planned, NOT_RUN
Trace UC01–25 (05), BR (02), DD (03), guards (06), gates (10). Given/When/Then; no claim tests executed. Each critical state test includes audit, authorization, version and no unintended money effect.

| ID | Given / When / Then |
|---|---|
| AC01 | register same normalized email or phone concurrently → exactly one; OTP expiry/replay denied; refresh replay revokes family; login generic error |
| AC02 | lock account with active rental → sessions denied, rental unchanged; self-grant denied; restore only authorized evidence |
| AC03 | missing/expired/rejected CCCD or GPLX → booking 403/422; valid two verified docs allows; old versions immutable |
| AC04 | unverified Host/rights → no active listing; staff approval scoped, rejected resubmit creates version |
| AC05 | unverified business denied; owner multiple branches; employee assigned A cannot access B; only owner/manager publish |
| AC06 | same physical vehicle normalized VIN/plate or duplicate listing → constraint conflict; transfer history and existing booking unchanged |
| AC07 | C2C unreviewed cannot publish; B2C employee manager/owner authority and business rights; paused unavailable |
| AC08 | search [1,3) overlaps [2,4) unavailable, [3,5) valid if ready; public response no KYC; stale result rechecked |
| AC09 | REQUESTED no reservation/no checkout; price edit after quote cannot change snapshot; quote stale rejected |
| AC10 | 2 parallel approve overlapping same vehicle: 1 commit + 1 409 with no orphan rows; exact DB actual commit plus 30m; missing metadata fails closed; adjacent dates both ok |
| AC11 | full rent+deposit with verified paid_at≤deadline before expiry commit confirms; partial not confirm; signature invalid rejected; duplicate callback no ledger repeat; expiry first even on-time receipt never revive; late capture case; ACK after commit; crash replay |
| AC12 | requested cancel no money; approved cancellation release atomically; unknown or captured money case; in-progress cannot direct cancel |
| AC13 | amendment extra intervals conflict rollback; both consent same version; payment delta success apply atomic; failed/timeout extra release only, original retained |
| AC14 | verified contract/checklist/ready/licence/membership required; two simultaneous handovers only one custody; stale consent invalid |
| AC15 | return confirmed clears custody/release and readiness inspection; recorded actual vs confirmed time; next booking alert; early return no auto reprice; correction distinct approver |
| AC16 | scoped incident evidence and severity, emergency routing; no direct debit; arbitrary case link denied |
| AC17 | independent adjudication and valid notice proof; invalid notice no timer; full refund prompt if clean; deduction cap across requests; provider cannot decide |
| AC18 | exact 24h inclusive filing under lock; 48→24→24 escalations even worker delayed; L3 breach hold; no notification pause; IC read-only and masked |
| AC19 | concurrent refund requests cannot over-reserve; requester≠approver; verified partial remains partial; unknown no duplicate command; proof audited |
| AC20 | complete fee recognized once; no surcharge or fee on deposit; cumulative proportional refund reversal; missing approved rate blocks; same % C2C/B2C |
| AC21 | eligible completion durably queues payout; transfer fee BonBon; unknown no resend; known failure bounded retry; manual proof and duplicate prevention |
| AC22 | only completed own booking, one review; moderation event; branch reports cannot include others, no draft PII |
| AC23 | role/branch grant not self, revoke immediate; IC cannot mutate or read raw KYC/money commands; executive distinct access |
| AC24 | initial+3 email retries spaced 5min; independent in-app/email; both fail phone verified only; max 3 calls total including first within24h; fourth denied spaced≥2h; manual retry reason; unreachable no SLA pause; dedup |
| AC25 | append-only audit app role; denied mutation; private documents cannot leak; backup/restore with receipts and zero repeat; redacted logs; legal hold |

## Test strategy and release
Unit: pricing/calendars, time boundary, guards, eligibility, rounding, role decision. Integration: real PG, concurrent transactions via barrier, DB exclusion and rollback, unique custody, job lease, ledger invariant and marker recovery (AP09), actual Prisma custom migration. API: authz, idempotency, DTO and error status, malformed/provider test vectors, OpenAPI conformance. E2E Playwright: customer → C2C/B2C → approval/checkout simulation → return → deposit and payout sandbox; no real data. Fault injection: kill after DB commit before ACK, kill after provider send, webhook out of order, clock/worker delay, restore. UAT with owner/legal/finance policies, tests evidenced by report + seed + run/commit ID. No go-live if money/legal/identity gate or critical AC fails.
