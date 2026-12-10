// Starting one Auto Edit: the shared core of POST /api/auto-edit (one take)
// and POST /api/auto-edit/bulk (Phase 4: the Agency bulk queue). Checks
// everything that can fail for free FIRST (asset, length, plan limits), then
// charges Clip Minutes for the source length + AUTO_EDIT_CREDITS under
// autoEditRefId(projectId), plus each paid AI video shot under its own refId,
// and queues lib/auto-edit/run.ts. Any failure after a charge refunds it.
// Answers with the response the route sends (202 on success).

import { checkExportQuality } from "@/lib/editor/export-quality";
import { NextResponse } from "next/server";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { spendMinutes } from "@/lib/minutes";
import { spendCredits } from "@/lib/credits";
import { tierPriority } from "@/lib/plans/tiers";
import {
  AUTO_EDIT_CREDITS,
  AUTO_EDIT_FREE_PER_MONTH,
  AUTO_EDIT_VIDEO_SHOT_CREDITS,
  autoEditLengthRefusal,
  autoEditMinutes,
  autoEditPaidShots,
  autoEditRefId,
  autoEditShotRefId,
  autoEditShotsAllowed,
  isAutoEditProject,
  refundAutoEdit,
} from "./billing";
import { getAutoEditQueue } from "./queue";
import { templateExtraCredits, type AutoEditOptions } from "./templates";
import { currentClient } from "@/lib/request-client";

function startOfMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function startAutoEdit(args: {
  userId: string;
  assetId: string;
  templateId: string;
  options: AutoEditOptions;
  instructions: string;
  /** Set for each edit of a bulk batch (Phase 4). */
  batchId?: string;
  /** Bulk edits queue behind single ones of the same plan. */
  priorityOffset?: number;
}): Promise<NextResponse> {
  const { userId, assetId, templateId, instructions, batchId } = args;
  const options = { ...args.options };
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, userId: userId, archivedAt: null },
    select: { id: true, name: true, kind: true, duration: true, url: true },
  });
  if (!asset) return NextResponse.json({ error: "Video not found in your library" }, { status: 404 });
  if (asset.kind !== "video") return NextResponse.json({ error: "Autopilot needs a video file" }, { status: 400 });

  const tier = await getUserTier(userId);
  const durationSec = asset.duration ?? 0;
  const lengthRefusal = autoEditLengthRefusal(durationSec, tier);
  if (lengthRefusal) return NextResponse.json({ error: lengthRefusal, code: "length" }, { status: 400 });

  // Own B-roll: only the caller's own, live video/image assets.
  if (options.ownBroll.length) {
    const own = await prisma.asset.findMany({
      where: { id: { in: options.ownBroll }, userId, archivedAt: null, kind: { in: ["video", "image"] } },
      select: { id: true },
    });
    const ok = new Set(own.map((a) => a.id));
    options.ownBroll = options.ownBroll.filter((id) => ok.has(id) && id !== asset.id);
  }

  // 4K: Pro and Agency, within the export length cap — else the edit renders in 1080p.
  if (options.quality === "4k" && checkExportQuality("4k", tier, durationSec)) options.quality = "1080p";

  // AI video shots: what this plan allows, and how many of them are paid.
  options.videoShots = autoEditShotsAllowed(tier, options.videoShots);
  const paidShots = autoEditPaidShots(tier, options.videoShots);

  if (tier === "free") {
    const recent = await prisma.project.findMany({
      where: { userId: userId, productType: "editor", status: { not: "failed" }, createdAt: { gte: startOfMonthUtc() } },
      select: { subtitlesStyle: true },
    });
    const used = recent.filter((r) => isAutoEditProject(r.subtitlesStyle)).length;
    if (used >= AUTO_EDIT_FREE_PER_MONTH) {
      return NextResponse.json(
        { error: `The Free plan includes ${AUTO_EDIT_FREE_PER_MONTH} Autopilot edits a month. Upgrade for more.`, code: "free_limit" },
        { status: 403 },
      );
    }
  }

  const project = await prisma.project.create({
    data: {
      userId: userId,
      client: currentClient(),
      title: asset.name.replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, 120) || "Autopilot edit",
      // An editor project (Home, Continue and the editor all route it as one);
      // subtitlesStyle.autoEdit is what marks it as an Auto Edit.
      productType: "editor",
      status: "processing",
      progress: 0,
      sourceAssetId: asset.id,
      uploadedVideoUrl: asset.url,
      instructions: instructions || null,
      subtitlesStyle: { autoEdit: { templateId, options, ...(batchId ? { batchId } : {}) } } as object,
    },
    select: { id: true },
  });
  const projectId = project.id;
  const refId = autoEditRefId(projectId);
  const discard = () => prisma.project.delete({ where: { id: projectId } }).catch(() => {});

  const minutes = autoEditMinutes(durationSec);
  const minuteSpend = await spendMinutes({ userId: userId, amount: minutes, reason: "spend:auto-edit", refId });
  if (!minuteSpend.ok) {
    await discard();
    return NextResponse.json(
      { error: `Not enough Clip Minutes — this edit needs ${minutes} and you have ${minuteSpend.balances.total}.`, code: "insufficient_minutes", required: minutes, balance: minuteSpend.balances.total },
      { status: 402 },
    );
  }
  // The edit's fee, plus what the chosen style's own paid model costs (Behind the Head's cut-out).
  const baseCredits = AUTO_EDIT_CREDITS + templateExtraCredits(templateId);
  const creditSpend = await spendCredits({ userId: userId, amount: baseCredits, reason: "spend:auto-edit", refId });
  if (!creditSpend.ok) {
    await refundAutoEdit(userId, refId, "no-credits");
    await discard();
    return NextResponse.json(
      { error: `Not enough AI credits — this edit needs ${baseCredits}.`, code: "insufficient_credits", required: baseCredits, balance: creditSpend.balances.total },
      { status: 402 },
    );
  }

  // Each paid AI video shot is its own spend, so one that isn't made refunds alone.
  const videoShotRefIds: string[] = [];
  const refundShots = () => Promise.all(videoShotRefIds.map((r) => refundAutoEdit(userId, r, "video-shot")));
  for (let i = 0; i < paidShots; i++) {
    const shotRef = autoEditShotRefId(projectId, i);
    const s = await spendCredits({ userId: userId, amount: AUTO_EDIT_VIDEO_SHOT_CREDITS, reason: "spend:auto-edit-video-shot", refId: shotRef });
    if (!s.ok) {
      await refundShots();
      await refundAutoEdit(userId, refId, "no-credits");
      await discard();
      const required = baseCredits + paidShots * AUTO_EDIT_VIDEO_SHOT_CREDITS;
      return NextResponse.json(
        { error: `Not enough AI credits for ${paidShots} AI video shot${paidShots === 1 ? "" : "s"} — this edit needs ${required}. Ask for fewer shots or add credits.`, code: "insufficient_credits", required, balance: s.balances.total },
        { status: 402 },
      );
    }
    videoShotRefIds.push(shotRef);
  }

  try {
    await getAutoEditQueue().enqueue(
      `auto-edit-${projectId}`,
      { projectId, userId: userId, assetId: asset.id, templateId, options, ...(instructions ? { instructions } : {}), ...(videoShotRefIds.length ? { videoShotRefIds } : {}) },
      { priority: tierPriority(tier) + (args.priorityOffset ?? 0), rejectOnFailure: true },
    );
  } catch (e) {
    logger.error("auto-edit", `could not queue ${projectId}`, e);
    await refundShots();
    await refundAutoEdit(userId, refId, "enqueue-failed");
    await discard();
    return NextResponse.json({ error: "Couldn't start Autopilot right now. You weren't charged — please try again." }, { status: 503 });
  }

  return NextResponse.json(
    { projectId, status: "processing", minutesCharged: minutes, creditsCharged: baseCredits + paidShots * AUTO_EDIT_VIDEO_SHOT_CREDITS, videoShots: options.videoShots },
    { status: 202 },
  );
}
