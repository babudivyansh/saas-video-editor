// Starting a re-run of a finished Auto Edit: a quick tweak (POST
// /api/auto-edit/tweak) or a chat revision (POST /api/auto-edit/revise). Both
// claim the project, charge AUTO_EDIT_TWEAK_CREDITS under their own refId and
// queue a run from the cached transcript; a failed run refunds itself and keeps
// the previous video (run.ts).

import { NextResponse } from "next/server";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { spendCredits } from "@/lib/credits";
import { tierPriority } from "@/lib/plans/tiers";
import { AUTO_EDIT_MAX_TWEAKS, AUTO_EDIT_TWEAK_CREDITS, autoEditTweakRefId, refundAutoEdit } from "./billing";
import { patchAutoEditMeta, readAutoEditMeta, type AutoEditMeta } from "./meta";
import { getAutoEditQueue } from "./queue";
import type { TweakResult } from "./tweaks";

/** A finished, tweakable Auto Edit of this user, or the response that says why not. */
export async function loadTweakable(userId: string, projectId: string): Promise<
  { ok: true; meta: AutoEditMeta; sourceAssetId: string; instructions: string | null; n: number } | { ok: false; res: NextResponse }
> {
  const p = await prisma.project.findFirst({
    where: { id: projectId, userId, productType: "editor" },
    select: { status: true, subtitlesStyle: true, sourceAssetId: true, instructions: true },
  });
  const meta = p ? readAutoEditMeta(p.subtitlesStyle) : null;
  if (!p || !meta) return { ok: false, res: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  if (p.status !== "completed") return { ok: false, res: NextResponse.json({ error: "Wait for the edit to finish first." }, { status: 409 }) };
  if (meta.montage) {
    return { ok: false, res: NextResponse.json({ error: "A montage can't be tweaked here. Open it in the editor to change any cut, or start a new one." }, { status: 409 }) };
  }
  if (!meta.run?.words?.length || !p.sourceAssetId) {
    return { ok: false, res: NextResponse.json({ error: "This edit can't be tweaked. Start a new Autopilot edit instead." }, { status: 409 }) };
  }
  const n = (meta.tweaks ?? 0) + 1;
  if (n > AUTO_EDIT_MAX_TWEAKS) {
    return { ok: false, res: NextResponse.json({ error: `You've tweaked this edit ${AUTO_EDIT_MAX_TWEAKS} times. Open it in the editor for more changes.` }, { status: 409 }) };
  }
  return { ok: true, meta, sourceAssetId: p.sourceAssetId, instructions: p.instructions, n };
}

/** Claim, charge and queue the re-run. `instructions` replaces the project's (a revision adds to them). */
export async function startTweakRun(args: {
  userId: string;
  projectId: string;
  sourceAssetId: string;
  n: number;
  next: TweakResult;
  instructions: string | null;
  /** Extra meta to save with the claim (a revision's summary). */
  metaPatch?: Partial<AutoEditMeta>;
}): Promise<NextResponse> {
  const { userId, projectId, n, next } = args;
  // Claim the project first, so a double click can't start two runs.
  const claimed = await prisma.project.updateMany({
    where: { id: projectId, userId, status: "completed" },
    data: { status: "processing", progress: 0, ...(args.instructions !== undefined ? { instructions: args.instructions } : {}) },
  });
  if (claimed.count === 0) return NextResponse.json({ error: "Wait for the edit to finish first." }, { status: 409 });
  const release = () => prisma.project.update({ where: { id: projectId }, data: { status: "completed", progress: 100 } }).catch(() => {});

  const refId = autoEditTweakRefId(projectId, n);
  const spend = await spendCredits({ userId, amount: AUTO_EDIT_TWEAK_CREDITS, reason: "spend:auto-edit-tweak", refId });
  if (!spend.ok) {
    await release();
    return NextResponse.json(
      { error: `Not enough AI credits — a tweak needs ${AUTO_EDIT_TWEAK_CREDITS}.`, code: "insufficient_credits", required: AUTO_EDIT_TWEAK_CREDITS, balance: spend.balances.total },
      { status: 402 },
    );
  }
  await patchAutoEditMeta(projectId, { tweaks: n, tweakError: null, ...args.metaPatch });

  try {
    const tier = await getUserTier(userId);
    await getAutoEditQueue().enqueue(
      `auto-edit-${projectId}-t${n}`,
      {
        projectId, userId, assetId: args.sourceAssetId, templateId: next.templateId, options: next.options,
        refId, tweak: { n, newBroll: next.newBroll }, ...(args.instructions ? { instructions: args.instructions } : {}),
      },
      { priority: tierPriority(tier), rejectOnFailure: true },
    );
  } catch (e) {
    logger.error("auto-edit", `could not queue tweak ${n} for ${projectId}`, e);
    await refundAutoEdit(userId, refId, "tweak-enqueue-failed");
    await release();
    return NextResponse.json({ error: "Couldn't start the tweak. You weren't charged — please try again." }, { status: 503 });
  }
  return NextResponse.json({ projectId, status: "processing", creditsCharged: AUTO_EDIT_TWEAK_CREDITS }, { status: 202 });
}
