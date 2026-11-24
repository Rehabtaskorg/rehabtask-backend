-- Show PTA/COTA assistant follow-up visit types in the customer request picker.
-- Phase 1 visit-type unification hid PTFA/OTFA from customers; product now
-- requires them for Physical Therapy and Occupational Therapy requests.
UPDATE "visit_types"
SET "customer_visible" = true
WHERE "code" IN ('PTFA', 'OTFA');
