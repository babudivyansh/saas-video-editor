import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { spendCredits } from "@/lib/credits";
import { tierPriority } from "@/lib/plans/tiers";
import { AUTO_EDIT_MAX_TWEAKS, AUTO_EDIT_TWEAK_CREDITS, autoEditTweakRefId, refundAutoEdit } from "@/lib/auto-edit/billing";
import { patchAutoEditMeta, readAutoEditMeta } from "@/lib/auto-edit/meta";
import { applyTweak } from "@/lib/auto-edit/tweaks";
import { getAutoEditQueue } from "@/lib/auto-edit/queue";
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

  const p = await prisma.project.findFirst({
    where: { id: projectId, userId: auth.userId, productType: "editor" },
    select: { status: true, subtitlesStyle: true, sourceAssetId: true, instructions: true },
  });
  const meta = p ? readAutoEditMeta(p.subtitlesStyle) : null;
  if (!p || !meta) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (p.status !== "completed") return NextResponse.json({ error: "Wait for the edit to finish first." }, { status: 409 });
  if (!meta.run?.words?.length || !p.sourceAssetId) {
    return NextResponse.json({ error: "This edit can't be tweaked. Start a new Auto Edit instead." }, { status: 409 });
  }
  const n = (meta.tweaks ?? 0) + 1;
  if (n > AUTO_EDIT_MAX_TWEAKS) return NextResponse.json({ error: `You've tweaked this edit ${AUTO_EDIT_MAX_TWEAKS} times. Open it in the editor for more changes.` }, { status: 409 });

  const currentTemplate = meta.live?.templateId ?? meta.templateId;
  const next = applyTweak(tweakId, meta.options, currentTemplate, typeof body?.templateId === "string" ? body.templateId : undefined);
  if (!next) return NextResponse.json({ error: "Unknown tweak" }, { status: 400 });

  // Claim the project first, so a double click can't start two runs.
  const claimed = await prisma.project.updateMany({
    where: { id: projectId, userId: auth.userId, status: "completed" },
    data: { status: "processing", progress: 0 },
  });
  if (claimed.count === 0) return NextResponse.json({ error: "Wait for the edit to finish first." }, { status: 409 });
  const release = () => prisma.project.update({ where: { id: projectId }, data: { status: "completed", progress: 100 } }).catch(() => {});

  const refId = autoEditTweakRefId(projectId, n);
  const spend = await spendCredits({ userId: auth.userId, amount: AUTO_EDIT_TWEAK_CREDITS, reason: "spend:auto-edit-tweak", refId });
  if (!spend.ok) {
    await release();
    return NextResponse.json(
      { error: `Not enough AI credits — a tweak needs ${AUTO_EDIT_TWEAK_CREDITS}.`, code: "insufficient_credits", required: AUTO_EDIT_TWEAK_CREDITS, balance: spend.balances.total },
      { status: 402 },
    );
  }
  await patchAutoEditMeta(projectId, { tweaks: n, tweakError: null });

  try {
    const tier = await getUserTier(auth.userId);
    await getAutoEditQueue().enqueue(
      `auto-edit-${projectId}-t${n}`,
      {
        projectId, userId: auth.userId, assetId: p.sourceAssetId, templateId: next.templateId, options: next.options,
        refId, tweak: { n, newBroll: next.newBroll }, ...(p.instructions ? { instructions: p.instructions } : {}),
      },
      { priority: tierPriority(tier), rejectOnFailure: true },
    );
  } catch (e) {
    logger.error("auto-edit", `could not queue tweak ${n} for ${projectId}`, e);
    await refundAutoEdit(auth.userId, refId, "tweak-enqueue-failed");
    await release();
    return NextResponse.json({ error: "Couldn't start the tweak. You weren't charged — please try again." }, { status: 503 });
  }
  return NextResponse.json({ projectId, status: "processing", creditsCharged: AUTO_EDIT_TWEAK_CREDITS }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-edit:tweak" });
