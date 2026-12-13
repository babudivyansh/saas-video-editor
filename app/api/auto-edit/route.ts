import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { getToolConfig } from "@/lib/tool-config";
import { parseS3Url } from "@/lib/s3-url";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { getTranscriptionRuntimeHealth, TRANSCRIPTION_UNAVAILABLE_MESSAGE } from "@/lib/transcription-runtime";
import { normalizeDoc, type TimelineDoc } from "@/lib/editor/types";
import { AUTO_EDIT_TEMPLATES, DEFAULT_AUTO_EDIT_TEMPLATE_ID, parseAutoEditOptions } from "@/lib/auto-edit/templates";
import {
  AUTO_EDIT_CREDITS,
  AUTO_EDIT_FREE_MAX_SEC,
  AUTO_EDIT_MAX_SEC,
  AUTO_EDIT_TWEAK_CREDITS,
  isAutoEditProject,
  AUTO_EDIT_VIDEO_SHOT_CREDITS,
  autoEditIncludedShots,
} from "@/lib/auto-edit/billing";
import { progressStage } from "@/lib/auto-edit/run";
import { startAutoEdit } from "@/lib/auto-edit/start-edit";
import { getTemplateReach, topTemplates } from "@/lib/auto-edit/ranking";
import { patchAutoEditMeta, publicAutoEditMeta, readAutoEditMeta } from "@/lib/auto-edit/meta";
import { animatedGraphicsConfigured } from "@/lib/auto-edit/graphics/render";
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
    return NextResponse.json({ error: "Autopilot is temporarily unavailable." }, { status: 503 });
  }
  // Network-free config check, before any charge (same gate as the editor's captions).
  if (!getTranscriptionRuntimeHealth().ok) {
    return NextResponse.json({ error: TRANSCRIPTION_UNAVAILABLE_MESSAGE }, { status: 503 });
  }

  return startAutoEdit({ userId: auth.userId, assetId, templateId, options, instructions });
}

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const projectId = req.nextUrl.searchParams.get("projectId");

  if (!projectId) {
    return NextResponse.json({
      templates: AUTO_EDIT_TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description, ...(t.extraCredits ? { extraCredits: t.extraCredits } : {}) })),
      defaultTemplateId: DEFAULT_AUTO_EDIT_TEMPLATE_ID,
      credits: AUTO_EDIT_CREDITS,
      // False until the graphics worker is set up: the picker then hides its switch.
      animatedText: animatedGraphicsConfigured(),
      tweakCredits: AUTO_EDIT_TWEAK_CREDITS,
      videoShotCredits: AUTO_EDIT_VIDEO_SHOT_CREDITS,
      // Phase 4: how each template's posts actually did, and the proven best.
      reach: await getTemplateReach().then((r) => ({ templates: r, top: topTemplates(r) })),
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
    // While the full-quality render finishes, the quick draft (if it's up).
    draftUrl: !done && p.status === "processing" && meta.draftUrl ? await presign(meta.draftUrl) : null,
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
