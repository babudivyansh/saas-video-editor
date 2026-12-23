-- Amazon SES replaces Mailjet in the email router. Data only, no schema change.
-- The mailjet row stays (disabled): code still running while this deploys
-- would re-create a deleted row as ENABLED. New code ignores it.
INSERT INTO "EmailProviderStatus" ("provider", "enabled", "priority", "dailyLimit", "monthlyLimit", "healthStatus", "consecutiveFailures", "updatedAt")
VALUES ('ses', true, 2, NULL, NULL, 'unknown', 0, now())
ON CONFLICT ("provider") DO NOTHING;

UPDATE "EmailProviderStatus" SET "enabled" = false, "updatedAt" = now() WHERE "provider" = 'mailjet';
