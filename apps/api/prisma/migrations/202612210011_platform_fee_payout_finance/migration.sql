BEGIN;

-- ==================== PLATFORM FEE ====================

CREATE TABLE platform_fee_policy_version (
  id uuid PRIMARY KEY,
  code text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  fee_rate_bps integer NOT NULL CHECK (fee_rate_bps >= 0 AND fee_rate_bps <= 10000),
  applicable_provider_types text[] NOT NULL DEFAULT ARRAY['C2C', 'B2C']::text[],
  effective_from timestamptz,
  effective_to timestamptz,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'RETIRED'
  )),
  approval_status text NOT NULL DEFAULT 'OWNER_APPROVAL_REQUIRED' CHECK (approval_status IN (
    'OWNER_APPROVAL_REQUIRED', 'LEGAL_REVIEW_REQUIRED', 'APPROVED'
  )),
  description text NOT NULL,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_at timestamptz,
  activated_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version),
  -- B1.22: C2C and B2C must share the same uniform fee rate policy
  CHECK (applicable_provider_types @> ARRAY['C2C', 'B2C']::text[] AND array_length(applicable_provider_types, 1) = 2),
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to > effective_from),
  CHECK (status <> 'ACTIVE' OR (approval_status = 'APPROVED' AND approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE platform_fee_snapshot (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL UNIQUE REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_type text NOT NULL CHECK (provider_type IN ('C2C', 'B2C')),
  policy_version_id uuid NOT NULL REFERENCES platform_fee_policy_version(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  gross_eligible_rental_amount numeric(20,0) NOT NULL CHECK (gross_eligible_rental_amount >= 0),
  adjustment_amount numeric(20,0) NOT NULL DEFAULT 0 CHECK (adjustment_amount >= 0),
  net_eligible_rental_amount numeric(20,0) NOT NULL CHECK (net_eligible_rental_amount = gross_eligible_rental_amount - adjustment_amount),
  fee_rate_bps integer NOT NULL CHECK (fee_rate_bps >= 0 AND fee_rate_bps <= 10000),
  fee_amount numeric(20,0) NOT NULL CHECK (fee_amount >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  completion_event_ref text NOT NULL,
  recognized_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX fee_snapshot_provider_idx ON platform_fee_snapshot(provider_id, recognized_at DESC);

CREATE TABLE platform_fee_adjustment (
  id uuid PRIMARY KEY,
  snapshot_id uuid NOT NULL REFERENCES platform_fee_snapshot(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  refund_id uuid NOT NULL REFERENCES refund(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  refunded_rental_amount numeric(20,0) NOT NULL CHECK (refunded_rental_amount > 0),
  fee_rate_bps integer NOT NULL CHECK (fee_rate_bps >= 0 AND fee_rate_bps <= 10000),
  adjustment_fee_amount numeric(20,0) NOT NULL CHECK (adjustment_fee_amount >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  reason text NOT NULL,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (snapshot_id, refund_id)
);

-- ==================== PROVIDER BANK ACCOUNT & PAYOUT ====================

CREATE TABLE provider_bank_account (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  bank_name text NOT NULL,
  bank_code text NOT NULL,
  account_number_encrypted text NOT NULL,
  account_number_last4 text NOT NULL CHECK (length(account_number_last4) = 4),
  account_holder text NOT NULL,
  verification_status text NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN (
    'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'
  )),
  is_primary boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  verified_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  verification_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (verification_status <> 'VERIFIED' OR (verified_at IS NOT NULL AND verified_by IS NOT NULL))
);

CREATE UNIQUE INDEX provider_bank_one_primary_idx
  ON provider_bank_account(provider_id)
  WHERE is_primary = true AND verification_status <> 'SUSPENDED';

CREATE TABLE provider_payout (
  id uuid PRIMARY KEY,
  payout_code text NOT NULL UNIQUE,
  idempotency_key uuid NOT NULL UNIQUE,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  fee_snapshot_id uuid REFERENCES platform_fee_snapshot(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  bank_account_id uuid REFERENCES provider_bank_account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  eligible_rental_amount numeric(20,0) NOT NULL CHECK (eligible_rental_amount >= 0),
  platform_fee_amount numeric(20,0) NOT NULL CHECK (platform_fee_amount >= 0),
  adjustment_amount numeric(20,0) NOT NULL DEFAULT 0 CHECK (adjustment_amount >= 0),
  hold_amount numeric(20,0) NOT NULL DEFAULT 0 CHECK (hold_amount >= 0),
  net_amount numeric(20,0) NOT NULL CHECK (net_amount >= 0),
  bank_transfer_fee_borne_by_bonbon numeric(20,0) NOT NULL DEFAULT 0 CHECK (bank_transfer_fee_borne_by_bonbon >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL DEFAULT 'WAITING_FOR_COMPLETION' CHECK (status IN (
    'WAITING_FOR_COMPLETION', 'PENDING_RECONCILIATION', 'READY', 'PROCESSING',
    'SUCCEEDED', 'FAILED', 'UNKNOWN', 'MANUAL_REVIEW_REQUIRED', 'ON_HOLD', 'CANCELLED'
  )),
  is_manual boolean NOT NULL DEFAULT false,
  gateway text NOT NULL DEFAULT 'MOCK' CHECK (gateway IN ('MOCK', 'BANK_TRANSFER')),
  external_reference text,
  recipient_snapshot jsonb,
  hold_reason text,
  approved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_at timestamptz,
  manual_reason text,
  manual_evidence_ref text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'SUCCEEDED' OR (external_reference IS NOT NULL AND completed_at IS NOT NULL AND net_amount > 0))
);

CREATE UNIQUE INDEX provider_payout_one_active_per_booking_idx
  ON provider_payout(booking_id)
  WHERE status NOT IN ('CANCELLED', 'FAILED');
CREATE INDEX provider_payout_provider_idx ON provider_payout(provider_id, created_at DESC);
CREATE INDEX provider_payout_status_idx ON provider_payout(status, created_at DESC);

CREATE TABLE provider_payout_attempt (
  id uuid PRIMARY KEY,
  payout_id uuid NOT NULL REFERENCES provider_payout(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  gateway text NOT NULL CHECK (gateway IN ('MOCK', 'BANK_TRANSFER')),
  internal_reference text NOT NULL UNIQUE,
  external_reference text,
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN'
  )),
  response_code text,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (payout_id, attempt_number)
);

CREATE UNIQUE INDEX payout_attempt_external_ref_idx
  ON provider_payout_attempt(gateway, external_reference)
  WHERE external_reference IS NOT NULL;

CREATE TABLE provider_payout_event (
  id uuid PRIMARY KEY,
  payout_id uuid NOT NULL REFERENCES provider_payout(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  evidence_ref text,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payout_event_history_idx ON provider_payout_event(payout_id, created_at DESC);

-- ==================== FINANCE LEDGER (DOUBLE-ENTRY) ====================

CREATE TABLE finance_ledger_account (
  code text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('ASSET', 'LIABILITY', 'REVENUE', 'CONTRA_REVENUE', 'EXPENSE')),
  currency text NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO finance_ledger_account (code, name, category) VALUES
  ('CUSTOMER_PAYMENT_CLEARING', 'Tiền khách thanh toán qua cổng', 'ASSET'),
  ('RENTAL_SETTLEMENT', 'Tiền thuê xe chờ quyết toán', 'LIABILITY'),
  ('DEPOSIT_LIABILITY', 'Tiền đặt cọc giữ hộ khách hàng', 'LIABILITY'),
  ('PLATFORM_FEE_REVENUE', 'Doanh thu phí nền tảng BonBon', 'REVENUE'),
  ('FEE_ADJUSTMENT_CONTRA', 'Điều chỉnh giảm phí nền tảng do hoàn tiền', 'CONTRA_REVENUE'),
  ('PROVIDER_PAYABLE', 'Công nợ phải trả nhà cung cấp', 'LIABILITY'),
  ('REFUND_PAYABLE', 'Nghĩa vụ hoàn tiền khách hàng', 'LIABILITY'),
  ('PAYOUT_IN_TRANSIT', 'Tiền giải ngân đang chuyển', 'ASSET'),
  ('BANK_TRANSFER_FEE_EXPENSE', 'Phí chuyển khoản payout (BonBon chịu)', 'EXPENSE');

CREATE TABLE finance_ledger_transaction (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  booking_id uuid REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  description text NOT NULL,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  correlation_id uuid NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ledger_txn_booking_idx ON finance_ledger_transaction(booking_id, posted_at DESC);
CREATE INDEX ledger_txn_source_idx ON finance_ledger_transaction(source_type, source_id);

CREATE TABLE finance_ledger_entry (
  id uuid PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES finance_ledger_transaction(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  account_code text NOT NULL REFERENCES finance_ledger_account(code) ON DELETE RESTRICT ON UPDATE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  memo text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ledger_entry_txn_idx ON finance_ledger_entry(transaction_id);
CREATE INDEX ledger_entry_account_idx ON finance_ledger_entry(account_code, created_at DESC);

-- ==================== RECONCILIATION ====================

CREATE TABLE finance_reconciliation (
  id uuid PRIMARY KEY,
  batch_code text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('PAYMENT', 'REFUND', 'PLATFORM_FEE', 'PAYOUT', 'BANK_TRANSFER')),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'COMPLETED', 'HAS_MISMATCH')),
  total_items integer NOT NULL DEFAULT 0,
  matched_items integer NOT NULL DEFAULT 0,
  mismatched_items integer NOT NULL DEFAULT 0,
  imported_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE finance_reconciliation_item (
  id uuid PRIMARY KEY,
  reconciliation_id uuid NOT NULL REFERENCES finance_reconciliation(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reference_code text NOT NULL,
  bonbon_amount numeric(20,0),
  external_amount numeric(20,0),
  diff_amount numeric(20,0),
  status text NOT NULL CHECK (status IN ('MATCHED', 'MISMATCH', 'MISSING_INTERNAL', 'MISSING_EXTERNAL')),
  evidence_ref text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recon_item_batch_idx ON finance_reconciliation_item(reconciliation_id);

-- ==================== TRIGGERS & INVARIANTS ====================

CREATE FUNCTION payout_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.payout_code, NEW.idempotency_key, NEW.booking_id, NEW.provider_id,
    NEW.eligible_rental_amount, NEW.platform_fee_amount, NEW.adjustment_amount, NEW.net_amount, NEW.currency, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.payout_code, OLD.idempotency_key, OLD.booking_id, OLD.provider_id,
    OLD.eligible_rental_amount, OLD.platform_fee_amount, OLD.adjustment_amount, OLD.net_amount, OLD.currency, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Provider payout core financial fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'WAITING_FOR_COMPLETION' AND NEW.status IN ('PENDING_RECONCILIATION', 'READY', 'ON_HOLD', 'CANCELLED'))
    OR (OLD.status = 'PENDING_RECONCILIATION' AND NEW.status IN ('READY', 'ON_HOLD', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'))
    OR (OLD.status = 'ON_HOLD' AND NEW.status IN ('READY', 'PENDING_RECONCILIATION', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'))
    OR (OLD.status = 'READY' AND NEW.status IN ('PROCESSING', 'ON_HOLD', 'CANCELLED', 'MANUAL_REVIEW_REQUIRED'))
    OR (OLD.status = 'PROCESSING' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'UNKNOWN'))
    OR (OLD.status = 'FAILED' AND NEW.status IN ('PROCESSING', 'MANUAL_REVIEW_REQUIRED', 'CANCELLED'))
    OR (OLD.status = 'UNKNOWN' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'MANUAL_REVIEW_REQUIRED'))
    OR (OLD.status = 'MANUAL_REVIEW_REQUIRED' AND NEW.status IN ('PROCESSING', 'SUCCEEDED', 'FAILED', 'ON_HOLD', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'Unsupported payout transition from % to %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER provider_payout_scope_guard
  BEFORE UPDATE ON provider_payout
  FOR EACH ROW EXECUTE FUNCTION payout_guard_update();

CREATE FUNCTION ledger_require_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  debit_total numeric(20,0);
  credit_total numeric(20,0);
  entry_count integer;
BEGIN
  SELECT
    COALESCE(sum(amount) FILTER (WHERE direction = 'DEBIT'), 0),
    COALESCE(sum(amount) FILTER (WHERE direction = 'CREDIT'), 0),
    count(*)::int
  INTO debit_total, credit_total, entry_count
  FROM finance_ledger_entry
  WHERE transaction_id = NEW.id;

  IF entry_count < 2 OR debit_total <> credit_total THEN
    RAISE EXCEPTION 'Finance ledger transaction % is unbalanced (debit=%, credit=%)',
      NEW.id, debit_total, credit_total USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER finance_ledger_balanced
  AFTER INSERT ON finance_ledger_transaction
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_require_balanced();

CREATE TRIGGER fee_snapshot_immutable BEFORE UPDATE OR DELETE ON platform_fee_snapshot FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER fee_adjustment_immutable BEFORE UPDATE OR DELETE ON platform_fee_adjustment FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payout_delete_denied BEFORE DELETE ON provider_payout FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payout_attempt_delete_denied BEFORE DELETE ON provider_payout_attempt FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payout_event_immutable BEFORE UPDATE OR DELETE ON provider_payout_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER ledger_txn_immutable BEFORE UPDATE OR DELETE ON finance_ledger_transaction FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON finance_ledger_entry FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

COMMIT;
