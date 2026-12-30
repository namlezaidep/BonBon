BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE account ADD COLUMN rental_restricted_at timestamptz;

CREATE TABLE booking (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  request_key uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  business_id uuid REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  branch_id uuid,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  pickup_location text NOT NULL CHECK (length(trim(pickup_location)) > 0),
  vehicle_label text NOT NULL,
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN (
    'REQUESTED','REJECTED','APPROVED_AWAITING_PAYMENT','EXPIRED','CANCELLED','CONFIRMED','IN_PROGRESS','COMPLETED'
  )),
  clock_status text NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (clock_status IN (
    'NOT_APPLICABLE','PENDING_COMMIT_TIMESTAMP','READY','CLOCK_EXCEPTION'
  )),
  clock_checked_at timestamptz,
  approved_at timestamptz,
  payment_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(customer_id,request_key),
  UNIQUE(id,vehicle_id,start_at,end_at),
  FOREIGN KEY (business_id,provider_id) REFERENCES business(id,provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (business_id,branch_id) REFERENCES business_branch(business_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (start_at < end_at),
  CHECK ((business_id IS NULL) = (branch_id IS NULL)),
  CHECK ((clock_status='READY' AND approved_at IS NOT NULL AND payment_expires_at=approved_at+interval '30 minutes')
    OR (clock_status<>'READY' AND approved_at IS NULL AND payment_expires_at IS NULL)),
  CHECK (status <> 'APPROVED_AWAITING_PAYMENT' OR clock_status <> 'NOT_APPLICABLE')
);
CREATE INDEX booking_customer_created_idx ON booking(customer_id,created_at DESC);
CREATE INDEX booking_provider_branch_status_idx ON booking(provider_id,branch_id,status,created_at DESC);
CREATE INDEX booking_vehicle_status_idx ON booking(vehicle_id,status);
CREATE INDEX booking_expiry_idx ON booking(payment_expires_at,id) WHERE status='APPROVED_AWAITING_PAYMENT' AND clock_status='READY';
CREATE INDEX booking_clock_recovery_idx ON booking(clock_checked_at,id)
  WHERE status='APPROVED_AWAITING_PAYMENT' AND clock_status IN ('PENDING_COMMIT_TIMESTAMP','CLOCK_EXCEPTION');

CREATE TABLE booking_price_snapshot (
  booking_id uuid PRIMARY KEY REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  price_version_id uuid NOT NULL REFERENCES vehicle_price(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  price_version integer NOT NULL CHECK (price_version > 0),
  price_effective_at timestamptz NOT NULL,
  snapshot_at timestamptz NOT NULL,
  daily_price numeric(20,0) NOT NULL CHECK (daily_price > 0),
  rental_days integer NOT NULL CHECK (rental_days BETWEEN 1 AND 30),
  rent_amount numeric(20,0) NOT NULL CHECK (rent_amount=daily_price*rental_days),
  currency text NOT NULL CHECK (currency='VND'),
  deposit_amount numeric(20,0),
  deposit_policy_version_id uuid,
  CHECK ((deposit_amount IS NULL AND deposit_policy_version_id IS NULL)
    OR (deposit_amount IS NOT NULL AND deposit_amount >= 0 AND deposit_policy_version_id IS NOT NULL))
);

CREATE TABLE booking_policy_snapshot (
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_version_id uuid NOT NULL REFERENCES rental_policy_version(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_id uuid NOT NULL REFERENCES rental_policy(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  category text NOT NULL,
  content text NOT NULL,
  source text NOT NULL CHECK (source IN ('PLATFORM','PROVIDER')),
  effective_at timestamptz NOT NULL,
  expires_at timestamptz,
  PRIMARY KEY(booking_id,policy_version_id)
);
CREATE TABLE booking_approval_marker (
  booking_id uuid PRIMARY KEY REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE booking_reservation (
  booking_id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  UNIQUE(booking_id,vehicle_id,start_at,end_at),
  FOREIGN KEY (booking_id,vehicle_id,start_at,end_at)
    REFERENCES booking(id,vehicle_id,start_at,end_at) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (start_at < end_at),
  CONSTRAINT booking_reservation_no_overlap EXCLUDE USING gist (
    vehicle_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&
  ) WHERE (released_at IS NULL)
);
CREATE TABLE booking_event (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  correlation_id uuid NOT NULL,
  audience text NOT NULL CHECK (audience IN ('BOTH','PROVIDER','SYSTEM')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_event_history_idx ON booking_event(booking_id,created_at DESC);

CREATE FUNCTION booking_require_snapshots() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM booking_price_snapshot WHERE booking_id=NEW.id)
    OR NOT EXISTS (SELECT 1 FROM booking_policy_snapshot WHERE booking_id=NEW.id)
    THEN RAISE EXCEPTION 'Booking snapshots are required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER booking_snapshot_required AFTER INSERT ON booking
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION booking_require_snapshots();

CREATE FUNCTION booking_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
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
    OR OLD.status='APPROVED_AWAITING_PAYMENT' AND NEW.status='EXPIRED' AND NEW.clock_status='READY'
  ) THEN RAISE EXCEPTION 'Unsupported booking transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER booking_scope_guard BEFORE UPDATE ON booking FOR EACH ROW EXECUTE FUNCTION booking_guard_update();

CREATE FUNCTION booking_require_hold_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='APPROVED_AWAITING_PAYMENT' AND (
      NOT EXISTS (SELECT 1 FROM booking_approval_marker WHERE booking_id=NEW.id)
      OR NOT EXISTS (SELECT 1 FROM booking_reservation WHERE booking_id=NEW.id AND released_at IS NULL))
    OR NEW.status='EXPIRED' AND EXISTS (SELECT 1 FROM booking_reservation WHERE booking_id=NEW.id AND released_at IS NULL)
  THEN RAISE EXCEPTION 'Booking status and reservation are inconsistent' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER booking_hold_state AFTER UPDATE OF status ON booking
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION booking_require_hold_state();

CREATE FUNCTION booking_protect_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Reservation history is immutable' USING ERRCODE='23514';
  END IF;
  IF ROW(NEW.booking_id,NEW.vehicle_id,NEW.start_at,NEW.end_at,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.booking_id,OLD.vehicle_id,OLD.start_at,OLD.end_at,OLD.created_at)
    OR OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
    OR NOT EXISTS (SELECT 1 FROM booking WHERE id=NEW.booking_id AND status='EXPIRED')
    THEN RAISE EXCEPTION 'Reservation can only be released for an expired booking' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER booking_reservation_guard BEFORE UPDATE OR DELETE ON booking_reservation
  FOR EACH ROW EXECUTE FUNCTION booking_protect_reservation();
CREATE TRIGGER booking_delete_denied BEFORE DELETE ON booking FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER booking_price_immutable BEFORE UPDATE OR DELETE ON booking_price_snapshot FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER booking_policy_immutable BEFORE UPDATE OR DELETE ON booking_policy_snapshot FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER booking_marker_immutable BEFORE UPDATE OR DELETE ON booking_approval_marker FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER booking_event_immutable BEFORE UPDATE OR DELETE ON booking_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
COMMIT;
