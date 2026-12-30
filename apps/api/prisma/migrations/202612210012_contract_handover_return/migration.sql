BEGIN;

-- 1. Extend booking status CHECK constraint safely to include RETURN_PENDING_INSPECTION
ALTER TABLE booking DROP CONSTRAINT IF EXISTS booking_status_check;
ALTER TABLE booking ADD CONSTRAINT booking_status_check CHECK (status IN (
  'REQUESTED', 'REJECTED', 'APPROVED_AWAITING_PAYMENT', 'EXPIRED', 'CANCELLED',
  'CONFIRMED', 'IN_PROGRESS', 'RETURN_PENDING_INSPECTION', 'COMPLETED'
));

-- 2. Contract tables
CREATE TABLE rental_contract (
  id uuid PRIMARY KEY,
  contract_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  previous_version_id uuid REFERENCES rental_contract(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PENDING_CUSTOMER_ACCEPTANCE', 'ACTIVE', 'SUPERSEDED', 'CANCELLED', 'COMPLETED'
  )),
  snapshot_json jsonb NOT NULL,
  snapshot_hash text NOT NULL CHECK (length(snapshot_hash) = 64),
  change_reason text,
  legal_review_status text NOT NULL DEFAULT 'LEGAL_REVIEW_REQUIRED' CHECK (legal_review_status IN (
    'LEGAL_REVIEW_REQUIRED', 'APPROVED'
  )),
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, version)
);

CREATE UNIQUE INDEX rental_contract_one_active_per_booking_idx
  ON rental_contract(booking_id)
  WHERE status = 'ACTIVE';
CREATE INDEX rental_contract_booking_idx ON rental_contract(booking_id, version DESC);

