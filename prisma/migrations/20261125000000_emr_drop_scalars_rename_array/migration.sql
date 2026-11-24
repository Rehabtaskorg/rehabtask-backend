ALTER TABLE "therapist_profiles" DROP COLUMN "emr";
ALTER TABLE "therapist_profiles" DROP COLUMN "emr_other";
ALTER TABLE "therapist_profiles" RENAME COLUMN "emr_systems" TO "emr";
