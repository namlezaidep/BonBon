BEGIN;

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
  AND jsonb_typeof(v.details->'seats') = 'number';

COMMIT;
