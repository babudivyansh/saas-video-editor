import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { spendMinutes } from "@/lib/minutes";
import { spendCredits } from "@/lib/credits";
import { tierPriority } from "@/lib/plans/tiers";
import { getToolConfig } from "@/lib/tool-config";
import { parseS3Url } from "@/lib/s3-url";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { getTranscriptionRuntimeHealth, TRANSCRIPTION_UNAVAILABLE_MESSAGE } from "@/lib/transcription-runtime";
import { normalizeDoc, type TimelineDoc } from "@/lib/editor/types";
import { AUTO_EDIT_TEMPLATES, DEFAULT_AUTO_EDIT_TEMPLATE_ID, parseAutoEditOptions } from "@/lib/auto-edit/templates";
import {
  AUTO_EDIT_CREDITS,
  AUTO_EDIT_FREE_MAX_SEC,
  AUTO_EDIT_FREE_PER_MONTH,
  AUTO_EDIT_MAX_SEC,
  AUTO_EDIT_TWEAK_CREDITS,
  autoEditLengthRefusal,
  autoEditMinutes,
  autoEditRefId,
  isAutoEditProject,
  refundAutoEdit,
  AUTO_EDIT_VIDEO_SHOT_CREDITS,
  autoEditIncludedShots,
  autoEditPaidShots,
  autoEditShotRefId,
  autoEditShotsAllowed,
} from "@/lib/auto-edit/billing";
import { progressStage } from "@/lib/auto-edit/run";
import { getAutoEditQueue } from "@/lib/auto-edit/queue";
import { patchAutoEditMeta, publicAutoEditMeta, readAutoEditMeta } from "@/lib/auto-edit/meta";
import { buildEditMap } from "@/lib/auto-edit/edit-map";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";

// POST /api/auto-edit { assetId, templateId?, instructions?, options? }
//
// Auto Edit (PRD Phase 1, UI "A+"): one uploaded take of up to 3 minutes
// becomes a finished 9:16 edit. Checks everything that can fail for free FIRST
// (asset, length, plan limits, transcription runtime), then charges Clip
// Minutes for the source length + AUTO_EDIT_CREDITS, both under
// autoEditRefId(projectId), and queues lib/auto-edit/run.ts. Any failure after
// the charge refunds both. `templateId: "auto"` lets the AI pick after it has
// listened; `options` = pace + layer switches (templates.ts). Answers 202.
//
// GET   /api/auto-edit                → templates and prices (the picker)
// GET   /api/auto-edit?projectId=...  → status, live AI feed, edit map, videos
// PATCH /api/auto-edit { projectId, title?, rating? }

const MAX_INSTRUCTIONS = 500;
const TEMPLATE_IDS = new Set([...AUTO_EDIT_TEMPLATES.map((t) => t.id as string), "auto"]);

function startOfMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

