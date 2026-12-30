BEGIN;

-- Prompt 13: Accident, Incident & Insurance Management.
-- Lock order used by every writer: vehicle -> vehicle_incident -> child rows.

-- 1. Incident
CREATE TABLE vehicle_incident (
  id uuid PRIMARY KEY,
  incident_code text NOT NULL UNIQUE,
  request_key uuid NOT NULL,
  reporter_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reporter_role text NOT NULL CHECK (reporter_role IN ('CUSTOMER','PROVIDER','STAFF')),
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  business_id uuid REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  branch_id uuid REFERENCES business_branch(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid REFERENCES booking(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  customer_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  contract_id uuid REFERENCES rental_contract(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  handover_id uuid REFERENCES vehicle_handover(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  return_id uuid REFERENCES vehicle_return(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  category text NOT NULL CHECK (category IN (
    'TRAFFIC_ACCIDENT','VEHICLE_COLLISION','VEHICLE_DAMAGE','MECHANICAL_FAILURE','TIRE_OR_WHEEL_ISSUE',
    'THEFT_OR_LOSS','DOCUMENT_OR_ACCESSORY_ISSUE','SAFETY_ISSUE','OTHER')),
  reported_severity text NOT NULL CHECK (reported_severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  severity text NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  status text NOT NULL DEFAULT 'REPORTED' CHECK (status IN (
    'REPORTED','ACKNOWLEDGED','TRIAGED','INVESTIGATING','WAITING_FOR_EVIDENCE','WAITING_FOR_PROVIDER',
    'WAITING_FOR_CUSTOMER','INSURANCE_REVIEW','RESOLUTION_PENDING','RESOLVED','CLOSED','REOPENED','CANCELLED')),
  occurred_at timestamptz,
  occurred_precision text NOT NULL DEFAULT 'UNKNOWN' CHECK (occurred_precision IN ('EXACT','ESTIMATED','UNKNOWN')),
  location text,
  description text,
  vehicle_drivable text NOT NULL DEFAULT 'UNKNOWN' CHECK (vehicle_drivable IN ('YES','NO','UNKNOWN')),
  -- Minimal status only. No health data, names or counts of injured people.
  injury_status text NOT NULL DEFAULT 'UNKNOWN' CHECK (injury_status IN ('NONE_REPORTED','REPORTED','UNKNOWN')),
  authority_contacted text NOT NULL DEFAULT 'UNKNOWN' CHECK (authority_contacted IN ('YES','NO','UNKNOWN')),
  insurer_contacted text NOT NULL DEFAULT 'UNKNOWN' CHECK (insurer_contacted IN ('YES','NO','UNKNOWN')),
  responsibility_status text NOT NULL DEFAULT 'NOT_ASSESSED' CHECK (responsibility_status IN (
    'NOT_ASSESSED','UNDER_REVIEW','DETERMINED_BY_AUTHORIZED_PARTY','DISPUTED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  acknowledged_at timestamptz,
  escalated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, request_key),
  CHECK ((occurred_at IS NULL) = (occurred_precision = 'UNKNOWN')),
  CHECK ((booking_id IS NULL) = (customer_id IS NULL)),
  CHECK ((business_id IS NULL) = (branch_id IS NULL))
);
CREATE INDEX incident_customer_idx ON vehicle_incident(customer_id, created_at DESC);
CREATE INDEX incident_provider_idx ON vehicle_incident(provider_id, branch_id, created_at DESC);
CREATE INDEX incident_vehicle_idx ON vehicle_incident(vehicle_id, created_at DESC);
CREATE INDEX incident_booking_idx ON vehicle_incident(booking_id);
CREATE INDEX incident_queue_idx ON vehicle_incident(status, severity, created_at DESC);

CREATE TABLE incident_event (
  id uuid PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text,
  actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER','STAFF','FINANCE','SYSTEM')),
  audience text NOT NULL DEFAULT 'INTERNAL' CHECK (audience IN ('ALL','PROVIDER','INTERNAL')),
  reason text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX incident_event_idx ON incident_event(incident_id, created_at DESC);

CREATE TABLE incident_assignment (
  id uuid PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  scope text NOT NULL CHECK (scope IN ('BONBON','PROVIDER')),
  assignee_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  assigned_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX incident_assignment_active_idx ON incident_assignment(incident_id, scope) WHERE ended_at IS NULL;

-- 2. Insurance policy (documents describe cover; the platform never concludes that a loss is covered)
CREATE TABLE vehicle_insurance_policy (
  id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  business_id uuid REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  branch_id uuid REFERENCES business_branch(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  insurer_name text NOT NULL,
  policy_number text NOT NULL,
  insurance_type text NOT NULL CHECK (insurance_type IN ('MANDATORY_LIABILITY','VOLUNTARY_MOTOR','OTHER')),
  insured_party text NOT NULL,
  effective_date date NOT NULL,
  expiration_date date NOT NULL,
  coverage_summary text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED','EXPIRED','REQUIRES_REVIEW')),
  verified_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  verified_at timestamptz,
  review_note text,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expiration_date > effective_date),
  CHECK (status <> 'VERIFIED' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX insurance_policy_identity_idx
  ON vehicle_insurance_policy(vehicle_id, lower(insurer_name), upper(policy_number)) WHERE status <> 'REJECTED';
CREATE INDEX insurance_policy_status_idx ON vehicle_insurance_policy(status, created_at DESC);

-- 3. Claim
CREATE TABLE insurance_claim (
  id uuid PRIMARY KEY,
  claim_code text NOT NULL UNIQUE,
  request_key uuid NOT NULL,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_id uuid NOT NULL REFERENCES vehicle_insurance_policy(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_snapshot jsonb NOT NULL,
  insurer_reference text,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT','READY_TO_SUBMIT','SUBMITTED','ACKNOWLEDGED','UNDER_REVIEW','MORE_INFORMATION_REQUIRED',
    'APPROVED','PARTIALLY_APPROVED','REJECTED','PAID','CLOSED','CANCELLED')),
  currency text NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  claimed_amount numeric(20,0) CHECK (claimed_amount > 0),
  confirmed_amount numeric(20,0) CHECK (confirmed_amount > 0),
  received_amount numeric(20,0) CHECK (received_amount > 0),
  notes text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by, request_key),
  CHECK (confirmed_amount IS NULL OR (confirmed_amount <= claimed_amount
    AND status IN ('APPROVED','PARTIALLY_APPROVED','PAID','CLOSED'))),
  CHECK (received_amount IS NULL OR (received_amount <= confirmed_amount AND status IN ('PAID','CLOSED'))),
  CHECK (status NOT IN ('APPROVED','PARTIALLY_APPROVED','PAID') OR confirmed_amount IS NOT NULL),
  CHECK (status <> 'PAID' OR received_amount IS NOT NULL),
  CHECK (status IN ('DRAFT','CANCELLED') OR claimed_amount IS NOT NULL)
);
CREATE UNIQUE INDEX insurance_claim_open_idx ON insurance_claim(incident_id, policy_id) WHERE status NOT IN ('CLOSED','CANCELLED');
CREATE INDEX insurance_claim_status_idx ON insurance_claim(status, created_at DESC);

CREATE TABLE insurance_claim_event (
  id uuid PRIMARY KEY,
  claim_id uuid NOT NULL REFERENCES insurance_claim(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX insurance_claim_event_idx ON insurance_claim_event(claim_id, created_at DESC);

-- 4. Evidence: metadata is separate from bytes so object storage can be added as another backend later.
CREATE TABLE evidence_blob (
  key uuid PRIMARY KEY,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 4194304)
);
CREATE TABLE case_evidence (
  id uuid PRIMARY KEY,
  incident_id uuid REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  claim_id uuid REFERENCES insurance_claim(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  policy_id uuid REFERENCES vehicle_insurance_policy(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  -- VIDEO is deliberately absent: deferred until object storage is approved.
  kind text NOT NULL CHECK (kind IN (
    'VEHICLE_PHOTO','DAMAGE_PHOTO','POLICE_REPORT','INSURANCE_DOCUMENT','REPAIR_ESTIMATE','REPAIR_INVOICE',
    'WITNESS_STATEMENT','OTHER_DOCUMENT')),
  label text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 4194304),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_backend text NOT NULL DEFAULT 'DATABASE' CHECK (storage_backend IN ('DATABASE')),
  storage_key text NOT NULL UNIQUE,
  supersedes_id uuid UNIQUE REFERENCES case_evidence(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  uploader_role text NOT NULL CHECK (uploader_role IN ('CUSTOMER','PROVIDER','STAFF')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (num_nonnulls(incident_id, policy_id) = 1),
  CHECK (claim_id IS NULL OR incident_id IS NOT NULL)
);
CREATE UNIQUE INDEX case_evidence_incident_hash_idx ON case_evidence(incident_id, uploaded_by, kind, sha256) WHERE incident_id IS NOT NULL;
CREATE INDEX case_evidence_incident_idx ON case_evidence(incident_id, created_at DESC);
CREATE INDEX case_evidence_policy_idx ON case_evidence(policy_id, created_at DESC);

-- 5. Vehicle safety: independent of vehicle.operation_status; closing an incident never releases a flag.
CREATE TABLE vehicle_safety_flag (
  id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  operational_state text NOT NULL CHECK (operational_state IN (
    'UNDER_INSPECTION','TEMPORARILY_UNAVAILABLE','REPAIRING','SAFETY_REVIEW_REQUIRED')),
  reason text NOT NULL,
  automatic boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  release_reason text,
  release_evidence_id uuid REFERENCES case_evidence(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  released_at timestamptz,
  CHECK (num_nonnulls(released_by, release_reason, release_evidence_id, released_at) IN (0,4))
);
CREATE UNIQUE INDEX vehicle_safety_flag_active_idx ON vehicle_safety_flag(vehicle_id, incident_id) WHERE released_at IS NULL;
CREATE INDEX vehicle_safety_flag_vehicle_idx ON vehicle_safety_flag(vehicle_id, created_at DESC);

-- 6. Costs, recoveries and resolutions. These are case records and never post to the finance ledger.
CREATE TABLE incident_cost_record (
  id uuid PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN (
    'REPAIR_ESTIMATE','REPAIR_INVOICE','TOWING','OTHER_COST','CUSTOMER_PAYMENT','PROVIDER_CONTRIBUTION')),
  amount numeric(20,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  description text NOT NULL,
  evidence_id uuid NOT NULL REFERENCES case_evidence(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ledger_transaction_id uuid REFERENCES finance_ledger_transaction(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  supersedes_id uuid UNIQUE REFERENCES incident_cost_record(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX incident_cost_idx ON incident_cost_record(incident_id, created_at DESC);
-- One ledger transaction cannot back two recoveries.
CREATE UNIQUE INDEX incident_cost_ledger_idx ON incident_cost_record(ledger_transaction_id) WHERE ledger_transaction_id IS NOT NULL;

CREATE TABLE incident_resolution (
  id uuid PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  sequence integer NOT NULL CHECK (sequence > 0),
  summary text NOT NULL,
  decision_source text NOT NULL CHECK (decision_source IN (
    'INSURANCE_PROVIDER','COMPETENT_AUTHORITY','PARTY_AGREEMENT','BONBON_CASE_CLOSURE')),
  decided_by text NOT NULL,
  decided_at timestamptz NOT NULL,
  basis text NOT NULL,
  evidence_id uuid NOT NULL REFERENCES case_evidence(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  responsibility_status text NOT NULL CHECK (responsibility_status IN (
    'NOT_ASSESSED','UNDER_REVIEW','DETERMINED_BY_AUTHORIZED_PARTY','DISPUTED')),
  compensation_amount numeric(20,0) CHECK (compensation_amount > 0),
  recorded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (incident_id, sequence),
  -- BonBon closing a case is not an authority on liability or compensation.
  CHECK (decision_source <> 'BONBON_CASE_CLOSURE'
    OR (responsibility_status <> 'DETERMINED_BY_AUTHORIZED_PARTY' AND compensation_amount IS NULL))
);

-- 7. Deposit deductions keep their own workflow; an incident only adds a reference.
ALTER TABLE deposit_deduction ADD COLUMN incident_id uuid REFERENCES vehicle_incident(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX deposit_deduction_incident_idx ON deposit_deduction(incident_id) WHERE incident_id IS NOT NULL;
CREATE FUNCTION deduction_incident_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.incident_id IS DISTINCT FROM OLD.incident_id THEN
    RAISE EXCEPTION 'Deduction incident link is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.incident_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM vehicle_incident WHERE id=NEW.incident_id AND booking_id=NEW.booking_id
  ) THEN RAISE EXCEPTION 'Deduction and incident must share a booking' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER deduction_incident_link BEFORE INSERT OR UPDATE OF incident_id ON deposit_deduction
  FOR EACH ROW EXECUTE FUNCTION deduction_incident_guard();

-- 8. State machine and immutability guards
CREATE FUNCTION incident_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id,NEW.incident_code,NEW.request_key,NEW.reporter_id,NEW.reporter_role,NEW.vehicle_id,NEW.provider_id,NEW.business_id,
    NEW.branch_id,NEW.booking_id,NEW.customer_id,NEW.reported_severity,NEW.description,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.incident_code,OLD.request_key,OLD.reporter_id,OLD.reporter_role,OLD.vehicle_id,OLD.provider_id,OLD.business_id,
    OLD.branch_id,OLD.booking_id,OLD.customer_id,OLD.reported_severity,OLD.description,OLD.created_at)
  THEN RAISE EXCEPTION 'Original incident report is immutable' USING ERRCODE='23514'; END IF;
  IF NEW.version <= OLD.version THEN RAISE EXCEPTION 'Incident version must increase' USING ERRCODE='23514'; END IF;
  IF NEW.status<>OLD.status AND NOT (
    OLD.status='REPORTED' AND NEW.status IN ('ACKNOWLEDGED','CANCELLED')
    OR OLD.status='ACKNOWLEDGED' AND NEW.status IN ('TRIAGED','CANCELLED')
    OR OLD.status='TRIAGED' AND NEW.status IN ('INVESTIGATING','WAITING_FOR_EVIDENCE','WAITING_FOR_PROVIDER','WAITING_FOR_CUSTOMER','INSURANCE_REVIEW','RESOLUTION_PENDING','CANCELLED')
    OR OLD.status IN ('INVESTIGATING','WAITING_FOR_EVIDENCE','WAITING_FOR_PROVIDER','WAITING_FOR_CUSTOMER','INSURANCE_REVIEW','REOPENED')
      AND NEW.status IN ('INVESTIGATING','WAITING_FOR_EVIDENCE','WAITING_FOR_PROVIDER','WAITING_FOR_CUSTOMER','INSURANCE_REVIEW','RESOLUTION_PENDING')
    OR OLD.status='RESOLUTION_PENDING' AND NEW.status IN ('INVESTIGATING','WAITING_FOR_EVIDENCE','INSURANCE_REVIEW','RESOLVED')
    OR OLD.status='RESOLVED' AND NEW.status IN ('CLOSED','REOPENED')
    OR OLD.status='CLOSED' AND NEW.status='REOPENED'
  ) THEN RAISE EXCEPTION 'Unsupported incident transition from % to %', OLD.status, NEW.status USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER incident_update_guard BEFORE UPDATE ON vehicle_incident FOR EACH ROW EXECUTE FUNCTION incident_guard_update();

CREATE FUNCTION insurance_claim_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id,NEW.claim_code,NEW.request_key,NEW.incident_id,NEW.policy_id,NEW.policy_snapshot,NEW.currency,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.claim_code,OLD.request_key,OLD.incident_id,OLD.policy_id,OLD.policy_snapshot,OLD.currency,OLD.created_by,OLD.created_at)
  THEN RAISE EXCEPTION 'Claim identity and policy snapshot are immutable' USING ERRCODE='23514'; END IF;
  IF NEW.version <= OLD.version THEN RAISE EXCEPTION 'Claim version must increase' USING ERRCODE='23514'; END IF;
  IF NEW.claimed_amount IS DISTINCT FROM OLD.claimed_amount AND OLD.status NOT IN ('DRAFT','MORE_INFORMATION_REQUIRED')
  THEN RAISE EXCEPTION 'Submitted claim amount is locked' USING ERRCODE='23514'; END IF;
  IF NEW.status<>OLD.status AND NOT (
    OLD.status='DRAFT' AND NEW.status IN ('READY_TO_SUBMIT','CANCELLED')
    OR OLD.status='READY_TO_SUBMIT' AND NEW.status IN ('DRAFT','SUBMITTED','CANCELLED')
    OR OLD.status='SUBMITTED' AND NEW.status IN ('ACKNOWLEDGED','UNDER_REVIEW','MORE_INFORMATION_REQUIRED','CANCELLED')
    OR OLD.status='ACKNOWLEDGED' AND NEW.status IN ('UNDER_REVIEW','MORE_INFORMATION_REQUIRED','CANCELLED')
    OR OLD.status='UNDER_REVIEW' AND NEW.status IN ('MORE_INFORMATION_REQUIRED','APPROVED','PARTIALLY_APPROVED','REJECTED','CANCELLED')
    OR OLD.status='MORE_INFORMATION_REQUIRED' AND NEW.status IN ('UNDER_REVIEW','CANCELLED')
    OR OLD.status IN ('APPROVED','PARTIALLY_APPROVED') AND NEW.status IN ('UNDER_REVIEW','PAID','CLOSED')
    OR OLD.status='REJECTED' AND NEW.status IN ('UNDER_REVIEW','CLOSED')
    OR OLD.status='PAID' AND NEW.status='CLOSED'
  ) THEN RAISE EXCEPTION 'Unsupported claim transition from % to %', OLD.status, NEW.status USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER insurance_claim_update_guard BEFORE UPDATE ON insurance_claim FOR EACH ROW EXECUTE FUNCTION insurance_claim_guard_update();

CREATE FUNCTION safety_flag_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.released_at IS NOT NULL OR ROW(NEW.id,NEW.vehicle_id,NEW.incident_id,NEW.reason,NEW.automatic,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.vehicle_id,OLD.incident_id,OLD.reason,OLD.automatic,OLD.created_by,OLD.created_at)
  THEN RAISE EXCEPTION 'Safety flag origin and released flags are immutable' USING ERRCODE='23514'; END IF;
  IF NEW.release_evidence_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM case_evidence WHERE id=NEW.release_evidence_id AND incident_id=NEW.incident_id
  ) THEN RAISE EXCEPTION 'Release evidence must belong to the incident' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER safety_flag_update_guard BEFORE UPDATE ON vehicle_safety_flag FOR EACH ROW EXECUTE FUNCTION safety_flag_guard_update();

CREATE FUNCTION incident_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL OR
    ROW(NEW.id,NEW.incident_id,NEW.scope,NEW.assignee_id,NEW.assigned_by,NEW.reason,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.incident_id,OLD.scope,OLD.assignee_id,OLD.assigned_by,OLD.reason,OLD.created_at)
  THEN RAISE EXCEPTION 'Assignments can only be ended' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER incident_assignment_update_guard BEFORE UPDATE ON incident_assignment FOR EACH ROW EXECUTE FUNCTION incident_assignment_guard();

CREATE TRIGGER incident_delete_denied BEFORE DELETE ON vehicle_incident FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER incident_event_immutable BEFORE UPDATE OR DELETE ON incident_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER incident_assignment_delete_denied BEFORE DELETE ON incident_assignment FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER insurance_policy_delete_denied BEFORE DELETE ON vehicle_insurance_policy FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER insurance_claim_delete_denied BEFORE DELETE ON insurance_claim FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER insurance_claim_event_immutable BEFORE UPDATE OR DELETE ON insurance_claim_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER evidence_blob_immutable BEFORE UPDATE OR DELETE ON evidence_blob FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER case_evidence_immutable BEFORE UPDATE OR DELETE ON case_evidence FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER safety_flag_delete_denied BEFORE DELETE ON vehicle_safety_flag FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER incident_cost_immutable BEFORE UPDATE OR DELETE ON incident_cost_record FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER incident_resolution_immutable BEFORE UPDATE OR DELETE ON incident_resolution FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

-- 9. An unsafe vehicle takes no new booking, no new hold and no handover.
-- Services check under the vehicle row lock; these triggers are the backstop for any other writer.
CREATE FUNCTION reject_unsafe_vehicle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM vehicle_safety_flag WHERE vehicle_id=NEW.vehicle_id AND released_at IS NULL)
  THEN RAISE EXCEPTION 'Vehicle has an active safety flag' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER booking_vehicle_safe BEFORE INSERT ON booking FOR EACH ROW EXECUTE FUNCTION reject_unsafe_vehicle();
CREATE TRIGGER booking_reservation_vehicle_safe BEFORE INSERT ON booking_reservation FOR EACH ROW EXECUTE FUNCTION reject_unsafe_vehicle();
CREATE TRIGGER booking_start_vehicle_safe BEFORE UPDATE OF status ON booking FOR EACH ROW
  WHEN (NEW.status='IN_PROGRESS' AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION reject_unsafe_vehicle();

-- 10. Same definition as 202612210005 plus the safety condition: hides from search, quote, booking and approval.
CREATE OR REPLACE VIEW public_vehicle_catalog AS
SELECT v.id, v.provider_type, v.updated_at,
       CASE WHEN v.provider_type = 'B2C' THEN b.legal_name END AS provider_name,
       jsonb_strip_nulls(jsonb_build_object(
         'brand', v.details->'brand', 'model', v.details->'model',
         'trimName', v.details->'trimName', 'year', v.details->'year',
         'category', v.details->'category', 'seats', v.details->'seats',
         'color', v.details->'color', 'fuel', v.details->'fuel',
         'transmission', v.details->'transmission', 'pickupLocation', v.details->'pickupLocation',
         'condition', v.details->'condition', 'features', v.details->'features',
         'handoverRules', v.details->'handoverRules', 'usageLimits', v.details->'usageLimits',
         'engineSpec', v.details->'engineSpec', 'fuelConsumption', v.details->'fuelConsumption',
         'drivetrain', v.details->'drivetrain'
       )) AS details,
       vp.daily_price, vp.id AS price_id, vp.effective_at AS price_effective_at, photo.id AS cover_id
FROM vehicle v
JOIN provider p ON p.id = v.provider_id AND p.status = 'APPROVED'
JOIN account a ON a.id = p.owner_account_id AND a.status = 'ACTIVE'
LEFT JOIN c2c_host h ON h.provider_id = p.id
LEFT JOIN business b ON b.provider_id = p.id
LEFT JOIN business_branch branch ON branch.id = v.branch_id
JOIN LATERAL (
  SELECT evidence_id FROM vehicle_operator_relationship
  WHERE vehicle_ref_id = v.id AND status = 'ACTIVE' AND ended_at IS NULL
    AND provider_id = p.id AND effective_at <= CURRENT_TIMESTAMP
    AND business_branch_id IS NOT DISTINCT FROM v.branch_id
  LIMIT 1
) op ON true
JOIN vehicle_ownership_evidence e ON e.id = op.evidence_id AND e.provider_id = p.id
  AND e.vehicle_ref_id = v.id AND e.verification_status = 'APPROVED'
  AND (e.valid_from IS NULL OR e.valid_from <= CURRENT_TIMESTAMP)
  AND (e.valid_until IS NULL OR e.valid_until > CURRENT_TIMESTAMP)
JOIN vehicle_media photo ON photo.vehicle_id = v.id AND photo.kind = 'PHOTO'
  AND photo.is_cover AND photo.removed_at IS NULL
JOIN LATERAL (
  SELECT id, daily_price, effective_at FROM vehicle_price
  WHERE vehicle_id = v.id AND effective_at <= CURRENT_TIMESTAMP
  ORDER BY version DESC LIMIT 1
) vp ON true
WHERE v.review_status = 'APPROVED' AND v.listing_status = 'PUBLISHED' AND v.operation_status = 'READY'
  AND cardinality(v.duplicate_flags) = 0
  AND (
    (v.provider_type = 'C2C' AND h.registration_status = 'APPROVED' AND h.verification_status = 'APPROVED'
      AND (SELECT hv.status = 'APPROVED' AND (hv.expires_at IS NULL OR hv.expires_at > CURRENT_TIMESTAMP)
        FROM host_verification hv WHERE hv.host_id = h.id ORDER BY hv.version DESC LIMIT 1))
    OR (v.provider_type = 'B2C' AND b.registration_status = 'APPROVED'
      AND b.verification_status = 'APPROVED' AND branch.status = 'ACTIVE'
      AND (SELECT bv.status = 'APPROVED' AND (bv.expires_at IS NULL OR bv.expires_at > CURRENT_TIMESTAMP)
        FROM business_verification bv WHERE bv.business_id = b.id ORDER BY bv.version DESC LIMIT 1))
  )
  AND NULLIF(btrim(v.details->>'brand'), '') IS NOT NULL
  AND NULLIF(btrim(v.details->>'model'), '') IS NOT NULL
  AND NULLIF(btrim(v.details->>'category'), '') IS NOT NULL
  AND NULLIF(btrim(v.details->>'transmission'), '') IS NOT NULL
  AND NULLIF(btrim(v.details->>'fuel'), '') IS NOT NULL
  AND NULLIF(btrim(v.details->>'pickupLocation'), '') IS NOT NULL
  AND jsonb_typeof(v.details->'seats') = 'number'
  AND NOT EXISTS (SELECT 1 FROM vehicle_safety_flag sf WHERE sf.vehicle_id = v.id AND sf.released_at IS NULL);

COMMIT;
