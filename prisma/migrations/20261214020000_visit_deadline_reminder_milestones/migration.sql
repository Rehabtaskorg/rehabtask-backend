-- Multi-milestone deadline reminders (48h / 24h / 3h) for agency visit verification.
-- Replaces the single approaching_deadline_notified_at timestamp.

ALTER TABLE "visit_logs"
  ADD COLUMN "deadline_reminders_sent" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- Preserve the old single 24h notification as already-sent so we don't re-fire it.
UPDATE "visit_logs"
SET "deadline_reminders_sent" = ARRAY[24]
WHERE "approaching_deadline_notified_at" IS NOT NULL;

ALTER TABLE "visit_logs" DROP COLUMN "approaching_deadline_notified_at";
