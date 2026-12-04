import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { applyTweak } from "@/lib/auto-edit/tweaks";
import { loadTweakable, startTweakRun } from "@/lib/auto-edit/start-tweak";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";

// POST /api/auto-edit/tweak { projectId, tweak, templateId? }
//
// A quick tweak of a finished Auto Edit ("More zooms", "Calmer pace", "Try
// another style"...). Re-runs from the cached transcript and B-roll, so it
// costs AUTO_EDIT_TWEAK_CREDITS and no Clip Minutes, under its own refId; a
// failed tweak refunds itself and keeps the previous video (run.ts).

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  const tweakId = typeof body?.tweak === "string" ? body.tweak : "";
  if (!projectId || !tweakId) return NextResponse.json({ error: "projectId and tweak required" }, { status: 400 });

  const loaded = await loadTweakable(auth.userId, projectId);
  if (!loaded.ok) return loaded.res;
  const currentTemplate = loaded.meta.live?.templateId ?? loaded.meta.templateId;
  const next = applyTweak(tweakId, loaded.meta.options, currentTemplate, typeof body?.templateId === "string" ? body.templateId : undefined);
  if (!next) return NextResponse.json({ error: "Unknown tweak" }, { status: 400 });
  return startTweakRun({
    userId: auth.userId, projectId, sourceAssetId: loaded.sourceAssetId, n: loaded.n, next, instructions: loaded.instructions,
  });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-edit:tweak" });
