BEGIN;

CREATE TABLE payment (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_code text NOT NULL UNIQUE,
  idempotency_key uuid NOT NULL,
  total_amount numeric(20,0) NOT NULL CHECK (total_amount > 0),
  paid_amount numeric(20,0) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  gateway text NOT NULL CHECK (gateway IN ('VNPAY', 'MOCK')),
  deposit_policy_version_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'EXPIRED',
    'PARTIALLY_PAID', 'REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'
  )),
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, idempotency_key),
  CHECK (status <> 'SUCCEEDED' OR (paid_amount = total_amount AND paid_at IS NOT NULL)),
  CHECK (status <> 'EXPIRED' OR expired_at IS NOT NULL)
);

CREATE UNIQUE INDEX payment_one_open_or_settled_per_booking_idx
  ON payment(booking_id)
  WHERE status IN (
    'CREATED', 'PENDING', 'PROCESSING', 'SUCCEEDED',
    'PARTIALLY_PAID', 'REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'
  );
CREATE INDEX payment_booking_created_idx ON payment(booking_id, created_at DESC);
CREATE INDEX payment_status_created_idx ON payment(status, created_at DESC);

CREATE TABLE payment_allocation (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  component_type text NOT NULL CHECK (component_type IN ('RENTAL_FEE', 'DEPOSIT')),
  expected_amount numeric(20,0) NOT NULL CHECK (expected_amount >= 0),
  paid_amount numeric(20,0) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'REFUND_REQUIRED'
  )),
  gateway_transaction_id text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, component_type),
  CHECK (paid_amount <= expected_amount),
  CHECK (status <> 'SUCCEEDED' OR (paid_amount = expected_amount AND paid_at IS NOT NULL))
);

CREATE TABLE payment_attempt (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  gateway text NOT NULL CHECK (gateway IN ('VNPAY', 'MOCK')),
  gateway_order_id text NOT NULL UNIQUE,
  gateway_transaction_id text,
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'UNKNOWN'
  )),
  response_code text,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb,
  payment_url_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (payment_id, attempt_number)
);

CREATE UNIQUE INDEX payment_attempt_gateway_txn_unique_idx
  ON payment_attempt(gateway, gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL;
CREATE INDEX payment_attempt_payment_idx ON payment_attempt(payment_id, attempt_number DESC);

CREATE TABLE payment_webhook_event (
  id uuid PRIMARY KEY,
  gateway text NOT NULL CHECK (gateway IN ('VNPAY', 'MOCK')),
  gateway_event_id text NOT NULL,
  gateway_order_id text,
  payment_id uuid REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('IPN', 'QUERY_DR', 'RECONCILIATION', 'RETURN_OBSERVED')),
  signature_valid boolean NOT NULL,
  processing_status text NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN (
    'RECEIVED', 'PROCESSED', 'DUPLICATE', 'REJECTED', 'FAILED', 'EXCEPTION'
  )),
  response_code text,
  error_code text,
  raw_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (gateway, gateway_event_id)
);

CREATE INDEX payment_webhook_payment_idx ON payment_webhook_event(payment_id, received_at DESC);
CREATE INDEX payment_webhook_order_idx ON payment_webhook_event(gateway, gateway_order_id);

CREATE TABLE payment_exception (
  id uuid PRIMARY KEY,
  payment_id uuid REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  webhook_event_id uuid REFERENCES payment_webhook_event(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  exception_type text NOT NULL CHECK (exception_type IN (
    'LATE_PAYMENT_AFTER_EXPIRY', 'PARTIAL_PAYMENT', 'AMOUNT_MISMATCH', 'CURRENCY_MISMATCH',
    'MERCHANT_MISMATCH', 'DUPLICATE_TRANSACTION', 'UNKNOWN_OUTCOME', 'MISSING_CALLBACK',
    'INVALID_SIGNATURE', 'OVERPAYMENT', 'SCHEDULE_CONFLICT_ON_PAYMENT'
  )),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN', 'INVESTIGATING', 'RESOLVED', 'REFUND_REQUIRED'
  )),
  expected_amount numeric(20,0),
  received_amount numeric(20,0),
  gateway_transaction_id text,
  summary text NOT NULL,
  evidence_ref text,
  resolution_note text,
  resolved_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payment_exception_status_idx ON payment_exception(status, created_at DESC);
CREATE INDEX payment_exception_payment_idx ON payment_exception(payment_id, created_at DESC);
CREATE INDEX payment_exception_booking_idx ON payment_exception(booking_id, created_at DESC);

