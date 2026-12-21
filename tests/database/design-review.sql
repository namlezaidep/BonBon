\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
  IF current_database() <> 'bonbon_design_review'
     OR current_user <> 'bonbon_dev'
     OR inet_server_addr() <> '127.0.0.1'::inet
     OR inet_server_port() <> 55432
     OR EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public') THEN
    RAISE EXCEPTION 'An empty local BonBon design-review database is required';
  END IF;
END
$$;

\ir ../../docs/design/schema.sql

DO $$
DECLARE
  customer uuid := gen_random_uuid();
  provider_a uuid := gen_random_uuid();
  provider_b uuid := gen_random_uuid();
  branch_a uuid := gen_random_uuid();
  branch_b uuid := gen_random_uuid();
  vehicle_id uuid := gen_random_uuid();
  listing_a uuid := gen_random_uuid();
  listing_b uuid := gen_random_uuid();
  booking_a uuid := gen_random_uuid();
  booking_b uuid := gen_random_uuid();
  hold_a uuid := gen_random_uuid();
  policy_id uuid := gen_random_uuid();
  amendment_id uuid := gen_random_uuid();
BEGIN
  IF (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') <> 41 THEN
    RAISE EXCEPTION 'The target schema must contain 41 tables';
  END IF;
  RAISE NOTICE 'PASS: target DDL creates all 41 tables';

  INSERT INTO account (id, password_hash, status) VALUES (customer, 'synthetic-fixture', 'ACTIVE');
  INSERT INTO provider (id, type, owner_account_id, status, proof)
  VALUES (provider_a, 'B2C', customer, 'VERIFIED', '{}'), (provider_b, 'B2C', customer, 'VERIFIED', '{}');
  INSERT INTO branch (id, provider_id, name, status)
  VALUES (branch_a, provider_a, 'Synthetic A', 'ACTIVE'), (branch_b, provider_b, 'Synthetic B', 'ACTIVE');
  INSERT INTO vehicle (id, readiness, segment) VALUES (vehicle_id, 'READY', 'SYNTHETIC');
  -- Numeric values only satisfy test fixtures and do not define a price or policy.
  INSERT INTO listing (id, vehicle_id, provider_id, branch_id, status, daily_price)
  VALUES (listing_a, vehicle_id, provider_a, branch_a, 'ARCHIVED', 1),
         (listing_b, vehicle_id, provider_b, branch_b, 'PUBLISHED', 1);
  INSERT INTO booking (id, customer_id, listing_id, vehicle_id, provider_id, branch_id, status)
  VALUES (booking_a, customer, listing_a, vehicle_id, provider_a, branch_a, 'CONFIRMED'),
         (booking_b, customer, listing_b, vehicle_id, provider_b, branch_b, 'APPROVED_AWAITING_PAYMENT');

  BEGIN
    INSERT INTO booking (id, customer_id, listing_id, vehicle_id, provider_id, branch_id, status)
    VALUES (gen_random_uuid(), customer, listing_a, vehicle_id, provider_b, branch_b, 'REQUESTED');
    RAISE EXCEPTION 'Listing accepted a booking from another provider';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS: booking provider must match listing provider';
  END;

  INSERT INTO reservation (id, booking_id, vehicle_id, start_date, end_date)
  VALUES (hold_a, booking_a, vehicle_id, '2031-01-10', '2031-01-12'),
         (gen_random_uuid(), booking_b, vehicle_id, '2031-01-12', '2031-01-14');
  RAISE NOTICE 'PASS: adjacent half-open dates are allowed';
  BEGIN
    INSERT INTO reservation (id, booking_id, vehicle_id, start_date, end_date)
    VALUES (gen_random_uuid(), booking_b, vehicle_id, '2031-01-10', '2031-01-11');
    RAISE EXCEPTION 'Overlapping hold accepted across providers for the same physical vehicle';
  EXCEPTION WHEN exclusion_violation THEN
    RAISE NOTICE 'PASS: active overlap across providers fails with SQLSTATE 23P01';
  END;

  UPDATE reservation SET released_at = now() WHERE id = hold_a;
  INSERT INTO reservation (id, booking_id, vehicle_id, start_date, end_date)
  VALUES (gen_random_uuid(), booking_b, vehicle_id, '2031-01-10', '2031-01-12');
  RAISE NOTICE 'PASS: released hold allows reuse of its dates';

  INSERT INTO policy_version (id, kind, version, status, config)
  VALUES (policy_id, 'TEST', 1, 'INACTIVE', '{}');
  INSERT INTO booking_version (
    id, booking_id, version, pickup_date, return_date, rent_vnd, deposit_vnd,
    price_policy_id, deposit_policy_id, fee_policy_id, snapshot
  )
  SELECT gen_random_uuid(), booking_a, v, '2031-01-10', '2031-01-12', 0, 0,
         policy_id, policy_id, policy_id, '{}'
  FROM generate_series(1, 2) AS v;
  INSERT INTO amendment (id, booking_id, from_version, to_version, status, consents)
  VALUES (amendment_id, booking_a, 1, 2, 'PROPOSED', '{}');
  BEGIN
    INSERT INTO reservation (id, booking_id, vehicle_id, amendment_id, start_date, end_date)
    VALUES (gen_random_uuid(), booking_b, vehicle_id, amendment_id, '2031-01-15', '2031-01-17');
    RAISE EXCEPTION 'Reservation accepted an amendment from another booking';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS: reservation amendment must belong to its booking';
  END;
END
$$;

ROLLBACK;
