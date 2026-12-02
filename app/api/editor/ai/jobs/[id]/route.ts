import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { serializeOneAsset } from "@/lib/asset-serialize";
import { refundCredits, markGenerationStatus } from "@/lib/credits";
import { EDITOR_AI_JOB_STALE_MS } from "@/lib/editor/ai-jobs";

// GET /api/editor/ai/jobs/{id} — one editor AI job (lib/editor/ai-jobs.ts),
// read from its Generation row so any server process can answer.
//   { status: "processing" | "done" | "error", progress, error?, result?, asset? }

async function handleGET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const gen = await prisma.generation.findFirst({
    where: { id, userId: auth.userId },
    select: { id: true, status: true, progress: true, errorMessage: true, result: true, resultAssetId: true, creditsCost: true, createdAt: true },
  });
  if (!gen) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (gen.status === "pending") {
    // Its worker is gone (a restart mid-job): say so, and give the credits back.
    if (Date.now() - gen.createdAt.getTime() > EDITOR_AI_JOB_STALE_MS) {
      await refundCredits({ userId: auth.userId, amount: gen.creditsCost, generationId: gen.id }).catch(() => {});
      await markGenerationStatus(gen.id, "failed", "This job was interrupted. Your credits were refunded — please try again.");
      return NextResponse.json({ status: "error", progress: gen.progress, error: "This job was interrupted. Your credits were refunded — please try again." });
    }
    return NextResponse.json({ status: "processing", progress: gen.progress });
  }
  if (gen.status !== "completed") {
    return NextResponse.json({ status: "error", progress: gen.progress, error: gen.errorMessage ?? "The job failed. Your credits were refunded." });
  }

  const row = gen.resultAssetId ? await prisma.asset.findFirst({ where: { id: gen.resultAssetId, userId: auth.userId } }) : null;
  return NextResponse.json({
    status: "done",
    progress: 100,
    result: gen.result ?? null,
    asset: row ? await serializeOneAsset(row) : null,
  });
}

export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "editor:ai-job" });
