-- Handcrafted design-subset migration, NOT RUN. Synthetic BonBon local database only.
CREATE TABLE account (id uuid PRIMARY KEY, password_hash text NOT NULL, status text NOT NULL CHECK(status IN ('PENDING_CONTACT','ACTIVE','LOCKED')), version int NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL);
CREATE TABLE verified_contact (id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT, kind text NOT NULL CHECK(kind IN ('EMAIL','PHONE')), normalized text NOT NULL, verified_at timestamptz, UNIQUE(kind,normalized));
CREATE TABLE session (id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT, family_id uuid NOT NULL, token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz);
CREATE INDEX session_family_idx ON session(family_id);
CREATE TABLE role_grant (id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT, role text NOT NULL CHECK(role IN ('CUSTOMER','INDIVIDUAL_HOST','BUSINESS_OWNER','BUSINESS_STAFF','STAFF','ADMIN','FINANCE')), profile text, scope_id uuid, granted_by uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT, effective_at timestamptz NOT NULL, revoked_at timestamptz);
CREATE INDEX active_role_lookup ON role_grant(account_id,effective_at) WHERE revoked_at IS NULL;
CREATE TABLE audit_event (id uuid PRIMARY KEY, actor_id uuid REFERENCES account(id) ON DELETE RESTRICT ON UPDATE RESTRICT, correlation_id text NOT NULL, resource_type text NOT NULL, resource_id uuid, action text NOT NULL, at timestamptz NOT NULL DEFAULT now(), detail jsonb NOT NULL);
CREATE INDEX audit_resource_idx ON audit_event(resource_type,resource_id,at);
CREATE FUNCTION reject_audit_modification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append-only audit event'; END; $$;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_event FOR EACH ROW EXECUTE FUNCTION reject_audit_modification();
-- Role/privilege and TRUNCATE restrictions require separate production DB identity; not provisioned here.
