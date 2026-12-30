BEGIN;

CREATE TABLE refund_policy_version (
  id uuid PRIMARY KEY,
  code text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  refund_type text NOT NULL CHECK (refund_type IN (
    'RENTAL_FEE_REFUND', 'DEPOSIT_REFUND', 'PARTIAL_PAYMENT_REFUND',
    'LATE_PAYMENT_REFUND', 'POST_COMPLETION_REFUND'
  )),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'RETIRED'
  )),
  approval_status text NOT NULL DEFAULT 'OWNER_APPROVAL_REQUIRED' CHECK (approval_status IN (
    'OWNER_APPROVAL_REQUIRED', 'LEGAL_REVIEW_REQUIRED', 'APPROVED'
  )),
  description text NOT NULL,
  rules_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_at timestamptz,
  activated_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version),
  CHECK (status <> 'ACTIVE' OR (approval_status = 'APPROVED' AND approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE refund (
  id uuid PRIMARY KEY,
  refund_code text NOT NULL UNIQUE,
  idempotency_key uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_allocation_id uuid REFERENCES payment_allocation(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_exception_id uuid REFERENCES payment_exception(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_version_id uuid REFERENCES refund_policy_version(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  refund_type text NOT NULL CHECK (refund_type IN (
    'RENTAL_FEE_REFUND', 'DEPOSIT_REFUND', 'PARTIAL_PAYMENT_REFUND',
    'LATE_PAYMENT_REFUND', 'POST_COMPLETION_REFUND'
  )),
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN (
    'REQUESTED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'PROCESSING',
    'SUCCEEDED', 'FAILED', 'REQUIRES_RECONCILIATION', 'CANCELLED'
  )),
  requested_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  approved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  gateway text NOT NULL CHECK (gateway IN ('MOCK', 'VNPAY')),
  gateway_reference text,
  decision_note text,
  approved_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, idempotency_key),
  CHECK (status <> 'SUCCEEDED' OR (gateway_reference IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE INDEX refund_booking_idx ON refund(booking_id, created_at DESC);
CREATE INDEX refund_payment_idx ON refund(payment_id, created_at DESC);
CREATE INDEX refund_status_idx ON refund(status, created_at DESC);

CREATE TABLE refund_attempt (
  id uuid PRIMARY KEY,
  refund_id uuid NOT NULL REFERENCES refund(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  gateway text NOT NULL CHECK (gateway IN ('MOCK', 'VNPAY')),
  gateway_order_id text NOT NULL UNIQUE,
  gateway_transaction_id text,
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN'
  )),
  response_code text,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (refund_id, attempt_number)
);

CREATE UNIQUE INDEX refund_attempt_gateway_txn_unique_idx
  ON refund_attempt(gateway, gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL;

CREATE TABLE refund_event (
  id uuid PRIMARY KEY,
  refund_id uuid NOT NULL REFERENCES refund(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refund_event_history_idx ON refund_event(refund_id, created_at DESC);

CREATE TABLE notification_delivery (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL')),
  recipient text NOT NULL,
  event_type text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING', 'DELIVERED', 'RETRYING', 'FAILED'
  )),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 4),
  next_retry_at timestamptz,
  delivered_at timestamptz,
  last_error text,
  staff_alerted_at timestamptz,
  manual_retry_reason text,
  manual_retry_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notification_account_idx ON notification_delivery(account_id, created_at DESC);
CREATE INDEX notification_retry_idx ON notification_delivery(status, next_retry_at)
  WHERE channel = 'EMAIL' AND status IN ('PENDING', 'RETRYING');
CREATE INDEX notification_resource_idx ON notification_delivery(resource_type, resource_id);

CREATE TABLE deposit_deduction (
  id uuid PRIMARY KEY,
  deduction_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  proposed_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  proposed_amount numeric(20,0) NOT NULL CHECK (proposed_amount > 0),
  approved_amount numeric(20,0) CHECK (approved_amount IS NULL OR (approved_amount >= 0 AND approved_amount <= proposed_amount)),
  deposit_held_amount numeric(20,0) NOT NULL CHECK (deposit_held_amount >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED',
    'REJECTED', 'DISPUTED', 'FINALIZED'
  )),
  reviewed_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  review_note text,
  reviewed_at timestamptz,
  notified_at timestamptz,
  notification_delivery_id uuid REFERENCES notification_delivery(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  dispute_deadline_at timestamptz,
  customer_accepted_at timestamptz,
  finalized_at timestamptz,
  finalized_reason text CHECK (finalized_reason IS NULL OR finalized_reason IN (
    'CUSTOMER_ACCEPTED', 'DEADLINE_EXPIRED_NO_DISPUTE', 'DISPUTE_RESOLVED', 'REJECTED'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (proposed_amount <= deposit_held_amount),
  CHECK (approved_amount IS NULL OR approved_amount <= deposit_held_amount),
  CHECK ((notified_at IS NULL) = (dispute_deadline_at IS NULL))
);

CREATE INDEX deposit_deduction_booking_idx ON deposit_deduction(booking_id, created_at DESC);
CREATE INDEX deposit_deduction_provider_idx ON deposit_deduction(provider_id, status, created_at DESC);
CREATE INDEX deposit_deduction_deadline_idx ON deposit_deduction(status, dispute_deadline_at)
  WHERE status IN ('APPROVED', 'PARTIALLY_APPROVED') AND dispute_deadline_at IS NOT NULL;

CREATE TABLE customer_dispute (
  id uuid PRIMARY KEY,
  dispute_code text NOT NULL UNIQUE,
  deduction_id uuid NOT NULL UNIQUE REFERENCES deposit_deduction(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  customer_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN', 'UNDER_REVIEW', 'WAITING_FOR_EVIDENCE', 'ESCALATED',
    'RESOLVED', 'CLOSED', 'SERIOUSLY_OVERDUE'
  )),
  escalation_level integer NOT NULL DEFAULT 1 CHECK (escalation_level IN (1, 2, 3)),
  sla_started_at timestamptz NOT NULL,
  current_sla_due_at timestamptz NOT NULL,
  assigned_to uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  resolution_amount numeric(20,0) CHECK (resolution_amount IS NULL OR resolution_amount >= 0),
  resolution_note text,
  resolved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_dispute_status_idx ON customer_dispute(status, current_sla_due_at);
CREATE INDEX customer_dispute_customer_idx ON customer_dispute(customer_id, created_at DESC);

CREATE TABLE deposit_deduction_evidence (
  id uuid PRIMARY KEY,
  deduction_id uuid NOT NULL REFERENCES deposit_deduction(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  dispute_id uuid REFERENCES customer_dispute(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN (
    'BEFORE_HANDOVER_PHOTO', 'AFTER_RETURN_PHOTO', 'DAMAGE_PHOTO',
    'VIDEO_DOC', 'HANDOVER_MINUTES', 'INSPECTION_NOTE'
  )),
  label text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN (
    'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'video/mp4'
  )),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX deduction_evidence_deduction_idx ON deposit_deduction_evidence(deduction_id, created_at DESC);

CREATE TABLE dispute_event (
  id uuid PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES customer_dispute(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  note text,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX dispute_event_history_idx ON dispute_event(dispute_id, created_at DESC);

CREATE TABLE dispute_escalation (
  id uuid PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES customer_dispute(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  level integer NOT NULL CHECK (level IN (1, 2, 3)),
  role_tier text NOT NULL CHECK (role_tier IN ('STAFF', 'SENIOR_ADMIN', 'EXECUTIVE')),
  sla_hours integer NOT NULL CHECK (sla_hours IN (48, 24)),
  started_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  completed_at timestamptz,
  outcome text NOT NULL DEFAULT 'ACTIVE' CHECK (outcome IN ('ACTIVE', 'ESCALATED', 'RESOLVED', 'OVERDUE')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dispute_id, level)
);

CREATE TABLE internal_control_note (
  id uuid PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES customer_dispute(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  author_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  note_type text NOT NULL CHECK (note_type IN ('DELAY_CAUSE', 'EXPLANATION_REQUEST', 'RECOMMENDATION')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ic_note_dispute_idx ON internal_control_note(dispute_id, created_at DESC);

CREATE TABLE phone_contact_attempt (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  dispute_id uuid REFERENCES customer_dispute(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  deduction_id uuid REFERENCES deposit_deduction(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  phone_number text NOT NULL,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  outcome text NOT NULL CHECK (outcome IN ('REACHED', 'NO_ANSWER', 'FAILED')),
  note text,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX phone_attempt_account_idx ON phone_contact_attempt(account_id, attempted_at DESC);

-- Triggers protecting financial integrity and state machines.

CREATE FUNCTION refund_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.refund_code, NEW.idempotency_key, NEW.booking_id, NEW.payment_id,
    NEW.refund_type, NEW.amount, NEW.currency, NEW.gateway, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.refund_code, OLD.idempotency_key, OLD.booking_id, OLD.payment_id,
    OLD.refund_type, OLD.amount, OLD.currency, OLD.gateway, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Refund core fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'REQUESTED' AND NEW.status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'))
    OR (OLD.status = 'PENDING_REVIEW' AND NEW.status IN ('APPROVED', 'REJECTED', 'CANCELLED'))
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('PROCESSING', 'CANCELLED', 'FAILED', 'REQUIRES_RECONCILIATION'))
    OR (OLD.status = 'PROCESSING' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'REQUIRES_RECONCILIATION'))
    OR (OLD.status = 'REQUIRES_RECONCILIATION' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'PROCESSING'))
  ) THEN
    RAISE EXCEPTION 'Unsupported refund transition from % to %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER refund_scope_guard
  BEFORE UPDATE ON refund
  FOR EACH ROW EXECUTE FUNCTION refund_guard_update();

CREATE FUNCTION deduction_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.deduction_code, NEW.booking_id, NEW.payment_id, NEW.provider_id,
    NEW.proposed_by, NEW.proposed_amount, NEW.deposit_held_amount, NEW.currency, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.deduction_code, OLD.booking_id, OLD.payment_id, OLD.provider_id,
    OLD.proposed_by, OLD.proposed_amount, OLD.deposit_held_amount, OLD.currency, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Deduction core fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('SUBMITTED'))
    OR (OLD.status = 'SUBMITTED' AND NEW.status IN ('UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'))
    OR (OLD.status = 'UNDER_REVIEW' AND NEW.status IN ('APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'))
    OR (OLD.status IN ('APPROVED', 'PARTIALLY_APPROVED') AND NEW.status IN ('DISPUTED', 'FINALIZED'))
    OR (OLD.status = 'DISPUTED' AND NEW.status IN ('FINALIZED'))
    OR (OLD.status = 'REJECTED' AND NEW.status IN ('FINALIZED'))
  ) THEN
    RAISE EXCEPTION 'Unsupported deduction transition from % to %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;

  IF NEW.status = 'FINALIZED' AND NEW.finalized_reason = 'DEADLINE_EXPIRED_NO_DISPUTE'
    AND (NEW.notified_at IS NULL OR NEW.notification_delivery_id IS NULL OR NEW.dispute_deadline_at IS NULL)
  THEN
    RAISE EXCEPTION 'Cannot finalize deduction for deadline expiry without delivery evidence' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER deduction_scope_guard
  BEFORE UPDATE ON deposit_deduction
  FOR EACH ROW EXECUTE FUNCTION deduction_guard_update();

CREATE FUNCTION dispute_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.dispute_code, NEW.deduction_id, NEW.booking_id, NEW.customer_id, NEW.sla_started_at, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.dispute_code, OLD.deduction_id, OLD.booking_id, OLD.customer_id, OLD.sla_started_at, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Dispute core fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'CLOSED' AND NEW.status <> 'CLOSED' THEN
    RAISE EXCEPTION 'Closed dispute cannot be reopened' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER dispute_scope_guard
  BEFORE UPDATE ON customer_dispute
  FOR EACH ROW EXECUTE FUNCTION dispute_guard_update();

CREATE TRIGGER refund_delete_denied BEFORE DELETE ON refund FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER refund_attempt_delete_denied BEFORE DELETE ON refund_attempt FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER refund_event_immutable BEFORE UPDATE OR DELETE ON refund_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER deduction_delete_denied BEFORE DELETE ON deposit_deduction FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER deduction_evidence_immutable BEFORE UPDATE OR DELETE ON deposit_deduction_evidence FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER dispute_delete_denied BEFORE DELETE ON customer_dispute FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER dispute_event_immutable BEFORE UPDATE OR DELETE ON dispute_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER ic_note_immutable BEFORE UPDATE OR DELETE ON internal_control_note FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER phone_attempt_immutable BEFORE UPDATE OR DELETE ON phone_contact_attempt FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

COMMIT;
