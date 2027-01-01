import { NextResponse } from "next/server";
import { REPORTS_PER_DAY, contentReportRequest } from "@clipiro/shared";
import { reportAiResult } from "@/lib/ai-reports";
import { parseBody, withApi } from "@/lib/api-handler";
import { withRateLimit } from "@/lib/with-rate-limit";
import { findProject } from "@/lib/video-studio/projects";

// POST /api/tools/video-studio/projects/:id/report { reason, note? } — report a
// finished long or news video. It lands in Content review → Reported.
const request = contentReportRequest.pick({ reason: true, note: true });

export const POST = withRateLimit(
  withApi<{ id: string }>(async (req, { auth, params }) => {
    const body = await parseBody(req, request);
    const project = await findProject(auth.userId, params.id);
    if (!project?.resultAssetId) return NextResponse.json({ error: "We couldn't find that video" }, { status: 404 });
    const out = await reportAiResult(auth.userId, "web", { ...body, targetKind: "asset", targetId: project.resultAssetId });
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error }, { status: 404 });
  }),
  { limit: REPORTS_PER_DAY, windowSec: 24 * 60 * 60, keyBy: "user", name: "tools:video-studio:project:report" },
);
