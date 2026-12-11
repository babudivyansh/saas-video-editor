-- Image Studio saved styles and characters (app/api/tools/image-generator/styles).
CREATE TABLE "ImageStyle" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prompt" TEXT NOT NULL DEFAULT '',
    "referenceAssetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImageStyle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ImageStyle_userId_updatedAt_idx" ON "ImageStyle"("userId", "updatedAt");

ALTER TABLE "ImageStyle" ADD CONSTRAINT "ImageStyle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as 20261028120000_rls_lockdown: Prisma connects as the owner
-- (BYPASSRLS); Supabase's anon/authenticated roles get no rows.
ALTER TABLE "ImageStyle" ENABLE ROW LEVEL SECURITY;
