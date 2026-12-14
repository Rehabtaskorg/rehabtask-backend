-- Replace required visit notes with a required visit document (PDF/JPG/PNG).
-- Existing notes stay readable for older rows; new submits store a document instead.

ALTER TABLE "visit_logs" ALTER COLUMN "notes" DROP NOT NULL;

ALTER TABLE "visit_logs"
  ADD COLUMN "document_url" VARCHAR(500),
  ADD COLUMN "document_bucket" VARCHAR(100),
  ADD COLUMN "document_file_name" VARCHAR(255),
  ADD COLUMN "document_mime_type" VARCHAR(100),
  ADD COLUMN "document_file_size" INTEGER;
