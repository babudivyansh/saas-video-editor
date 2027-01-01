// Server-only editor render job: download assets → probe audio streams →
// build filtergraph → run ffmpeg with progress → upload → update Project.
// Enqueued by app/api/editor/render/route.ts via createRenderQueue.

import os from "os";
import path from "path";
import fs from "fs";
import { spawn } from "child_process";
import { prisma } from "@/lib/prisma";
import { setRenderProgress } from "@/lib/render-queue";
import { restoreSpend } from "@/lib/credits";
import { redis } from "@/lib/redis";
import { runFFmpegWithProgress, ffmpegBin } from "@/utils/ffmpeg-render";
import { uploadFileToS3 } from "@/utils/s3-upload";
import { downloadFile } from "@/utils/download";
import { logger } from "@/lib/logger";
import { markQuestComplete } from "@/lib/quests";
import { notify } from "@/lib/notify";
import type { TimelineDoc } from "./types";
import { normalizeDoc, validateDoc } from "./types";
import { exportView } from "./doc-utils";
import { provenanceArgs } from "@/lib/video-studio/label";
import { provenanceForAssets } from "@/lib/video-studio/provenance";
import { buildFilterGraph, maybeUseFilterScript, parseProbe, writeTextFiles, type ClipInput } from "./filtergraph";
import { generateCaptionASS } from "./caption-ass";
import { docDimensions } from "./types";
import { templateCaptionGroups } from "@clipiro/shared/captions";
import { planEmoji } from "@clipiro/shared/caption-emoji";
import { effectiveCaptionTemplate } from "@clipiro/shared/caption-style";
import { buildCaptionTrack, type CaptionTrack } from "@/lib/captions/engine";
import { sanitizeCaptionWord } from "@/lib/caption-sanitize";
import { classifyRenderFailure } from "./render-failure";
import { exportFrame, isExportQuality, qualityScale, renderTimeoutMs, type ExportQuality } from "./export-quality";

export const EDITOR_RENDER_CREDIT_COST = 1;

// What the CURRENT export of a project was charged. An export costs 0, 1 or 3
// credits since 2026-10-30 (lib/render-pricing.ts), and its refId
// `editor-render:${projectId}` is shared by every export of that project, so a
// refund can't be "whatever is refundable on the refId" — that would hand back
// an earlier, successful export's credit. The route records the charge here;
// the worker's failure refund and the stale-render sweep read it.
const chargeKey = (projectId: string) => `editor-render-charge:${projectId}`;

export async function recordRenderCharge(projectId: string, credits: number): Promise<void> {
  await redis.set(chargeKey(projectId), String(credits), "EX", 7 * 24 * 60 * 60);
}

/** Falls back to the old flat price for a job queued before the key existed. */
export async function renderChargeFor(projectId: string): Promise<number> {
  const raw = await redis.get(chargeKey(projectId)).catch(() => null);
  const n = raw === null ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : EDITOR_RENDER_CREDIT_COST;
}

export interface EditorRenderPayload {
  projectId: string;
  /** assetId → public/presigned URL resolved server-side at enqueue time */
  assetUrls: Record<string, string>;
  /** Checked against the plan by the route; absent on jobs queued before 4K existed. */
  quality?: ExportQuality;
}

// Probe whether a media file has an audio stream by parsing ffmpeg -i stderr.
export async function hasAudioStream(filePath: string): Promise<boolean> {
  return (await probeInputStreams(filePath)).hasAudio;
}

/**
 * One `ffmpeg -i` probe: an audio stream, and VP9 carrying alpha (WebM's
 * alpha_mode tag), which must be decoded with libvpx to keep the cut-out.
 */
