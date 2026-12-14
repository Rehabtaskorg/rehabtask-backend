-- Optional attachment when the agency requests a correction or review extension.

ALTER TABLE "visit_logs" ADD COLUMN "agency_supporting_document" JSONB;