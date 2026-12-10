-- The ₹199 "First Pack" (minutes_40) is withdrawn (2026-12-10). It was only
-- ever seeded locally; production never had the row. Deactivate rather than
-- delete so any Purchase that references it keeps its plan.
UPDATE "Plan" SET "active" = false WHERE "slug" = 'minutes_40';
