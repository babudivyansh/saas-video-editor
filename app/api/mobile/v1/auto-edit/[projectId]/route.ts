import type { NextRequest } from "next/server";
import { GET as webAutoEditGet } from "@/app/api/auto-edit/route";
import { callWeb, mobileJson, webError, withMobileAuth } from "@/lib/mobile/http";

type Ctx = { params: Promise<{ projectId: string }> };

// GET /api/mobile/v1/auto-edit/:projectId → the edit's status, stage, and
// (signed) draft or finished video. Wraps the web's status read, which only
// finds the caller's own Auto Edit projects (404 otherwise).
export const GET = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const { projectId } = await params;
  const r = await callWeb(webAutoEditGet, req, undefined, "GET", undefined, { projectId });
  if (r.status >= 400) return webError(r);
  const j = r.json;
  return mobileJson({
    projectId: String(j.projectId),
    title: String(j.title ?? "Auto Edit"),
    status: j.status === "completed" || j.status === "failed" ? j.status : "processing",
    progress: Math.max(0, Math.min(100, Math.round(Number(j.progress) || 0))),
    stage: String(j.stage ?? "transcribing"),
    failureReason: typeof j.failureReason === "string" ? j.failureReason : null,
    videoUrl: typeof j.videoUrl === "string" ? j.videoUrl : null,
    draftUrl: typeof j.draftUrl === "string" ? j.draftUrl : null,
  });
});
