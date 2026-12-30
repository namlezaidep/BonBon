# API Hoàn tiền, Khấu trừ & Tranh chấp

Prefix `/api/v1`. Swagger v0.9.0 tại `/docs`.

- **Customer**: `GET /refunds/my`, `GET /refunds/:id`, `GET /deposit-deductions/my`, `POST /deposit-deductions/:id/accept`, `POST /deposit-deductions/:id/dispute`, `POST /deposit-deductions/:id/evidence`, `GET /disputes/:id`.
- **Provider**: `GET /provider/deposit-deductions`, `POST /provider/deposit-deductions`, `POST /deposit-deductions/:id/evidence`, `POST /provider/deposit-deductions/:id/submit`.
- **Staff / Admin**: `GET /staff/refunds`, `GET /staff/refunds/:id`, `GET /staff/refund-policies`, `GET /staff/deposit-deductions`, `POST /staff/deposit-deductions/:id/review`, `GET /staff/disputes`, `POST /staff/disputes/:id/resolve`, `POST /staff/disputes/:id/phone-attempts`.
- **Finance**: `GET /finance/refunds/reconciliation`, `POST /finance/refunds`, `POST /finance/refunds/:id/review`, `POST /finance/refunds/:id/execute`, `POST /finance/refunds/:id/reconcile`, `POST /finance/refund-policies`.
- **Internal Control**: `GET /internal-control/sla`, `GET /staff/disputes`, `GET /disputes/:id`, `POST /internal-control/disputes/:id/notes`.
