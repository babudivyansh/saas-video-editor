import type { NextRequest } from "next/server";
import { startDubRequest, type ClipDub } from "@clipiro/shared";
import { GET as webDubs, POST as webDub } from "@/app/api/projects/[id]/clips/[clipId]/dub/route";
import { findOwnedClip } from "@/lib/mobile/projects";
import { callWeb, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

type Ctx = { params: Promise<{ id: string }> };
type WebDub = { id: string; targetLang: string; status: string; videoUrl: string | null; createdAt: string };

const toDub = (d: WebDub): ClipDub => ({
  id: d.id,
  targetLang: d.targetLang,
  status: (["dubbing", "processing", "ready", "failed"] as const).find((s) => s === d.status) ?? "failed",
  videoUrl: d.status === "ready" ? d.videoUrl : null,
  createdAt: d.createdAt,
});

// GET /api/mobile/v1/clips/:id/dubs → { dubs, languages, creditCost } (TOOL-T1).
// POST { targetLang } → 201 the new dub. Both wrap the web's clip dub route:
// its Pro gate (403 plan_required), per-minute price, one dub per language in
// flight (409), charge and refund-on-failure.
export const GET = withMobileAuth(async (req: NextRequest, auth, { params }: Ctx) => {
  const { id } = await params;
  const owned = await findOwnedClip(auth.userId, id);
  if (!owned) return mobileError(404, "Clip not found");
  const r = await callWeb(webDubs, req, undefined, "GET", { id: owned.projectId, clipId: id });
  if (r.status >= 400) return webError(r);
  return mobileJson({ dubs: ((r.json.dubs ?? []) as WebDub[]).map(toDub), languages: r.json.languages ?? [], creditCost: r.json.creditCost ?? 0 });
});

export const POST = withMobileAuth(async (req: NextRequest, auth, { params }: Ctx) => {
  const { id } = await params;
  const body = await parseBody(req, startDubRequest);
  if (!body.ok) return body.res;
  const owned = await findOwnedClip(auth.userId, id);
  if (!owned) return mobileError(404, "Clip not found");
  const r = await callWeb(webDub, req, { targetLang: body.data.targetLang }, "POST", { id: owned.projectId, clipId: id });
  if (r.status === 402 && r.json.error === "insufficient_credits") {
    return mobileError(402, `This dub needs ${r.json.required} AI credits and you have ${r.json.balance}.`, { code: "insufficient_credits", required: r.json.required, balance: r.json.balance });
  }
  if (r.status === 403 && typeof r.json.requiredTier === "string") {
    return mobileError(403, "Dubbing is on Pro and up.", { code: "plan_required", requiredTier: r.json.requiredTier });
  }
  if (r.status >= 400) return webError(r);
  const dub = r.json.dub as WebDub & { createdAt: string | Date };
  return mobileJson(toDub({ ...dub, createdAt: new Date(dub.createdAt).toISOString() }), 201);
});
