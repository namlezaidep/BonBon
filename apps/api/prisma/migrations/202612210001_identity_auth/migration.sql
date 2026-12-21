BEGIN;
ALTER TABLE verified_contact
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE session
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN idle_expires_at timestamptz,
  ADD COLUMN rotated_at timestamptz,
  ADD CONSTRAINT session_idle_before_absolute CHECK (idle_expires_at <= expires_at);
CREATE INDEX session_account_active_idx ON session(account_id) WHERE revoked_at IS NULL;
ALTER TABLE role_grant
  ADD COLUMN branch_id uuid,
  ADD COLUMN expires_at timestamptz,
  ADD CONSTRAINT role_grant_expiry_check CHECK (expires_at > effective_at),
  ADD CONSTRAINT role_grant_branch_scope_check CHECK (branch_id IS NULL OR scope_id IS NOT NULL);
CREATE INDEX role_grant_context_idx ON role_grant(account_id,scope_id,branch_id)
  WHERE revoked_at IS NULL AND scope_id IS NOT NULL;

CREATE TABLE contact_challenge (
  contact_id uuid NOT NULL REFERENCES verified_contact(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  purpose text NOT NULL CHECK (purpose IN ('VERIFY','RESET')),
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
  consumed_at timestamptz CHECK (consumed_at >= issued_at),
  PRIMARY KEY (contact_id,purpose)
);
CREATE INDEX contact_challenge_expiry_idx ON contact_challenge(expires_at);

CREATE TABLE identity_document_review (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('CCCD','GPLX')),
  version int NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED','REVOKED')),
  reviewer_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text,
  decided_at timestamptz,
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(account_id,kind,version),
  CHECK (reviewer_id IS DISTINCT FROM account_id),
  CHECK (status NOT IN ('APPROVED','REJECTED','REVOKED') OR
    (reviewer_id IS NOT NULL AND decided_at IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) > 0)),
  CHECK (status <> 'APPROVED' OR (valid_until IS NOT NULL AND valid_until > decided_at))
);
COMMIT;
