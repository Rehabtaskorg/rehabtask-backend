-- EMR Visit Verification
--   visit_logs                     one row per session the therapist logs
--   visit_verification_logs        append-only audit trail of every transition
--   user_notification_preferences  per-user email/SMS opt-out (default on)
--   notification_logs              delivery log for email/SMS sends
--   bookings.latest_visit_log_id   soft pointer used by the booking timeline
--
-- Live-table safety: only one existing table is touched (bookings) and the new
-- column is nullable with no default, so this is a metadata-only change.

-- CreateEnum
CREATE TYPE "VisitVerificationStatus" AS ENUM (
  'PENDING_AGENCY_VERIFICATION', 'NEEDS_CORRECTION', 'APPROVED', 'AUTO_RELEASED', 'CANCELLED'
);

-- CreateEnum
CREATE TYPE "VisitExtensionStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'DENIED');

-- CreateTable
CREATE TABLE "visit_logs" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "visit_type" VARCHAR(100) NOT NULL,
    "visit_type_id" UUID,
    "actual_visit_date" TIMESTAMPTZ(3) NOT NULL,
    "expected_visit_date" TIMESTAMPTZ(3),
    "duration_minutes" INTEGER NOT NULL,
    "emr_reference_id" VARCHAR(100),
    "notes" TEXT NOT NULL,
    "check_in_at" TIMESTAMPTZ(3),
    "check_in_latitude" DECIMAL(10,8),
    "check_in_longitude" DECIMAL(11,8),
    "verification_status" "VisitVerificationStatus" NOT NULL DEFAULT 'PENDING_AGENCY_VERIFICATION',
    "review_deadline" TIMESTAMPTZ(3),
    "correction_reason" VARCHAR(50),
    "correction_notes" TEXT,
    "correction_requested_at" TIMESTAMPTZ(3),
    "resubmission_count" INTEGER NOT NULL DEFAULT 0,
    "extension_status" "VisitExtensionStatus" NOT NULL DEFAULT 'NONE',
    "extension_reason" VARCHAR(500),
    "extension_requested_at" TIMESTAMPTZ(3),
    "extension_responded_at" TIMESTAMPTZ(3),
    "extension_count" INTEGER NOT NULL DEFAULT 0,
    "approaching_deadline_notified_at" TIMESTAMPTZ(3),
    "submitted_by" VARCHAR(128) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_by" VARCHAR(128),
    "verified_at" TIMESTAMPTZ(3),
    "released_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "visit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_verification_logs" (
    "id" UUID NOT NULL,
    "visit_log_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "from_status" "VisitVerificationStatus",
    "to_status" "VisitVerificationStatus",
    "actor_id" VARCHAR(128),
    "actor_role" VARCHAR(20) NOT NULL,
    "details" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_verification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_notification_preferences" (
    "user_id" VARCHAR(128) NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "sms_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(128),
    "event_type" VARCHAR(50) NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "payload" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN "latest_visit_log_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "visit_logs_session_id_key" ON "visit_logs"("session_id");
CREATE INDEX "visit_logs_booking_id_verification_status_review_deadline_idx"
  ON "visit_logs"("booking_id", "verification_status", "review_deadline");
CREATE INDEX "visit_logs_verification_status_submitted_at_idx"
  ON "visit_logs"("verification_status", "submitted_at");
-- Partial index: the auto-release and approaching-deadline crons only ever
-- scan pending rows, so keep that index tiny.
CREATE INDEX "visit_logs_pending_review_deadline_idx"
  ON "visit_logs"("review_deadline")
  WHERE "verification_status" = 'PENDING_AGENCY_VERIFICATION';

CREATE INDEX "visit_verification_logs_visit_log_id_created_at_idx"
  ON "visit_verification_logs"("visit_log_id", "created_at");
CREATE INDEX "visit_verification_logs_booking_id_created_at_idx"
  ON "visit_verification_logs"("booking_id", "created_at");

CREATE INDEX "idx_notification_logs_user_event"
  ON "notification_logs"("user_id", "event_type", "created_at");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_latest_visit_log_id_fkey"
  FOREIGN KEY ("latest_visit_log_id") REFERENCES "visit_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_visit_type_id_fkey"
  FOREIGN KEY ("visit_type_id") REFERENCES "visit_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_submitted_by_fkey"
  FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_verified_by_fkey"
  FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "visit_verification_logs" ADD CONSTRAINT "visit_verification_logs_visit_log_id_fkey"
  FOREIGN KEY ("visit_log_id") REFERENCES "visit_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_notification_preferences" ADD CONSTRAINT "user_notification_preferences_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Immutable audit trail: who verified what, and when, can never be rewritten.
-- Cascading deletes from visit_logs are still allowed (pg_trigger_depth() > 0)
-- so removing a booking in a test environment is not blocked.
CREATE OR REPLACE FUNCTION visit_verification_logs_append_only()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'visit_verification_logs is append-only (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER visit_verification_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "visit_verification_logs"
  FOR EACH ROW EXECUTE FUNCTION visit_verification_logs_append_only();
