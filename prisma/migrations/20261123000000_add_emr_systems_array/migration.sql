ALTER TABLE "therapist_profiles"
  ADD COLUMN IF NOT EXISTS "emr_systems" TEXT[] NOT NULL DEFAULT '{}';

UPDATE "therapist_profiles"
SET "emr_systems" = ARRAY[btrim(COALESCE(NULLIF("emr", 'Other'), "emr_other"))]
WHERE btrim(COALESCE(NULLIF("emr", 'Other'), "emr_other")) IS NOT NULL
  AND btrim(COALESCE(NULLIF("emr", 'Other'), "emr_other")) <> ''
  AND "emr_systems" = '{}';