export function probeInputStreams(filePath: string): Promise<{ hasAudio: boolean; vp9Alpha: boolean }> {
  return new Promise((resolve) => {
    // Use the one resolved, exec-bit-restored binary from ffmpeg-render. The
    // previous `require("ffmpeg-static")` returned Next's rewritten "\ROOT\…"
    // path on the standalone build and skipped the chmod that keeps a deploy
    // from failing every spawn with EACCES.
    const proc = spawn(ffmpegBin, ["-i", filePath], { windowsHide: true });
    let stderr = "";
    let settled = false;
    // A probe should be near-instant; if it hangs, kill it rather than let it
    // block the render queue behind it (see utils/ffmpeg-render.ts).
    const timer = setTimeout(() => { proc.kill("SIGKILL"); }, 30_000);
    const finish = (value: { hasAudio: boolean; vp9Alpha: boolean }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", () => finish(parseProbe(stderr)));
    proc.on("error", () => finish({ hasAudio: false, vp9Alpha: false }));
  });
}

/**
 * Tells the owner how the export went (bell + phone push). The phone leaves
 * the Export screen while the server renders, so the result must find them.
 */
async function notifyExport(projectId: string, outcome: "completed" | "failed", reason?: string) {
  try {
    const proj = await prisma.project.findUnique({ where: { id: projectId }, select: { userId: true, title: true } });
    if (!proj) return;
    const href = `/dashboard/editor?projectId=${projectId}`;
    await notify(
      outcome === "completed"
        ? { userId: proj.userId, type: "editor_export_complete", title: "Your video is ready 🎬", body: `“${proj.title}” finished exporting.`, href }
        : { userId: proj.userId, type: "editor_export_failed", title: "Your export didn’t finish", body: reason ?? "Your credit was refunded.", href },
    );
  } catch (e) {
    logger.error("editor-render", `notify failed for ${projectId}`, e);
  }
}

async function refundCredit(projectId: string) {
  try {
    const proj = await prisma.project.findUnique({ where: { id: projectId }, select: { userId: true } });
    if (!proj) return;
    const amount = await renderChargeFor(projectId);
    if (amount === 0) return; // a free render: nothing was spent
    // Restores exactly the buckets the route's spend drained (ledger refId).
    await restoreSpend({
      userId: proj.userId,
      refId: `editor-render:${projectId}`,
      amount,
      reason: "refund:editor-render-failed",
    });
  } catch (e) {
    logger.error("editor-render", `refund failed for ${projectId}`, e);
  }
}

export interface RenderTimelineInput {
  doc: TimelineDoc;
  /** The owner: decides the free-tier watermark and 720p cap. */
  userId: string;
  /** assetId → presigned URL, resolved at enqueue time. */
  assetUrls: Record<string, string>;
  /** Prefix for this render's temp files; unique per render. */
  tag: string;
  outPath: string;
  /** Every temp file made is pushed here for the caller to delete. */
  tempFiles: string[];
  /** 5-20 while downloading, 20-85 while ffmpeg runs. */
  onProgress: (stage: "downloading" | "rendering", percent: number) => Promise<void>;
  /** 1080p unless asked; 4K doubles every side (export-quality.ts). */
  quality?: ExportQuality;
  /** A quick half-size (540p) preview render (Auto Edit's draft); overrides quality. */
  draft?: boolean;
}

/**
 * The render itself, shared by the editor export (one file per project) and
 * Caption Studio's multi-ratio export (lib/editor/caption-export.ts): download
 * the doc's media, build the caption tracks and filtergraph for the doc's own
 * frame, and run ffmpeg into outPath. Status, upload and refunds stay with the
 * caller.
 */
export async function renderTimeline({ doc: rawDoc, userId, assetUrls, tag, outPath, tempFiles, onProgress, quality = "1080p", draft = false }: RenderTimelineInput): Promise<void> {
  // Hidden/muted tracks and hidden clips are left out (track header switches).
  const doc = exportView(rawDoc);
  const tmp = os.tmpdir();
  // ── Download unique assets ──
  await onProgress("downloading", 5);

  const imageAssetIds = new Set(doc.tracks.image.map((c) => c.assetId));

  const assets = new Map<string, ClipInput>();
  const entries = Object.entries(assetUrls);
  for (let i = 0; i < entries.length; i++) {
    const [assetId, url] = entries[i];
    const ext = path.extname(new URL(url).pathname) || ".mp4";
    const localPath = path.join(/*turbopackIgnore: true*/ tmp, `${tag}-${assetId}${ext}`);
    await downloadFile(url, localPath);
    tempFiles.push(localPath);
    const isImage = imageAssetIds.has(assetId);
    const probe = isImage ? { hasAudio: false, vp9Alpha: false } : await probeInputStreams(localPath);
    assets.set(assetId, { filePath: localPath, hasAudio: probe.hasAudio, isImage, ...(probe.vp9Alpha ? { vp9Alpha: true } : {}) });
    const pct = 5 + Math.round(((i + 1) / entries.length) * 15);
    await onProgress("downloading", pct);
  }

  // Free-tier renders are watermarked + 720p-capped. Tier is re-derived
  // here (not passed in the payload) so it's decided in one place and is
  // correct even for jobs that sat in the queue across an upgrade.
  const { getUserTier } = await import("@/lib/auth");
  const tier = await getUserTier(userId);
  await renderDocFromFiles({ doc, assets, tag, outPath, tempFiles, onProgress, quality, draft, watermark: tier === "free", provenance: await provenanceForAssets([...assets.keys()]) });
}

/**
 * The ffmpeg half of a render, from files already on disk: captions, text
 * files, the filter graph and the run. renderTimeline() downloads the doc's
 * assets and calls this; Autopilot's preview builder (scripts/) calls it with
 * local sample files.
 */
export async function renderDocFromFiles({ doc: rawDoc, assets, tag, outPath, tempFiles, onProgress, quality = "1080p", draft = false, watermark, provenance }: {
  doc: TimelineDoc;
  assets: Map<string, ClipInput>;
  tag: string;
  outPath: string;
  tempFiles: string[];
  onProgress: RenderTimelineInput["onProgress"];
  quality?: ExportQuality;
  draft?: boolean;
  watermark: boolean;
  /** Written into the file: what part of it AI made (lib/video-studio/provenance.ts). */
  provenance?: string | null;
}): Promise<void> {
  const doc = exportView(rawDoc);
  const tmp = os.tmpdir();
  // ── Build + run ffmpeg ──
  const textFiles = writeTextFiles(doc, tmp, tag);
  for (const p of textFiles.values()) tempFiles.push(p);

  // The frame this render draws at: half size for a draft, else the quality's.
  const renderScale = draft ? 0.5 : qualityScale(quality);
  const base = docDimensions(doc);
  const renderFrame = draft ? { w: base.w * renderScale, h: base.h * renderScale } : exportFrame(base, quality);

  // Plain cues keep the editor's own per-cue styling; cues carrying a
  // caption template are burned by the template engine instead.
  let captionAssPath: string | undefined;
  const plainCues = doc.tracks.caption.filter((c) => !c.templateId);
  if (plainCues.length > 0) {
    captionAssPath = path.join(tmp, `${tag}-captions.ass`);
    generateCaptionASS(plainCues, renderFrame, captionAssPath);
    tempFiles.push(captionAssPath);
  }
  const { w: capW, h: capH } = renderFrame;
  const captionTemplateTracks: { track: CaptionTrack; assPath: string }[] = [];
  templateCaptionGroups(doc.tracks.caption).forEach((group, i) => {
    const { template, positionY, positionX } = effectiveCaptionTemplate(group.templateId, doc.captionStyle, { w: capW, h: capH });
    const words = group.words
      .map((w) => ({ ...w, word: sanitizeCaptionWord(w.word).trim() }))
      .filter((w) => w.word);
    if (!words.length) return;
    const track = buildCaptionTrack({
      words,
      template,
      W: capW,
      H: capH,
      accent: group.accent,
      positionY,
      positionX,
      emoji: planEmoji(words, template.emoji !== "none"),
    });
    const assPath = path.join(tmp, `${tag}-template-${i}.ass`);
    fs.writeFileSync(assPath, track.ass);
    tempFiles.push(assPath);
    captionTemplateTracks.push({ track, assPath });
  });

  const result = buildFilterGraph({
    doc, assets, textFiles, captionAssPath, captionTemplateTracks,
    watermark,
    scale: renderScale,
    outputPath: outPath,
  });
  const scriptPath = path.join(tmp, `${tag}-graph.txt`);
  const args = maybeUseFilterScript(result, scriptPath);
  if (args !== result.args) tempFiles.push(scriptPath);

  // The output path is always the last argument.
  if (provenance) args.splice(-1, 0, ...provenanceArgs(provenance));

  await onProgress("rendering", 20);
  await runFFmpegWithProgress(args, async (pct) => {
    await onProgress("rendering", 20 + Math.round((pct / 100) * 65));
  }, renderTimeoutMs(result.durationSec, quality));
}

export async function editorRenderJob(payload: EditorRenderPayload): Promise<void> {
  const { projectId, assetUrls } = payload;
  const quality: ExportQuality = isExportQuality(payload.quality) ? payload.quality : "1080p";
  const tmp = os.tmpdir();
  const tempFiles: string[] = [];
  const outPath = path.join(tmp, `editor-${projectId}-out.mp4`);
  tempFiles.push(outPath);

  try {
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project?.editorDoc) throw new Error("Project has no editor document");
    // Backfills any track arrays missing from an older saved doc (e.g. one
    // predating the caption track) — this re-fetches editorDoc independently
    // of whatever validation already ran when the render was enqueued, so it
    // must normalize defensively rather than assume an upstream caller did.
    const doc = normalizeDoc(project.editorDoc as unknown as TimelineDoc);
    // The render route validated the doc it was handed, but this is a fresh
    // read: a save after that check (or before a retry) would otherwise reach
    // ffmpeg unchecked. Fails into the catch below: marked failed, refunded.
    const docError = validateDoc(doc);
    if (docError) throw new Error(`Editor document failed validation: ${docError}`);

    await renderTimeline({
      doc,
      userId: project.userId,
      assetUrls,
      tag: `editor-${projectId}`,
      outPath,
      tempFiles,
      quality,
      onProgress: async (stage, pct) => {
        await setRenderProgress(projectId, stage, pct);
        // Downloads are few and slow, so each step is saved; ffmpeg reports
        // many times a second, so those writes don't hold the render up.
        if (stage === "downloading") await prisma.project.update({ where: { id: projectId }, data: { progress: pct } });
        else prisma.project.update({ where: { id: projectId }, data: { progress: pct } }).catch(() => {});
      },
    });

    // ── Upload ──
    await setRenderProgress(projectId, "uploading", 90);
    await prisma.project.update({ where: { id: projectId }, data: { progress: 90 } });
    const videoUrl = await uploadFileToS3(outPath, `renders/${projectId}.mp4`, "video/mp4");

    await prisma.project.update({
      where: { id: projectId },
      data: { status: "completed", progress: 100, videoUrl },
    });
    void markQuestComplete(project.userId, "first-export");
    await setRenderProgress(projectId, "completed", 100);
    await notifyExport(projectId, "completed");
  } catch (err) {
    // classification never throws and never echoes the raw error text back to
    // the project owner — the full message/stack (which can include ffmpeg
    // stderr, S3 keys, local paths) still reaches engineering via logger.error
    // -> Sentry, tagged with the category for easy triage.
    const { category, userMessage } = classifyRenderFailure(err);
    logger.error("editor-render", `failed for ${projectId} [${category}]`, err);
    await prisma.project
      .update({ where: { id: projectId }, data: { status: "failed", failureReason: userMessage } })
      .catch(() => {});
    await setRenderProgress(projectId, "failed");
    await refundCredit(projectId);
    await notifyExport(projectId, "failed", `${userMessage} Your credit was refunded.`);
  } finally {
    for (const f of tempFiles) {
      try {
        fs.unlinkSync(f);
      } catch {}
    }
  }
}
