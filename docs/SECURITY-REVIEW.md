# Security review — development only
| Control | Phase 3 / future evidence |
|---|---|
| Argon2id | password hash via argon2 package declared; no plaintext storage; hash seed locally; runtime NOT_VERIFIED |
| JWT | signed HS256 dev secret >=32 bytes, exp/issuer/audience and session DB check; production key rotation/MFA AP08 |
| Refresh | high-entropy opaque token hash, rotate within account row lock; family revoke on replay, commit before error; DB concurrency integration pending |
| Revocation/roles | active account/session check at access; grants resolved from DB, deny default, no privileged route; pure scope tests do not prove tenant DB joins |
| RBAC/context/IDOR | no arbitrary ID routes in foundation; business+branch scope ownership AND rule in shared tests; full membership authorizer deferred DG06 |
| Input | whitelist/forbid non-whitelisted DTO, size bounds, strict contact parsing; generic error, no raw stack or credentials |
| Throttle | Nest throttler in-memory dev (not distributed/production); brute-force/account throttling + CAPTCHA and abuse ops gate |
| SQL injection | Prisma typed queries and tagged parameter binding only; no interpolated SQL |
| CSRF/XSS | bearer tokens only; no cookie auth or localStorage in foundation web; exact dev origin CORS, helmet; TLS deployment pending |
| Upload/KYC/bank | no routes or seed docs/bank numbers; private storage/scan/signed URL + mask + encryption before activation |
| Secrets | no real .env, placeholder .env.example; startup production disabled; isolated local DB allowlist (bonbon_dev/bonbon_test); don't log tokens/contacts/password |
| Audit | append-only migration trigger (not tamper-proof superuser); metadata only; linked auth transaction, denied event audit/final privileges not fully verified |
| Recovery | encrypted backups/PITR/restore/retention not implemented; AP06/13/16 |

NOT a security certification. No real merchant, data, KYC, finance, authorization admin. Security tests include pure helpers now, full Nest/DB auth/role/IDOR/integration and red-team tests later.

## Xác minh Foundation ngày 21/12/2026

- Suite tích hợp trên PostgreSQL riêng kiểm tra Argon2id qua credential giả lập, đọc đúng quyền của tài khoản hiện tại, yêu cầu bearer, refresh rotation, replay revocation, logout, từ chối trường role từ client và lỗi có correlation ID. Xem số liệu trong [TEST-REPORT.md](TEST-REPORT.md).
- Các policy tenant/branch của marketplace vẫn `NOT_VERIFIED`. Ràng buộc SQL trong thử nghiệm thiết kế chỉ đảm bảo quan hệ dữ liệu. Khi triển khai route doanh nghiệp, truy vấn resource phải ràng buộc đồng thời vào tài khoản, membership còn hiệu lực, provider, branch và assignment khi cần. Cần xác minh bằng tối thiểu hai tenant giả lập trước khi mở.
- Prisma CLI 6 ban đầu kéo theo advisory deepmerge-ts và Effect. Bản Foundation dùng Prisma 7 và pin Effect đã vá ở phạm vi `@prisma/config`. Xem tư liệu phát hành và kết quả audit thực tế trong báo cáo test. [DeepmergeTS](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) · [Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
