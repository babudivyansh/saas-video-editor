-- What each Clipiro AI reply used: model, tokens and cost (lib/assistant/store.ts).
CREATE TABLE "AssistantReply" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "rounds" INTEGER NOT NULL,
    "tools" TEXT[],
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "costUsd" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantReply_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssistantReply_createdAt_idx" ON "AssistantReply"("createdAt");
CREATE INDEX "AssistantReply_userId_createdAt_idx" ON "AssistantReply"("userId", "createdAt");

ALTER TABLE "AssistantReply" ADD CONSTRAINT "AssistantReply_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as 20261028120000_rls_lockdown: Prisma connects as the owner
-- (BYPASSRLS); Supabase's anon/authenticated roles get no rows.
ALTER TABLE "AssistantReply" ENABLE ROW LEVEL SECURITY;
