BEGIN;
ALTER TABLE booking ADD CONSTRAINT booking_ready_deadline_required
  CHECK (clock_status <> 'READY' OR payment_expires_at IS NOT NULL);

CREATE FUNCTION booking_initial_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status<>'REQUESTED' OR NEW.clock_status<>'NOT_APPLICABLE' THEN
    RAISE EXCEPTION 'Booking must begin as a request' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER booking_initial_state_guard BEFORE INSERT ON booking
  FOR EACH ROW EXECUTE FUNCTION booking_initial_state();

CREATE FUNCTION booking_check_reservation_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.released_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM booking WHERE id=NEW.booking_id
      AND status IN ('APPROVED_AWAITING_PAYMENT','CONFIRMED','IN_PROGRESS')
  ) THEN RAISE EXCEPTION 'Only a booking in a holding state can reserve' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER booking_reservation_state AFTER INSERT ON booking_reservation
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION booking_check_reservation_state();
COMMIT;
