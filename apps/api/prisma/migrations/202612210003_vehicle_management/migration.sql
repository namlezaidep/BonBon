BEGIN;
ALTER TABLE business ADD CONSTRAINT vehicle_business_provider_key UNIQUE (id,provider_id);
CREATE TABLE vehicle (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL,
  provider_type text NOT NULL,
  business_id uuid,
  branch_id uuid,
  created_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  manager_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  vin text NOT NULL UNIQUE CHECK (vin ~ '^[A-HJ-NPR-Z0-9]{11,17}$'),
  plate text NOT NULL,
  engine_no text,
  details jsonb NOT NULL,
  review_status text NOT NULL DEFAULT 'DRAFT' CHECK (review_status IN ('DRAFT','PENDING_REVIEW','UNDER_REVIEW','NEEDS_RESUBMISSION','APPROVED','REJECTED')),
  listing_status text NOT NULL DEFAULT 'HIDDEN' CHECK (listing_status IN ('HIDDEN','PUBLISHED','PAUSED','ARCHIVED')),
  operation_status text NOT NULL DEFAULT 'INACTIVE' CHECK (operation_status IN ('INACTIVE','READY','SUSPENDED')),
  duplicate_flags text[] NOT NULL DEFAULT ARRAY[]::text[],
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (provider_id,provider_type) REFERENCES provider(id,type) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (business_id,provider_id) REFERENCES business(id,provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (business_id,branch_id) REFERENCES business_branch(business_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((provider_type='C2C' AND business_id IS NULL AND branch_id IS NULL)
    OR (provider_type='B2C' AND business_id IS NOT NULL AND branch_id IS NOT NULL)),
  CHECK (listing_status <> 'PUBLISHED' OR (review_status='APPROVED' AND operation_status='READY' AND cardinality(duplicate_flags)=0))
);
CREATE INDEX vehicle_provider_id_branch_id_idx ON vehicle(provider_id,branch_id);
CREATE INDEX vehicle_review_status_created_at_idx ON vehicle(review_status,created_at);
CREATE INDEX vehicle_plate_idx ON vehicle(plate);
CREATE INDEX vehicle_engine_no_idx ON vehicle(engine_no);

CREATE TABLE vehicle_media (
  id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kind text NOT NULL CHECK (kind IN ('PHOTO','DOCUMENT')),
  label text NOT NULL,
  evidence_id uuid UNIQUE REFERENCES vehicle_ownership_evidence(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 4194304),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  position int NOT NULL DEFAULT 0 CHECK (position >= 0),
  is_cover boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CHECK ((kind='PHOTO' AND evidence_id IS NULL) OR (kind='DOCUMENT' AND evidence_id IS NOT NULL AND NOT is_cover))
);
CREATE INDEX vehicle_media_vehicle_id_kind_position_idx ON vehicle_media(vehicle_id,kind,position);
CREATE UNIQUE INDEX vehicle_one_cover ON vehicle_media(vehicle_id) WHERE is_cover AND removed_at IS NULL;

CREATE TABLE vehicle_event (
  id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  version int NOT NULL CHECK (version > 0),
  action text NOT NULL,
  reason text,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vehicle_event_vehicle_id_created_at_idx ON vehicle_event(vehicle_id,created_at);
CREATE TABLE vehicle_price (
  id uuid PRIMARY KEY,
  vehicle_id uuid NOT NULL REFERENCES vehicle(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  version int NOT NULL CHECK (version > 0),
  daily_price numeric(20,0) NOT NULL CHECK (daily_price > 0),
  effective_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(vehicle_id,version)
);
CREATE TRIGGER vehicle_event_immutable BEFORE UPDATE OR DELETE ON vehicle_event
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER vehicle_price_immutable BEFORE UPDATE OR DELETE ON vehicle_price
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
COMMIT;
