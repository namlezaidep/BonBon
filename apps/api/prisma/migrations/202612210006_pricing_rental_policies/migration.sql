BEGIN;
ALTER TABLE vehicle_price ADD COLUMN change_reason text;

CREATE TABLE rental_policy (
  id uuid PRIMARY KEY,
  vehicle_id uuid REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_id uuid REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  category text NOT NULL CHECK (category IN (
    'RENTER','DOCUMENTS','PICKUP','RETURN','FUEL','CLEANING','MILEAGE',
    'USE','SURCHARGE','CANCELLATION','LATE_RETURN','INCIDENT','INSURANCE','DAMAGE'
  )),
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((vehicle_id IS NULL) = (provider_id IS NULL))
);
CREATE UNIQUE INDEX rental_policy_platform_category ON rental_policy(category) WHERE vehicle_id IS NULL;
CREATE UNIQUE INDEX rental_policy_vehicle_category ON rental_policy(vehicle_id,provider_id,category) WHERE vehicle_id IS NOT NULL;

CREATE TABLE rental_policy_version (
  id uuid PRIMARY KEY,
  policy_id uuid NOT NULL REFERENCES rental_policy(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version int NOT NULL CHECK (version > 0),
  content text NOT NULL CHECK (length(trim(content)) BETWEEN 3 AND 1800),
  status text NOT NULL CHECK (status IN ('DRAFT','PENDING_APPROVAL','ACTIVE','INACTIVE','REJECTED')),
  author_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  updated_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  effective_at timestamptz,
  expires_at timestamptz,
  UNIQUE(policy_id,version),
  CHECK (status <> 'ACTIVE' OR (effective_at IS NOT NULL AND author_id <> updated_by)),
  CHECK (expires_at IS NULL OR (effective_at IS NOT NULL AND expires_at > effective_at))
);
CREATE UNIQUE INDEX rental_policy_one_active ON rental_policy_version(policy_id) WHERE status='ACTIVE';
CREATE INDEX rental_policy_review_queue ON rental_policy_version(status,updated_at DESC);

CREATE FUNCTION protect_rental_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Rental policy versions cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF ROW(NEW.id, NEW.policy_id, NEW.version, NEW.content, NEW.author_id, NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id, OLD.policy_id, OLD.version, OLD.content, OLD.author_id, OLD.created_at)
    THEN RAISE EXCEPTION 'Rental policy version content is immutable' USING ERRCODE = '23514';
  END IF;
  IF NOT ((OLD.status='DRAFT' AND NEW.status IN ('PENDING_APPROVAL','INACTIVE'))
      OR (OLD.status='PENDING_APPROVAL' AND NEW.status IN ('ACTIVE','REJECTED','INACTIVE'))
      OR (OLD.status='ACTIVE' AND NEW.status='INACTIVE'))
    THEN RAISE EXCEPTION 'Invalid rental policy transition' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'ACTIVE'
    AND ROW(NEW.effective_at,NEW.expires_at) IS DISTINCT FROM ROW(OLD.effective_at,OLD.expires_at)
    THEN RAISE EXCEPTION 'Policy effective dates already fixed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER rental_policy_version_protected BEFORE UPDATE OR DELETE ON rental_policy_version
  FOR EACH ROW EXECUTE FUNCTION protect_rental_policy_version();
CREATE TRIGGER rental_policy_identity_immutable BEFORE UPDATE OR DELETE ON rental_policy
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
COMMIT;
