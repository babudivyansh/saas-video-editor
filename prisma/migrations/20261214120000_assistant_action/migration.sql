-- Everything Clipiro AI changed or asked to change (lib/assistant/actions.ts).
CREATE TABLE "AssistantAction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "name" TEXT,
    "danger" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "items" JSONB NOT NULL,
    "undo" JSONB,
    "href" TEXT,
    "jobId" TEXT,
    "client" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "AssistantAction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssistantAction_userId_createdAt_idx" ON "AssistantAction"("userId", "createdAt");

ALTER TABLE "AssistantAction" ADD CONSTRAINT "AssistantAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as 20261028120000_rls_lockdown: Prisma connects as the owner
-- (BYPASSRLS); Supabase's anon/authenticated roles get no rows.
ALTER TABLE "AssistantAction" ENABLE ROW LEVEL SECURITY;
