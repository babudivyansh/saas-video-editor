-- Long videos: one row per video; each AI scene is a VideoJob linked to it.
CREATE TABLE "VideoStudioProject" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'long',
    "title" TEXT NOT NULL,
    "targetSeconds" INTEGER NOT NULL,
    "settings" JSONB NOT NULL,
    "scenes" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "joinKey" TEXT,
    "joinAttempts" INTEGER NOT NULL DEFAULT 0,
    "joinClaimedAt" TIMESTAMP(3),
    "resultAssetId" TEXT,
    "resultUrl" TEXT,
    "errorMessage" TEXT,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VideoStudioProject_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "VideoJob" ADD COLUMN "projectId" TEXT,
ADD COLUMN "sceneId" TEXT,
ADD COLUMN "waitForJobId" TEXT,
ADD COLUMN "retriedAt" TIMESTAMP(3);

CREATE INDEX "VideoStudioProject_userId_createdAt_idx" ON "VideoStudioProject"("userId", "createdAt");
CREATE INDEX "VideoStudioProject_status_joinClaimedAt_idx" ON "VideoStudioProject"("status", "joinClaimedAt");
CREATE INDEX "VideoJob_projectId_createdAt_idx" ON "VideoJob"("projectId", "createdAt");

ALTER TABLE "VideoStudioProject" ADD CONSTRAINT "VideoStudioProject_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoStudioProject" ADD CONSTRAINT "VideoStudioProject_resultAssetId_fkey" FOREIGN KEY ("resultAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "VideoStudioProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Supabase exposes public tables over its API: deny by default, like every other table.
ALTER TABLE "VideoStudioProject" ENABLE ROW LEVEL SECURITY;
