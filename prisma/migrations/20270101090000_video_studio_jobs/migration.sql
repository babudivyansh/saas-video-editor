-- CreateTable
CREATE TABLE "VideoJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "generationId" TEXT,
    "batchId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "kind" TEXT NOT NULL DEFAULT 'text',
    "modelId" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "seconds" INTEGER NOT NULL,
    "creditsCost" INTEGER NOT NULL,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "falEndpoint" TEXT,
    "falRequestId" TEXT,
    "falUrls" JSONB,
    "resultUrl" TEXT,
    "claimedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "cancelledWhileRunning" BOOLEAN NOT NULL DEFAULT false,
    "refundedAt" TIMESTAMP(3),
    "draftId" TEXT,
    "draftExpiresAt" TIMESTAMP(3),
    "outputUrl" TEXT,
    "inLibrary" BOOLEAN NOT NULL DEFAULT true,
    "outputAssetId" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "VideoJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VideoJob_generationId_key" ON "VideoJob"("generationId");

-- CreateIndex
CREATE UNIQUE INDEX "VideoJob_falRequestId_key" ON "VideoJob"("falRequestId");

-- CreateIndex
CREATE INDEX "VideoJob_userId_createdAt_idx" ON "VideoJob"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "VideoJob_status_createdAt_idx" ON "VideoJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VideoJob_createdAt_idx" ON "VideoJob"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VideoJob_userId_batchId_position_key" ON "VideoJob"("userId", "batchId", "position");

-- AddForeignKey
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_outputAssetId_fkey" FOREIGN KEY ("outputAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Supabase exposes public tables over its API: deny by default, like every other table.
ALTER TABLE "VideoJob" ENABLE ROW LEVEL SECURITY;
