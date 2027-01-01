-- News videos: what the user gave and approved, and the voice track made from it.
ALTER TABLE "VideoStudioProject" ADD COLUMN "language" TEXT,
ADD COLUMN "script" TEXT,
ADD COLUMN "sourceText" TEXT,
ADD COLUMN "news" JSONB,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "voiceAssetId" TEXT,
ADD COLUMN "voiceClaimedAt" TIMESTAMP(3);

ALTER TABLE "VideoStudioProject" ADD CONSTRAINT "VideoStudioProject_voiceAssetId_fkey" FOREIGN KEY ("voiceAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
