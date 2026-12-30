# Finance, Fee & Payout API Reference

Prefix `/api/v1`. Swagger v0.10.0 tại `/docs`.

- **Provider**: `GET /provider/finance`, `GET /provider/bank-accounts`, `POST /provider/bank-accounts`, `PUT /provider/bank-accounts/:id`.
- **Finance**: `GET /finance/platform-fees`, `POST /finance/platform-fees/recognize`, `POST /finance/platform-fees/:snapshotId/adjust`, `GET /finance/bank-accounts`, `POST /finance/bank-accounts/:id/verify`, `GET /finance/provider-payouts`, `GET /finance/provider-payouts/:id`, `POST /finance/provider-payouts/prepare`, `POST /finance/provider-payouts/:id/execute`, `POST /finance/provider-payouts/:id/retry`, `POST /finance/provider-payouts/:id/reconcile`, `GET /finance/ledger`, `GET /finance/reconciliation`, `POST /finance/reconciliation/import`.
- **Admin / Management**: `GET /admin/platform-fee-policies`, `POST /admin/platform-fee-policies`, `POST /admin/platform-fee-policies/:id/activate`, `GET /admin/financial-overview`.
