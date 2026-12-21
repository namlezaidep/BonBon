BEGIN;

-- Unified provider tenant anchor (C2C or B2C)
CREATE TABLE provider (
  id uuid PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('C2C', 'B2C')),
  owner_account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL CHECK (status IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'SUSPENDED')),
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, type)
);
CREATE UNIQUE INDEX one_c2c_provider_per_account ON provider(owner_account_id) WHERE type = 'C2C';
CREATE INDEX provider_owner_type_idx ON provider(owner_account_id, type);

-- C2C Host
CREATE TABLE c2c_host (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL UNIQUE,
  provider_type text NOT NULL DEFAULT 'C2C' CHECK (provider_type = 'C2C'),
  account_id uuid NOT NULL UNIQUE REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  legal_full_name text NOT NULL CHECK (length(btrim(legal_full_name)) >= 2),
  bio text,
  city text,
  registration_status text NOT NULL CHECK (registration_status IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'SUSPENDED')),
  verification_status text NOT NULL CHECK (verification_status IN ('DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED')),
  submitted_at timestamptz,
  verified_at timestamptz,
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, provider_type),
  FOREIGN KEY (provider_id, provider_type) REFERENCES provider(id, type) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX c2c_host_status_idx ON c2c_host(registration_status, verification_status);

