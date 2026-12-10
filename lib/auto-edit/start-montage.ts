// Starting a Trend montage (Release 3): checks the clips and the plan limits
// for free, then charges Clip Minutes for the (estimated) output plus
// MONTAGE_CREDITS under the project's refId, and queues it on the same
// "auto-edit" queue as an edit (run.ts → runMontage). Any failure after a
// charge refunds it. Answers with the response the route sends (202 on success).

import { NextResponse } from "next/server";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { spendMinutes } from "@/lib/minutes";
import { spendCredits } from "@/lib/credits";
import { tierPriority } from "@/lib/plans/tiers";
import { currentClient } from "@/lib/request-client";
import { AUTO_EDIT_FREE_PER_MONTH, autoEditMinutes, autoEditRefId, isAutoEditProject, refundAutoEdit } from "./billing";
import { getAutoEditQueue } from "./queue";
import { DEFAULT_AUTO_EDIT_OPTIONS } from "./templates";
import { estimateMontageSec, MONTAGE_CREDITS, MONTAGE_STILL_SEC, montageTemplateId, type MontageFormat } from "./montage-formats";

function startOfMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function startMontage(args: {
  userId: string;
  format: MontageFormat;
  assetIds: string[];
  labels: (string | null)[];
  title: string | null;
}): Promise<NextResponse> {
  const { userId, format, title } = args;
  const found = await prisma.asset.findMany({
    where: { id: { in: args.assetIds }, userId, archivedAt: null, kind: { in: ["video", "image"] } },
    select: { id: true, kind: true, duration: true },
  });
  const ok = new Map(found.map((a) => [a.id, a]));
  const keep = args.assetIds.map((id, i) => ({ id, label: args.labels[i] ?? null })).filter((x) => {
    const a = ok.get(x.id);
    return a && (a.kind === "image" || (a.duration ?? 0) > 0.3);
  });
  if (keep.length < format.minItems) {
    return NextResponse.json({ error: `${format.label} needs at least ${format.minItems} clips or photos from your library.` }, { status: 400 });
  }

  const tier = await getUserTier(userId);
  if (tier === "free") {
    const recent = await prisma.project.findMany({
      where: { userId, productType: "editor", status: { not: "failed" }, createdAt: { gte: startOfMonthUtc() } },
      select: { subtitlesStyle: true },
    });
    if (recent.filter((r) => isAutoEditProject(r.subtitlesStyle)).length >= AUTO_EDIT_FREE_PER_MONTH) {
      return NextResponse.json(
        { error: `The Free plan includes ${AUTO_EDIT_FREE_PER_MONTH} Autopilot edits a month. Upgrade for more.`, code: "free_limit" },
        { status: 403 },
      );
    }
  }

  const montage = { format: format.id, assetIds: keep.map((x) => x.id), labels: keep.map((x) => x.label), title };
  const templateId = montageTemplateId(format.id);
  const first = keep[0]!.id;
  const project = await prisma.project.create({
    data: {
      userId,
      client: currentClient(),
      title: (title ?? format.label).slice(0, 120),
      productType: "editor",
      status: "processing",
      progress: 0,
      sourceAssetId: first,
      subtitlesStyle: { autoEdit: { templateId, options: DEFAULT_AUTO_EDIT_OPTIONS, montage } } as object,
    },
    select: { id: true },
  });
  const projectId = project.id;
  const refId = autoEditRefId(projectId);
  const discard = () => prisma.project.delete({ where: { id: projectId } }).catch(() => {});

  // Minutes for what comes out (a montage has no long source to bill).
  const outSec = estimateMontageSec(format, keep.length);
  const minutes = autoEditMinutes(Math.max(outSec, MONTAGE_STILL_SEC));
  const minuteSpend = await spendMinutes({ userId, amount: minutes, reason: "spend:auto-edit-montage", refId });
  if (!minuteSpend.ok) {
    await discard();
    return NextResponse.json(
      { error: `Not enough Clip Minutes — this montage needs ${minutes} and you have ${minuteSpend.balances.total}.`, code: "insufficient_minutes", required: minutes, balance: minuteSpend.balances.total },
      { status: 402 },
    );
  }
  const creditSpend = await spendCredits({ userId, amount: MONTAGE_CREDITS, reason: "spend:auto-edit-montage", refId });
  if (!creditSpend.ok) {
    await refundAutoEdit(userId, refId, "no-credits");
    await discard();
    return NextResponse.json(
      { error: `Not enough AI credits — a montage needs ${MONTAGE_CREDITS}.`, code: "insufficient_credits", required: MONTAGE_CREDITS, balance: creditSpend.balances.total },
      { status: 402 },
    );
  }

  try {
    await getAutoEditQueue().enqueue(
      `auto-edit-${projectId}`,
      { projectId, userId, assetId: first, templateId, montage },
      { priority: tierPriority(tier), rejectOnFailure: true },
    );
  } catch (e) {
    logger.error("auto-edit", `could not queue montage ${projectId}`, e);
    await refundAutoEdit(userId, refId, "enqueue-failed");
    await discard();
    return NextResponse.json({ error: "Couldn't start Autopilot right now. You weren't charged — please try again." }, { status: 503 });
  }
  return NextResponse.json({ projectId, status: "processing", minutesCharged: minutes, creditsCharged: MONTAGE_CREDITS }, { status: 202 });
}
