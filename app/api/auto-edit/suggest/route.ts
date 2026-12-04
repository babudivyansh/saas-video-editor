import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getTranscriptionRuntimeHealth } from "@/lib/transcription-runtime";
import { AUTO_EDIT_TEMPLATES, DEFAULT_AUTO_EDIT_TEMPLATE_ID } from "@/lib/auto-edit/templates";
import { chooseAutoEditTemplate } from "@/lib/auto-edit/plan";
import { autoEditLengthRefusal } from "@/lib/auto-edit/billing";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { getCachedSuggestion, setCachedSuggestion, takeSuggestionSlot } from "@/lib/auto-edit/suggest";
import { transcribeTake } from "@/lib/auto-edit/run";

// POST /api/auto-edit/suggest { assetId } → { templateId, reason }
//
// The pick screen's "AI suggests …", shown BEFORE the user pays: the take is
// transcribed now (cached for the job, so an edit that follows doesn't pay
// for it again — lib/auto-edit/suggest.ts) and Gemini picks a style with a
// one-line reason. Free to the user; bounded by a per-user daily cap. Answers
// 200 with the suggestion, or 204 when none could be made (the page then
// keeps its plain "Let AI choose" hint).

export const maxDuration = 120;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const assetId = typeof body?.assetId === "string" ? body.assetId : "";
  if (!assetId) return NextResponse.json({ error: "assetId required" }, { status: 400 });

  const asset = await prisma.asset.findFirst({
    where: { id: assetId, userId: auth.userId, archivedAt: null },
    select: { id: true, kind: true, duration: true },
  });
  if (!asset || asset.kind !== "video") return NextResponse.json({ error: "Video not found in your library" }, { status: 404 });
  // Nothing to suggest for a take the edit itself would refuse.
  if (autoEditLengthRefusal(asset.duration ?? 0, await getUserTier(auth.userId))) return new NextResponse(null, { status: 204 });

  const cached = await getCachedSuggestion(asset.id);
  if (cached) return NextResponse.json(cached);
  if (!getTranscriptionRuntimeHealth().ok) return new NextResponse(null, { status: 204 });
  if (!(await takeSuggestionSlot(auth.userId))) return new NextResponse(null, { status: 204 });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `auto-edit-suggest-${asset.id}-`));
  try {
    const { words } = await transcribeTake(asset.id, auth.userId, tmp);
    const pick = await chooseAutoEditTemplate(words, AUTO_EDIT_TEMPLATES.map((t) => t.id), DEFAULT_AUTO_EDIT_TEMPLATE_ID);
    if (!pick.fromModel) return new NextResponse(null, { status: 204 });
    const suggestion = { templateId: pick.templateId, reason: pick.reason };
    await setCachedSuggestion(asset.id, suggestion);
    return NextResponse.json(suggestion);
  } catch (e) {
    // A suggestion is a nicety: no speech, an STT outage or a model error
    // just leaves the page on its plain hint.
    logger.warn("auto-edit", `suggestion skipped for ${asset.id}`, e);
    return new NextResponse(null, { status: 204 });
  } finally {
    fs.rmSync(/*turbopackIgnore: true*/ tmp, { recursive: true, force: true });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-edit:suggest" });