CREATE TABLE payment_reconciliation_log (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  exception_id uuid REFERENCES payment_exception(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  previous_state jsonb NOT NULL,
  next_state jsonb NOT NULL,
  reason text NOT NULL,
  evidence_ref text,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payment_recon_log_payment_idx ON payment_reconciliation_log(payment_id, created_at DESC);

CREATE FUNCTION payment_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.booking_id, NEW.payment_code, NEW.idempotency_key, NEW.total_amount,
    NEW.currency, NEW.gateway, NEW.deposit_policy_version_id, NEW.expires_at, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.booking_id, OLD.payment_code, OLD.idempotency_key, OLD.total_amount,
    OLD.currency, OLD.gateway, OLD.deposit_policy_version_id, OLD.expires_at, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Payment core fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'CREATED' AND NEW.status IN ('PENDING', 'FAILED', 'EXPIRED', 'REQUIRES_RECONCILIATION'))
    OR (OLD.status = 'PENDING' AND NEW.status IN ('PROCESSING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'PARTIALLY_PAID', 'REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'))
    OR (OLD.status = 'PROCESSING' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'EXPIRED', 'PARTIALLY_PAID', 'REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'))
    OR (OLD.status = 'PARTIALLY_PAID' AND NEW.status IN ('REQUIRES_RECONCILIATION', 'REFUND_REQUIRED', 'SUCCEEDED'))
    OR (OLD.status = 'REQUIRES_RECONCILIATION' AND NEW.status IN ('SUCCEEDED', 'FAILED', 'PARTIALLY_PAID', 'REFUND_REQUIRED', 'EXPIRED'))
    OR (OLD.status = 'EXPIRED' AND NEW.status IN ('REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'))
  ) THEN
    RAISE EXCEPTION 'Unsupported payment transition from % to %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_scope_guard
  BEFORE UPDATE ON payment
  FOR EACH ROW EXECUTE FUNCTION payment_guard_update();

CREATE FUNCTION payment_require_allocations() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  alloc_count integer;
  alloc_total numeric(20,0);
BEGIN
  SELECT count(*)::int, COALESCE(sum(expected_amount), 0)
    INTO alloc_count, alloc_total
  FROM payment_allocation
  WHERE payment_id = NEW.id;

  IF alloc_count <> 2
    OR NOT EXISTS (SELECT 1 FROM payment_allocation WHERE payment_id = NEW.id AND component_type = 'RENTAL_FEE')
    OR NOT EXISTS (SELECT 1 FROM payment_allocation WHERE payment_id = NEW.id AND component_type = 'DEPOSIT')
    OR alloc_total <> NEW.total_amount
  THEN
    RAISE EXCEPTION 'Payment requires RENTAL_FEE and DEPOSIT allocations summing to total_amount' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER payment_allocations_required
  AFTER INSERT ON payment
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_require_allocations();

CREATE FUNCTION payment_allocation_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.payment_id, NEW.component_type, NEW.expected_amount, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.payment_id, OLD.component_type, OLD.expected_amount, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Payment allocation core fields are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_allocation_immutable_core
  BEFORE UPDATE ON payment_allocation
  FOR EACH ROW EXECUTE FUNCTION payment_allocation_guard_update();

CREATE TRIGGER payment_delete_denied BEFORE DELETE ON payment FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payment_allocation_delete_denied BEFORE DELETE ON payment_allocation FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payment_attempt_delete_denied BEFORE DELETE ON payment_attempt FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payment_webhook_delete_denied BEFORE DELETE ON payment_webhook_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payment_exception_delete_denied BEFORE DELETE ON payment_exception FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER payment_recon_log_immutable BEFORE UPDATE OR DELETE ON payment_reconciliation_log FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

-- Allow booking APPROVED_AWAITING_PAYMENT -> CONFIRMED strictly backed by fully paid payment + active reservation.
CREATE OR REPLACE FUNCTION booking_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id,NEW.code,NEW.request_key,NEW.customer_id,NEW.vehicle_id,NEW.provider_id,NEW.business_id,
    NEW.branch_id,NEW.start_at,NEW.end_at,NEW.created_at,NEW.pickup_location,NEW.vehicle_label)
    IS DISTINCT FROM ROW(OLD.id,OLD.code,OLD.request_key,OLD.customer_id,OLD.vehicle_id,OLD.provider_id,OLD.business_id,
    OLD.branch_id,OLD.start_at,OLD.end_at,OLD.created_at,OLD.pickup_location,OLD.vehicle_label)
    OR (OLD.clock_status='READY' AND ROW(NEW.approved_at,NEW.payment_expires_at,NEW.clock_status)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.payment_expires_at,OLD.clock_status))
    THEN RAISE EXCEPTION 'Booking scope and resolved approval clock are immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status<>OLD.status AND NOT (
    OLD.status='REQUESTED' AND NEW.status IN ('CANCELLED','REJECTED','APPROVED_AWAITING_PAYMENT')
    OR OLD.status='APPROVED_AWAITING_PAYMENT' AND NEW.status IN ('EXPIRED','CONFIRMED') AND NEW.clock_status='READY'
  ) THEN RAISE EXCEPTION 'Unsupported booking transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION booking_require_hold_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='APPROVED_AWAITING_PAYMENT' AND (
      NOT EXISTS (SELECT 1 FROM booking_approval_marker WHERE booking_id=NEW.id)
      OR NOT EXISTS (SELECT 1 FROM booking_reservation WHERE booking_id=NEW.id AND released_at IS NULL))
    OR NEW.status='EXPIRED' AND EXISTS (SELECT 1 FROM booking_reservation WHERE booking_id=NEW.id AND released_at IS NULL)
    OR NEW.status='CONFIRMED' AND (
      NOT EXISTS (SELECT 1 FROM booking_reservation WHERE booking_id=NEW.id AND released_at IS NULL)
      OR NOT EXISTS (
        SELECT 1 FROM payment p
        WHERE p.booking_id = NEW.id
          AND p.status = 'SUCCEEDED'
          AND p.paid_amount = p.total_amount
          AND p.paid_at IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM payment_allocation a
            WHERE a.payment_id = p.id AND a.component_type = 'RENTAL_FEE'
              AND a.status = 'SUCCEEDED' AND a.paid_amount = a.expected_amount
          )
          AND EXISTS (
            SELECT 1 FROM payment_allocation a
            WHERE a.payment_id = p.id AND a.component_type = 'DEPOSIT'
              AND a.status = 'SUCCEEDED' AND a.paid_amount = a.expected_amount
          )
      )
    )
  THEN RAISE EXCEPTION 'Booking status and reservation/payment are inconsistent' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;

COMMIT;