CREATE TABLE host_verification (
  id uuid PRIMARY KEY,
  host_id uuid NOT NULL REFERENCES c2c_host(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version int NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED')),
  applicant_note text,
  reviewer_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  decision_reason text,
  submitted_at timestamptz,
  decided_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (host_id, version),
  CHECK (status NOT IN ('APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED') OR (reviewer_id IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status NOT IN ('REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED') OR (decision_reason IS NOT NULL AND length(btrim(decision_reason)) > 0)),
  CHECK (expires_at IS NULL OR decided_at IS NULL OR expires_at > decided_at)
);
CREATE INDEX host_verification_queue_idx ON host_verification(status, submitted_at);

CREATE TABLE host_verification_document (
  id uuid PRIMARY KEY,
  verification_id uuid NOT NULL REFERENCES host_verification(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF', 'SUPPORTING_EVIDENCE_REF')),
  display_label text NOT NULL CHECK (length(btrim(display_label)) >= 1),
  storage_key text NOT NULL UNIQUE CHECK (length(btrim(storage_key)) >= 8),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX host_verif_doc_idx ON host_verification_document(verification_id, kind);

CREATE TABLE host_verification_history (
  id uuid PRIMARY KEY,
  verification_id uuid NOT NULL REFERENCES host_verification(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  from_status text,
  to_status text NOT NULL,
  reason text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX host_verif_history_idx ON host_verification_history(verification_id, at);

-- B2C Business
CREATE TABLE business (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL UNIQUE,
  provider_type text NOT NULL DEFAULT 'B2C' CHECK (provider_type = 'B2C'),
  created_by_account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  legal_name text NOT NULL CHECK (length(btrim(legal_name)) >= 2),
  tax_code text NOT NULL UNIQUE CHECK (tax_code ~ '^[0-9A-Z-]{8,20}$'),
  registered_address text NOT NULL CHECK (length(btrim(registered_address)) >= 5),
  representative_name text NOT NULL CHECK (length(btrim(representative_name)) >= 2),
  contact_email text,
  contact_phone text,
  registration_status text NOT NULL CHECK (registration_status IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'SUSPENDED')),
  verification_status text NOT NULL CHECK (verification_status IN ('DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED')),
  submitted_at timestamptz,
  verified_at timestamptz,
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, provider_type),
  FOREIGN KEY (provider_id, provider_type) REFERENCES provider(id, type) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX business_status_idx ON business(registration_status, verification_status);

CREATE TABLE business_verification (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version int NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED')),
  applicant_note text,
  reviewer_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  decision_reason text,
  submitted_at timestamptz,
  decided_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, version),
  CHECK (status NOT IN ('APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED') OR (reviewer_id IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status NOT IN ('REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED') OR (decision_reason IS NOT NULL AND length(btrim(decision_reason)) > 0)),
  CHECK (expires_at IS NULL OR decided_at IS NULL OR expires_at > decided_at)
);
CREATE INDEX business_verification_queue_idx ON business_verification(status, submitted_at);

CREATE TABLE business_verification_document (
  id uuid PRIMARY KEY,
  verification_id uuid NOT NULL REFERENCES business_verification(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('BUSINESS_REGISTRATION_REF', 'LEGAL_REPRESENTATIVE_REF', 'BUSINESS_RIGHT_TO_OPERATE_REF', 'VEHICLE_EXPLOITATION_RIGHT_REF', 'SUPPORTING_EVIDENCE_REF')),
  display_label text NOT NULL CHECK (length(btrim(display_label)) >= 1),
  storage_key text NOT NULL UNIQUE CHECK (length(btrim(storage_key)) >= 8),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_verif_doc_idx ON business_verification_document(verification_id, kind);

CREATE TABLE business_verification_history (
  id uuid PRIMARY KEY,
  verification_id uuid NOT NULL REFERENCES business_verification(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  from_status text,
  to_status text NOT NULL,
  reason text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_verif_history_idx ON business_verification_history(verification_id, at);

-- B2C Branches (B1.10)
CREATE TABLE business_branch (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  name text NOT NULL CHECK (length(btrim(name)) >= 2),
  address text NOT NULL CHECK (length(btrim(address)) >= 5),
  phone text,
  manager_account_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  deactivated_at timestamptz,
  deactivated_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  deactivation_reason text,
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code),
  UNIQUE (business_id, id)
);
CREATE INDEX business_branch_status_idx ON business_branch(business_id, status);

-- B2C Employees & Contextual Branch Role Assignments (B1.9, B1.12)
CREATE TABLE business_employee (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  is_owner boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  suspended_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, account_id),
  UNIQUE (business_id, id)
);
CREATE INDEX business_employee_account_idx ON business_employee(account_id, status);

CREATE TABLE branch_employee_assignment (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  position text NOT NULL CHECK (position IN ('OWNER', 'MANAGER', 'VEHICLE_MANAGER', 'BOOKING_STAFF', 'HANDOVER_STAFF')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  granted_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  effective_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, employee_id) REFERENCES business_employee(business_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (business_id, branch_id) REFERENCES business_branch(business_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (expires_at IS NULL OR expires_at > effective_at)
);
CREATE UNIQUE INDEX branch_assignment_active_uq ON branch_employee_assignment(employee_id, branch_id, position)
  WHERE status = 'ACTIVE' AND revoked_at IS NULL;
CREATE INDEX branch_assignment_lookup_idx ON branch_employee_assignment(business_id, branch_id, status);
CREATE INDEX branch_assignment_employee_idx ON branch_employee_assignment(employee_id, status);

CREATE TABLE employee_role_history (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  employee_id uuid REFERENCES business_employee(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  branch_id uuid REFERENCES business_branch(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action text NOT NULL,
  previous_position text,
  new_position text,
  reason text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX employee_role_history_biz_idx ON employee_role_history(business_id, at);
CREATE INDEX employee_role_history_emp_idx ON employee_role_history(employee_id, at);

CREATE TABLE business_invitation (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  invitee_contact_kind text NOT NULL CHECK (invitee_contact_kind IN ('EMAIL', 'PHONE')),
  invitee_contact_normalized text NOT NULL,
  invitee_account_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  invited_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  proposed_assignments jsonb NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED')),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX business_invitation_pending_uq ON business_invitation(business_id, invitee_contact_kind, invitee_contact_normalized)
  WHERE status = 'PENDING';
CREATE INDEX business_invitation_contact_idx ON business_invitation(invitee_contact_kind, invitee_contact_normalized, status);
CREATE INDEX business_invitation_biz_idx ON business_invitation(business_id, status);

-- Vehicle Ownership & Operator Foundation (B1.14, B1.15, B1.18 — NO duplicate vehicle table)
CREATE TABLE vehicle_ownership_evidence (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_ref_id uuid,
  normalized_vin text,
  normalized_engine_no text,
  normalized_plate text,
  legal_owner_name text NOT NULL CHECK (length(btrim(legal_owner_name)) >= 2),
  operator_type text NOT NULL CHECK (operator_type IN ('C2C', 'B2C')),
  relation_type text NOT NULL CHECK (relation_type IN ('SOLE_OWNER', 'CO_OWNER', 'AUTHORIZED_OPERATOR', 'LEASED_FROM_THIRD_PARTY', 'CONSIGNED')),
  document_kind text NOT NULL CHECK (document_kind IN ('REGISTRATION_CERT_REF', 'AUTHORIZATION_LETTER_REF', 'LEASE_AGREEMENT_REF', 'CO_OWNER_CONSENT_REF', 'OTHER_EVIDENCE_REF')),
  storage_key text NOT NULL UNIQUE CHECK (length(btrim(storage_key)) >= 8),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  valid_from timestamptz,
  valid_until timestamptz,
  verification_status text NOT NULL CHECK (verification_status IN ('DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED')),
  reviewer_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  decision_reason text,
  decided_at timestamptz,
  submitted_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (normalized_vin IS NOT NULL OR normalized_engine_no IS NOT NULL OR normalized_plate IS NOT NULL),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from)
);
CREATE INDEX ownership_evidence_provider_idx ON vehicle_ownership_evidence(provider_id, verification_status);
CREATE INDEX ownership_evidence_vin_idx ON vehicle_ownership_evidence(normalized_vin);
CREATE INDEX ownership_evidence_plate_idx ON vehicle_ownership_evidence(normalized_plate);

CREATE TABLE vehicle_operator_relationship (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES provider(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  business_branch_id uuid REFERENCES business_branch(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_ref_id uuid,
  normalized_vin text,
  normalized_engine_no text,
  normalized_plate text,
  relation_type text NOT NULL CHECK (relation_type IN ('SOLE_OWNER', 'CO_OWNER', 'AUTHORIZED_OPERATOR', 'LEASED_FROM_THIRD_PARTY', 'CONSIGNED')),
  evidence_id uuid NOT NULL REFERENCES vehicle_ownership_evidence(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'ENDED')),
  effective_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (normalized_vin IS NOT NULL OR normalized_engine_no IS NOT NULL OR normalized_plate IS NOT NULL)
);
-- Per B1.18: enforce single active operator by high-confidence VIN or canonical vehicle_ref_id, NOT plate alone.
CREATE UNIQUE INDEX one_active_operator_by_vin ON vehicle_operator_relationship(normalized_vin)
  WHERE status = 'ACTIVE' AND ended_at IS NULL AND normalized_vin IS NOT NULL;
CREATE UNIQUE INDEX one_active_operator_by_vehicle_ref ON vehicle_operator_relationship(vehicle_ref_id)
  WHERE status = 'ACTIVE' AND ended_at IS NULL AND vehicle_ref_id IS NOT NULL;
CREATE INDEX operator_rel_provider_idx ON vehicle_operator_relationship(provider_id, status);
CREATE INDEX operator_rel_vin_idx ON vehicle_operator_relationship(normalized_vin);

-- Branch Transfer History Foundation (B1.13)
CREATE TABLE branch_transfer_history (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_ref_id uuid NOT NULL,
  from_branch_id uuid NOT NULL,
  to_branch_id uuid NOT NULL,
  performed_by uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 3),
  transferred_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id),
  FOREIGN KEY (business_id, from_branch_id) REFERENCES business_branch(business_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (business_id, to_branch_id) REFERENCES business_branch(business_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX branch_transfer_vehicle_idx ON branch_transfer_history(business_id, vehicle_ref_id, transferred_at);
CREATE INDEX branch_transfer_biz_idx ON branch_transfer_history(business_id, transferred_at);

-- Defense-in-depth triggers: append-only history tables & prevent self-review at DB layer
CREATE TRIGGER host_verif_history_immutable BEFORE UPDATE OR DELETE ON host_verification_history
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER business_verif_history_immutable BEFORE UPDATE OR DELETE ON business_verification_history
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER employee_role_history_immutable BEFORE UPDATE OR DELETE ON employee_role_history
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
CREATE TRIGGER branch_transfer_history_immutable BEFORE UPDATE OR DELETE ON branch_transfer_history
  FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();

CREATE FUNCTION reject_self_host_verification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid;
BEGIN
  IF NEW.reviewer_id IS NOT NULL THEN
    SELECT account_id INTO owner_id FROM c2c_host WHERE id = NEW.host_id;
    IF owner_id = NEW.reviewer_id THEN
      RAISE EXCEPTION 'host cannot review own verification';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER host_verif_no_self_review BEFORE INSERT OR UPDATE ON host_verification
  FOR EACH ROW EXECUTE FUNCTION reject_self_host_verification();

CREATE FUNCTION reject_self_business_verification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE creator_id uuid;
BEGIN
  IF NEW.reviewer_id IS NOT NULL THEN
    SELECT created_by_account_id INTO creator_id FROM business WHERE id = NEW.business_id;
    IF creator_id = NEW.reviewer_id THEN
      RAISE EXCEPTION 'business creator cannot review own verification';
    END IF;
    IF EXISTS (
      SELECT 1 FROM business_employee
      WHERE business_id = NEW.business_id AND account_id = NEW.reviewer_id AND status = 'ACTIVE' AND revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'business member cannot review own business verification';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER business_verif_no_self_review BEFORE INSERT OR UPDATE ON business_verification
  FOR EACH ROW EXECUTE FUNCTION reject_self_business_verification();

COMMIT;