CREATE TABLE rental_contract_acceptance (
  id uuid PRIMARY KEY,
  contract_id uuid NOT NULL UNIQUE REFERENCES rental_contract(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  accepted_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  snapshot_hash text NOT NULL CHECK (length(snapshot_hash) = 64),
  method text NOT NULL DEFAULT 'IN_APP_CONFIRMATION',
  ip_address text,
  user_agent text,
  legal_status text NOT NULL DEFAULT 'LEGAL_REVIEW_REQUIRED',
  accepted_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Handover tables
CREATE TABLE vehicle_handover (
  id uuid PRIMARY KEY,
  handover_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL UNIQUE REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  contract_id uuid NOT NULL REFERENCES rental_contract(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PROVIDER_CONFIRMED', 'HANDOVER_COMPLETED', 'EXCEPTION'
  )),
  actual_at timestamptz,
  location text,
  handed_over_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  received_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  odometer_km integer CHECK (odometer_km IS NULL OR odometer_km >= 0),
  fuel_or_battery_pct integer CHECK (fuel_or_battery_pct IS NULL OR (fuel_or_battery_pct BETWEEN 0 AND 100)),
  checklist_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_notes text,
  exception_reason text,
  provider_confirmed_at timestamptz,
  customer_confirmed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vehicle_handover_evidence (
  id uuid PRIMARY KEY,
  handover_id uuid NOT NULL REFERENCES vehicle_handover(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN (
    'OVERVIEW_PHOTO', 'KEY_AREA_PHOTO', 'EXISTING_DAMAGE_PHOTO', 'VIDEO', 'DOCUMENT', 'OTHER'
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

CREATE INDEX handover_evidence_handover_idx ON vehicle_handover_evidence(handover_id, created_at DESC);

-- 4. Return tables
CREATE TABLE vehicle_return (
  id uuid PRIMARY KEY,
  return_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL UNIQUE REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  handover_id uuid NOT NULL REFERENCES vehicle_handover(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PROVIDER_CONFIRMED', 'RETURN_COMPLETED', 'NEEDS_EVIDENCE', 'EXCEPTION'
  )),
  actual_at timestamptz,
  location text,
  returned_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  received_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  odometer_km integer CHECK (odometer_km IS NULL OR odometer_km >= 0),
  fuel_or_battery_pct integer CHECK (fuel_or_battery_pct IS NULL OR (fuel_or_battery_pct BETWEEN 0 AND 100)),
  checklist_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  comparison_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_notes text,
  customer_disagreement_note text,
  exception_reason text,
  provider_confirmed_at timestamptz,
  customer_confirmed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vehicle_return_evidence (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES vehicle_return(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN (
    'OVERVIEW_PHOTO', 'KEY_AREA_PHOTO', 'NEW_DAMAGE_PHOTO', 'VIDEO', 'DOCUMENT', 'OTHER'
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

CREATE INDEX return_evidence_return_idx ON vehicle_return_evidence(return_id, created_at DESC);

-- 5. Rental Completion Outbox Event (bridges Prompt 12 -> Prompt 11 Finance safely!)
CREATE TABLE rental_completion_event (
  id uuid PRIMARY KEY,
  completion_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL UNIQUE REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  handover_id uuid NOT NULL REFERENCES vehicle_handover(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  return_id uuid NOT NULL REFERENCES vehicle_return(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  confirmed_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  completed_at timestamptz NOT NULL,
  fee_sync_status text NOT NULL DEFAULT 'PENDING' CHECK (fee_sync_status IN (
    'PENDING', 'SYNCED', 'BLOCKED_POLICY', 'FAILED'
  )),
  payout_sync_status text NOT NULL DEFAULT 'PENDING' CHECK (payout_sync_status IN (
    'PENDING', 'SYNCED', 'BLOCKED_ELIGIBILITY', 'FAILED'
  )),
  sync_attempts integer NOT NULL DEFAULT 0,
  last_sync_error text,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Immutability & Snapshot Guards
CREATE FUNCTION contract_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND ROW(NEW.snapshot_json, NEW.snapshot_hash)
    IS DISTINCT FROM ROW(OLD.snapshot_json, OLD.snapshot_hash)
  THEN
    RAISE EXCEPTION 'Issued rental contract snapshot is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rental_contract_snapshot_guard
  BEFORE UPDATE ON rental_contract
  FOR EACH ROW EXECUTE FUNCTION contract_guard_update();

CREATE FUNCTION handover_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'HANDOVER_COMPLETED' AND ROW(
    NEW.actual_at, NEW.location, NEW.odometer_km, NEW.fuel_or_battery_pct, NEW.checklist_json, NEW.provider_notes
  ) IS DISTINCT FROM ROW(
    OLD.actual_at, OLD.location, OLD.odometer_km, OLD.fuel_or_battery_pct, OLD.checklist_json, OLD.provider_notes
  ) THEN
    RAISE EXCEPTION 'Confirmed handover record is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vehicle_handover_immutable_guard
  BEFORE UPDATE ON vehicle_handover
  FOR EACH ROW EXECUTE FUNCTION handover_guard_update();

CREATE FUNCTION return_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'RETURN_COMPLETED' AND ROW(
    NEW.actual_at, NEW.location, NEW.odometer_km, NEW.fuel_or_battery_pct, NEW.checklist_json, NEW.comparison_json, NEW.provider_notes
  ) IS DISTINCT FROM ROW(
    OLD.actual_at, OLD.location, OLD.odometer_km, OLD.fuel_or_battery_pct, OLD.checklist_json, OLD.comparison_json, OLD.provider_notes
  ) THEN
    RAISE EXCEPTION 'Confirmed return record is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vehicle_return_immutable_guard
  BEFORE UPDATE ON vehicle_return
  FOR EACH ROW EXECUTE FUNCTION return_guard_update();

CREATE TRIGGER contract_delete_denied BEFORE DELETE ON rental_contract FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER contract_acceptance_immutable BEFORE UPDATE OR DELETE ON rental_contract_acceptance FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER handover_delete_denied BEFORE DELETE ON vehicle_handover FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER handover_evidence_immutable BEFORE UPDATE OR DELETE ON vehicle_handover_evidence FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER return_delete_denied BEFORE DELETE ON vehicle_return FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER return_evidence_immutable BEFORE UPDATE OR DELETE ON vehicle_return_evidence FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER completion_event_delete_denied BEFORE DELETE ON rental_completion_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

-- 7. Upgrade booking lifecycle guards to enforce Contract -> Handover -> Return -> Completion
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
    OR OLD.status='CONFIRMED' AND NEW.status='IN_PROGRESS'
    OR OLD.status='IN_PROGRESS' AND NEW.status='RETURN_PENDING_INSPECTION'
    OR OLD.status='RETURN_PENDING_INSPECTION' AND NEW.status='COMPLETED'
  ) THEN RAISE EXCEPTION 'Unsupported booking transition from % to %', OLD.status, NEW.status USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION booking_check_reservation_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.released_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM booking WHERE id=NEW.booking_id
      AND status IN ('APPROVED_AWAITING_PAYMENT','CONFIRMED','IN_PROGRESS','RETURN_PENDING_INSPECTION')
  ) THEN RAISE EXCEPTION 'Only a booking in a holding state can reserve' USING ERRCODE='23514'; END IF;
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
          AND EXISTS (SELECT 1 FROM payment_allocation a WHERE a.payment_id=p.id AND a.component_type='RENTAL_FEE' AND a.status='SUCCEEDED' AND a.paid_amount=a.expected_amount)
          AND EXISTS (SELECT 1 FROM payment_allocation a WHERE a.payment_id=p.id AND a.component_type='DEPOSIT' AND a.status='SUCCEEDED' AND a.paid_amount=a.expected_amount)
      )
    )
    OR NEW.status='IN_PROGRESS' AND (
      NOT EXISTS (SELECT 1 FROM rental_contract WHERE booking_id=NEW.id AND status='ACTIVE')
      OR NOT EXISTS (SELECT 1 FROM vehicle_handover WHERE booking_id=NEW.id AND status='HANDOVER_COMPLETED')
    )
    OR NEW.status='RETURN_PENDING_INSPECTION' AND (
      NOT EXISTS (SELECT 1 FROM vehicle_handover WHERE booking_id=NEW.id AND status='HANDOVER_COMPLETED')
      OR NOT EXISTS (SELECT 1 FROM vehicle_return WHERE booking_id=NEW.id AND status='RETURN_COMPLETED')
    )
    OR NEW.status='COMPLETED' AND (
      NOT EXISTS (SELECT 1 FROM vehicle_handover WHERE booking_id=NEW.id AND status='HANDOVER_COMPLETED')
      OR NOT EXISTS (SELECT 1 FROM vehicle_return WHERE booking_id=NEW.id AND status='RETURN_COMPLETED')
      OR NOT EXISTS (SELECT 1 FROM rental_completion_event WHERE booking_id=NEW.id)
    )
  THEN RAISE EXCEPTION 'Booking status % is inconsistent with contract/handover/return/payment state', NEW.status USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;

COMMIT;