async function presign(url: string | null | undefined): Promise<string | null> {
  const loc = url ? parseS3Url(url) : null;
  return loc ? getAssetReadUrl(loc.key, 3600) : null;
}

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Coming soon: closed to everyone but admins until launch (lib/auto-edit/launch.ts).
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const assetId = typeof body.assetId === "string" ? body.assetId : "";
  if (!assetId) return NextResponse.json({ error: "assetId required" }, { status: 400 });
  const templateId = body.templateId == null ? DEFAULT_AUTO_EDIT_TEMPLATE_ID : body.templateId;
  if (typeof templateId !== "string" || !TEMPLATE_IDS.has(templateId)) return NextResponse.json({ error: "Unknown template" }, { status: 400 });
  const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, MAX_INSTRUCTIONS) : "";
  const options = parseAutoEditOptions(body.options);

  if (!(await getToolConfig("auto-edit")).enabled) {
    return NextResponse.json({ error: "Auto Edit is temporarily unavailable." }, { status: 503 });
  }
  // Network-free config check, before any charge (same gate as the editor's captions).
  if (!getTranscriptionRuntimeHealth().ok) {
    return NextResponse.json({ error: TRANSCRIPTION_UNAVAILABLE_MESSAGE }, { status: 503 });
  }

  const asset = await prisma.asset.findFirst({
    where: { id: assetId, userId: auth.userId, archivedAt: null },
    select: { id: true, name: true, kind: true, duration: true, url: true },
  });
  if (!asset) return NextResponse.json({ error: "Video not found in your library" }, { status: 404 });
  if (asset.kind !== "video") return NextResponse.json({ error: "Auto Edit needs a video file" }, { status: 400 });

  const tier = await getUserTier(auth.userId);
  const durationSec = asset.duration ?? 0;
  const lengthRefusal = autoEditLengthRefusal(durationSec, tier);
  if (lengthRefusal) return NextResponse.json({ error: lengthRefusal, code: "length" }, { status: 400 });

  // AI video shots: what this plan allows, and how many of them are paid.
  options.videoShots = autoEditShotsAllowed(tier, options.videoShots);
  const paidShots = autoEditPaidShots(tier, options.videoShots);

  if (tier === "free") {
    const recent = await prisma.project.findMany({
      where: { userId: auth.userId, productType: "editor", status: { not: "failed" }, createdAt: { gte: startOfMonthUtc() } },
      select: { subtitlesStyle: true },
    });
    const used = recent.filter((r) => isAutoEditProject(r.subtitlesStyle)).length;
    if (used >= AUTO_EDIT_FREE_PER_MONTH) {
      return NextResponse.json(
        { error: `The Free plan includes ${AUTO_EDIT_FREE_PER_MONTH} Auto Edits a month. Upgrade for more.`, code: "free_limit" },
        { status: 403 },
      );
    }
  }

  const project = await prisma.project.create({
    data: {
      userId: auth.userId,
      title: asset.name.replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, 120) || "Auto Edit",
      // An editor project (Home, Continue and the editor all route it as one);
      // subtitlesStyle.autoEdit is what marks it as an Auto Edit.
      productType: "editor",
      status: "processing",
      progress: 0,
      sourceAssetId: asset.id,
      uploadedVideoUrl: asset.url,
      instructions: instructions || null,
      subtitlesStyle: { autoEdit: { templateId, options } } as object,
    },
    select: { id: true },
  });
  const projectId = project.id;
  const refId = autoEditRefId(projectId);
  const discard = () => prisma.project.delete({ where: { id: projectId } }).catch(() => {});

  const minutes = autoEditMinutes(durationSec);
  const minuteSpend = await spendMinutes({ userId: auth.userId, amount: minutes, reason: "spend:auto-edit", refId });
  if (!minuteSpend.ok) {
    await discard();
    return NextResponse.json(
      { error: `Not enough Clip Minutes — this edit needs ${minutes} and you have ${minuteSpend.balances.total}.`, code: "insufficient_minutes", required: minutes, balance: minuteSpend.balances.total },
      { status: 402 },
    );
  }
  const creditSpend = await spendCredits({ userId: auth.userId, amount: AUTO_EDIT_CREDITS, reason: "spend:auto-edit", refId });
  if (!creditSpend.ok) {
    await refundAutoEdit(auth.userId, refId, "no-credits");
    await discard();
    return NextResponse.json(
      { error: `Not enough AI credits — Auto Edit needs ${AUTO_EDIT_CREDITS}.`, code: "insufficient_credits", required: AUTO_EDIT_CREDITS, balance: creditSpend.balances.total },
      { status: 402 },
    );
  }

  // Each paid AI video shot is its own spend, so one that isn't made refunds alone.
  const videoShotRefIds: string[] = [];
  const refundShots = () => Promise.all(videoShotRefIds.map((r) => refundAutoEdit(auth.userId, r, "video-shot")));
  for (let i = 0; i < paidShots; i++) {
    const shotRef = autoEditShotRefId(projectId, i);
    const s = await spendCredits({ userId: auth.userId, amount: AUTO_EDIT_VIDEO_SHOT_CREDITS, reason: "spend:auto-edit-video-shot", refId: shotRef });
    if (!s.ok) {
      await refundShots();
      await refundAutoEdit(auth.userId, refId, "no-credits");
      await discard();
      const required = AUTO_EDIT_CREDITS + paidShots * AUTO_EDIT_VIDEO_SHOT_CREDITS;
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
      { projectId, userId: auth.userId, assetId: asset.id, templateId, options, ...(instructions ? { instructions } : {}), ...(videoShotRefIds.length ? { videoShotRefIds } : {}) },
      { priority: tierPriority(tier), rejectOnFailure: true },
    );
  } catch (e) {
    logger.error("auto-edit", `could not queue ${projectId}`, e);
    await refundShots();
    await refundAutoEdit(auth.userId, refId, "enqueue-failed");
    await discard();
    return NextResponse.json({ error: "Couldn't start Auto Edit right now. You weren't charged — please try again." }, { status: 503 });
  }

  return NextResponse.json(
    { projectId, status: "processing", minutesCharged: minutes, creditsCharged: AUTO_EDIT_CREDITS + paidShots * AUTO_EDIT_VIDEO_SHOT_CREDITS, videoShots: options.videoShots },
    { status: 202 },
  );
}

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const projectId = req.nextUrl.searchParams.get("projectId");

  if (!projectId) {
    return NextResponse.json({
      templates: AUTO_EDIT_TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description })),
      defaultTemplateId: DEFAULT_AUTO_EDIT_TEMPLATE_ID,
      credits: AUTO_EDIT_CREDITS,
      tweakCredits: AUTO_EDIT_TWEAK_CREDITS,
      videoShotCredits: AUTO_EDIT_VIDEO_SHOT_CREDITS,
      includedVideoShots: autoEditIncludedShots(await getUserTier(auth.userId)),
      maxSec: AUTO_EDIT_MAX_SEC,
      freeMaxSec: AUTO_EDIT_FREE_MAX_SEC,
    });
  }

  const p = await prisma.project.findFirst({
    where: { id: projectId, userId: auth.userId, productType: "editor" },
    select: {
      id: true, title: true, status: true, progress: true, failureReason: true, videoUrl: true, warnings: true,
      subtitlesStyle: true, editorDoc: true, sourceAssetId: true,
      sourceAsset: { select: { s3Key: true, name: true, duration: true } },
    },
  });
  const meta = p ? readAutoEditMeta(p.subtitlesStyle) : null;
  if (!p || !meta) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const done = p.status === "completed";
  const doc = done && p.editorDoc ? normalizeDoc(p.editorDoc as unknown as TimelineDoc) : null;
  return NextResponse.json({
    projectId: p.id,
    title: p.title,
    status: p.status,
    progress: p.progress,
    stage: done ? "done" : progressStage(p.progress),
    failureReason: p.status === "failed" ? p.failureReason : null,
    videoUrl: done ? await presign(p.videoUrl) : null,
    sourceVideoUrl: p.sourceAsset ? await getAssetReadUrl(p.sourceAsset.s3Key, 3600) : null,
    source: p.sourceAsset ? { assetId: p.sourceAssetId, name: p.sourceAsset.name, durationSec: p.sourceAsset.duration } : null,
    meta: publicAutoEditMeta(meta),
    editMap: doc ? buildEditMap(doc, meta.hookSec ?? 0) : null,
    warnings: p.warnings ?? null,
    editorHref: `/dashboard/editor?projectId=${p.id}`,
  });
}

async function handlePATCH(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  if (!body || !projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const p = await prisma.project.findFirst({ where: { id: projectId, userId: auth.userId, productType: "editor" }, select: { subtitlesStyle: true } });
  if (!p || !isAutoEditProject(p.subtitlesStyle)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ").slice(0, 120) : "";
    if (!title) return NextResponse.json({ error: "Title can't be empty" }, { status: 400 });
    await prisma.project.update({ where: { id: projectId }, data: { title } });
  }
  if (body.rating !== undefined) {
    if (body.rating !== "up" && body.rating !== "down" && body.rating !== null) return NextResponse.json({ error: "rating must be up, down or null" }, { status: 400 });
    await patchAutoEditMeta(projectId, { rating: body.rating });
  }
  return NextResponse.json({ ok: true });
}

export const POST = withRateLimit(handlePOST, { limit: 5, windowSec: 60, keyBy: "user", name: "auto-edit:start" });
export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "auto-edit:status" });
export const PATCH = withRateLimit(handlePATCH, { limit: 30, windowSec: 60, keyBy: "user", name: "auto-edit:update" });
