-- ANL-T1: which client made each row ("web" or "android"). A constant
-- default, so on Postgres 11+ this is a metadata-only change (no rewrite of
-- these tables). Existing rows read as "web" — including the few made by
-- the app's test builds before this, which can't be told apart now.
ALTER TABLE "LoginEvent" ADD COLUMN "client" TEXT NOT NULL DEFAULT 'web';
ALTER TABLE "UserEvent" ADD COLUMN "client" TEXT NOT NULL DEFAULT 'web';
ALTER TABLE "Project" ADD COLUMN "client" TEXT NOT NULL DEFAULT 'web';
ALTER TABLE "Generation" ADD COLUMN "client" TEXT NOT NULL DEFAULT 'web';
