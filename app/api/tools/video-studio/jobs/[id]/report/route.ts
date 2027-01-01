import { NextResponse } from "next/server";
import { REPORTS_PER_DAY, contentReportRequest } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { reportAiResult } from "@/lib/ai-reports";
import { parseBody, withApi } from "@/lib/api-handler";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/tools/video-studio/jobs/:id/report { reason, note? } — report a
// clip. It lands in Content review → Reported (lib/ai-reports.ts).
const request = contentReportRequest.pick({ reason: true, note: true });

export const POST = withRateLimit(
  withApi<{ id: string }>(async (req, { auth, params }) => {
    const body = await parseBody(req, request);
    const job = await prisma.videoJob.findFirst({ where: { id: params.id, userId: auth.userId }, select: { outputAssetId: true } });
    if (!job?.outputAssetId) return NextResponse.json({ error: "We couldn't find that clip" }, { status: 404 });
    const out = await reportAiResult(auth.userId, "web", { ...body, targetKind: "asset", targetId: job.outputAssetId });
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error }, { status: 404 });
  }),
  { limit: REPORTS_PER_DAY, windowSec: 24 * 60 * 60, keyBy: "user", name: "tools:video-studio:report" },
);
