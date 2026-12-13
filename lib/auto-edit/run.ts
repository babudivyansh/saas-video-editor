// Auto Edit job (PRD stages 1-5): one uploaded take → transcript → AI plan →
// generated B-roll → editor TimelineDoc → rendered MP4. Queued by
// app/api/auto-edit/route.ts (a new edit) and app/api/auto-edit/tweak/route.ts
// (a quick tweak of a finished one) on the "auto-edit" render queue.
//
// The render reuses the editor's own renderTimeline() — Auto Edit has no
// renderer of its own. As each stage decides something, it is written to the
// project's meta (meta.ts `live`) so the progress screen can show it.
//
// A new edit saves its doc BEFORE rendering, so "Open in editor" works even
// when the render fails. A tweak saves its doc and video together only once
// the render succeeds, so a failed tweak leaves the previous edit untouched.
//
// Money: the route charged under payload.refId. A failure refunds it, but only
// on the run's LAST attempt (or a failure a retry can't fix), so a transient
// error retried by BullMQ isn't refunded and then served for free.

import fs from "fs";
import os from "os";
import path from "path";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { NonRetryableError, setRenderProgress, type JobContext } from "@/lib/render-queue";
import { downloadFile } from "@/utils/download";
import { extractAudio, probeMediaDuration, runFFmpegArgs } from "@/utils/ffmpeg-render";
import { getAssetReadUrl, uploadFileToS3 } from "@/utils/s3-upload";
import { transcribe } from "@/lib/transcription";
import { saveToolResult } from "@/lib/tool-results";
import { notify } from "@/lib/notify";
import { getAutoClipAiConfig } from "@/lib/autoclip-ai/config";
import { AiBudget } from "@/lib/autoclip-ai/budget";
import { collectVideoBroll, falConfigured, generateImageBroll, submitVideoBroll } from "@/lib/autoclip-ai/broll-generate";
import { restoreSpend } from "@/lib/credits";
import { renderTimeline } from "@/lib/editor/render-job";
import { classifyRenderFailure } from "@/lib/editor/render-failure";
import { validateDoc, type TimelineDoc } from "@/lib/editor/types";
import { newClipId } from "@/lib/editor/caption-generation";
import type { WordTiming } from "@/utils/elevenlabs";
import {
  AUTO_EDIT_TEMPLATES,
  DEFAULT_AUTO_EDIT_TEMPLATE_ID,
  applyAutoEditOptions,
  parseAutoEditOptions,
  resolveAutoEditTemplate,
  type AutoEditFormat,
  type AutoEditOptions,
  type AutoEditTemplate,
} from "./templates";
import { chooseAutoEditTemplateId, generateAutoEditPlan, type AutoEditPlan } from "./plan";
import { addBehindCutout, assembleAutoEditDoc, behindCutoutRange, dropBehind } from "./assemble";
import { assembleMontageDoc, findMontageFormat, montageTemplateId, MONTAGE_STILL_SEC, type MontageItem } from "./montage";
import { pickMusicTrack } from "./music";
import { findSfx, type SfxKind } from "./sfx";
import { autoEditRefId, refundAutoEdit } from "./billing";
import { patchAutoEditMeta, readAutoEditMeta, type AutoEditLive, type AutoEditRunCache } from "./meta";
import { getCachedTake, setCachedTake, type CachedTake } from "./suggest";
import { analyzeSource, measureClipColour } from "./analyze";
import { speakerCount, startVision, visionSummary } from "./vision";
import { arrowSvg, dimSvg, lightLeakSvg, lowerBarSvg, renderSvgPng, ringSvg, toggleSvg } from "./shapes";
import { falCancel, falPollUntilDone, falSubmit, extractResultUrl } from "@/lib/fal";
import { downloadFalResult, stageForProvider } from "@/lib/editor/ai-jobs";
import { detectMusicBeats } from "./beats";
import { animatedGraphicsConfigured, animateGraphics } from "./graphics/render";
import { applyTemplateOverride } from "./template-overrides";
import { loadTemplateOverrides } from "./template-overrides-db";
import { keptIndexes, scoreBroll } from "./broll-score";
import { describeOwnClips, fillCrop, loadOwnAssets, type OwnAsset } from "./own-broll";
import { makeLineFixes, type LineFix } from "./line-fix";
import { parseS3Url } from "@/lib/s3-url";
import { stillMotionArgs } from "@/lib/autoclip-ai/broll-generate";
import { emojiAssetName } from "@clipiro/shared/caption-emoji";
import { applyBrandKit, loadBrandKit } from "./brand";

export interface AutoEditPayload {
  projectId: string;
  userId: string;
  assetId: string;
  /** A template id, or "auto" (Let AI choose). */
  templateId: string;
  instructions?: string;
  options?: AutoEditOptions;
  /** Everything this run charged sits under this refId (default: the project's). */
  refId?: string;
  /** Set for a quick tweak of a finished edit. */
  tweak?: { n: number; newBroll: boolean };
  /**
   * Phase 3: one refId per PAID AI video shot (shots past the plan's
   * included ones). A shot that isn't made refunds one of these.
   */
  videoShotRefIds?: string[];
  /** Trend montage (Release 3): several clips cut to the beat in a format, instead of one talking take. */
  montage?: { format: string; assetIds: string[]; labels: (string | null)[]; title: string | null };
}

/** Progress bands the UI turns into stage names (progressStage below). */
export const AUTO_EDIT_PROGRESS = {
  transcribing: 5,
  planning: 20,
  broll: 30,
  assembling: 55,
  rendering: 60,
  /** The 540p draft is up (first-run edits only). */
  drafted: 70,
  uploading: 95,
} as const;
export type AutoEditStage = Exclude<keyof typeof AUTO_EDIT_PROGRESS, "drafted"> | "done";

export function progressStage(progress: number): AutoEditStage {
  if (progress >= 100) return "done";
  // "drafted" is a milestone inside rendering, not a stage of its own.
  const order = Object.entries(AUTO_EDIT_PROGRESS).filter(([s]) => s !== "drafted").sort((a, b) => b[1] - a[1]);
  for (const [stage, from] of order) if (progress >= from) return stage as AutoEditStage;
  return "transcribing";
}

/** Transcription has 60 s timeouts per provider but its last fallback (fal) has none. */
export const TRANSCRIBE_DEADLINE_MS = 4 * 60 * 1000;
/** No edit of a ≤3 min take should take this long; past it, fail and refund rather than hang. */
export const JOB_DEADLINE_MS = 25 * 60 * 1000;

class DeadlineError extends Error {}

/** Rejects with DeadlineError after `ms` (the work itself is not cancelled). */
function withDeadline<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(`${what} took longer than ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** The user-facing message for a failure we raise ourselves. */
class AutoEditFailure extends NonRetryableError {}

/**
 * Speech-to-text itself failed (every provider). Retryable — a provider out of
 * quota or briefly down may be back on the next attempt — but its message is
 * about transcription, not the generic "error while rendering".
 */
class TranscribeError extends Error {
  constructor(readonly userMessage: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

async function setProgress(projectId: string, progress: number) {
  await prisma.project.update({ where: { id: projectId }, data: { progress } }).catch(() => {});
}

/**
 * One B-roll per planned window; a failed or over-budget one is just left out.
 * The first `videoShots` windows also get a generated AI video (Phase 3),
 * submitted up front and collected after the images: a shot that isn't ready
 * in time keeps its image. Returns how many video shots were actually made.
 */
async function generateBroll(args: {
  plan: AutoEditPlan;
  template: AutoEditTemplate;
  format: AutoEditFormat;
  videoShots: number;
  userId: string;
  projectId: string;
  tmp: string;
  onProgress: (done: boolean[]) => Promise<void>;
  /** The user's own clips the plan may cut to. */
  ownAssets?: OwnAsset[];
}): Promise<{ broll: AutoEditRunCache["broll"]; videoShotsMade: number }> {
  const out: AutoEditRunCache["broll"] = [];
  const done = args.plan.broll.map(() => false);
  // The user's own clips first: nothing to generate.
  for (const [i, b] of args.plan.broll.entries()) {
    if (!b.assetId) continue;
    const a = args.ownAssets?.find((x) => x.id === b.assetId);
    const placed = a ? await placeOwnClip(a, b, args.format, args.userId, args.projectId, args.tmp) : null;
    if (placed) out.push(placed);
    done[i] = true;
  }
  const generate = args.plan.broll.filter((b) => !b.assetId);
  if (generate.length === 0 || !falConfigured()) {
    out.sort((x, y) => x.startSec - y.startSec);
    return { broll: out, videoShotsMade: 0 };
  }
  const cfg = await getAutoClipAiConfig();
  const shots = Math.min(args.videoShots, generate.length);
  const budget = new AiBudget(cfg.unitCostUsd.falImage * Math.max(1, args.template.broll.max) + cfg.unitCostUsd.falVideo * shots + 1e-6);
  const aspect = args.format === "long" ? "16:9" : "9:16";
  // Videos take minutes: ask for them before drawing any image.
  const pending = await Promise.all(generate.slice(0, shots).map((b, i) =>
    submitVideoBroll({ queries: [b.prompt], sentence: b.sentence, clip: 100 + i, cfg, budget })));
  const scored: { outIndex: number; s3Url: string; sentence: string }[] = [];
  for (let i = 0; i < args.plan.broll.length; i++) {
    const b = args.plan.broll[i]!;
    if (b.assetId) continue;
    const durationSec = b.endSec - b.startSec;
    const s3Url = await generateImageBroll({
      queries: [b.prompt], sentence: b.sentence, aspect, durationSec,
      userId: args.userId, projectId: args.projectId, clip: i, cfg, budget,
    });
    if (s3Url) {
      const saved = await saveToolResult({
        userId: args.userId,
        toolSlug: "auto-edit",
        source: { s3Url },
        mimeType: "video/mp4",
        name: `Autopilot B-roll · ${b.prompt.slice(0, 40).replace(/[^\w\s-]/g, "").trim() || "cutaway"}.mp4`,
        durationMs: Math.round((durationSec + 0.3) * 1000),
        meta: { from: "auto-edit", projectId: args.projectId },
      });
      if (saved.assetId) {
        scored.push({ outIndex: out.length, s3Url, sentence: b.sentence });
        out.push({ startSec: b.startSec, endSec: b.endSec, assetId: saved.assetId, prompt: b.prompt });
      }
    }
    done[i] = true;
    await args.onProgress([...done]);
  }

  // Each generated still is checked against its sentence; a poor match is dropped (the speaker plays instead).
  if (scored.length) {
    const inputs = await Promise.all(scored.map(async (s) => {
      const key = parseS3Url(s.s3Url)?.key;
      return { input: key ? await getAssetReadUrl(key, 600) : s.s3Url, sentence: s.sentence };
    }));
    const scores = await scoreBroll(inputs, args.tmp);
    const keep = new Set(keptIndexes(scored.length, scores).map((k) => scored[k]!.outIndex));
    const dropped = scored.filter((s) => !keep.has(s.outIndex)).length;
    if (dropped) logger.info("auto-edit", `B-roll scoring dropped ${dropped} of ${scored.length} for ${args.projectId}`);
    const generated = new Set(scored.map((s) => s.outIndex));
    const kept = out.filter((_, i) => !generated.has(i) || keep.has(i));
    out.length = 0;
    out.push(...kept);
  }

  // Swap in each AI video shot that finished.
  let videoShotsMade = 0;
  for (let i = 0; i < pending.length; i++) {
    const req = pending[i];
    const b = generate[i]!;
    if (!req) continue;
    const raw = path.join(args.tmp, `shot-${i}.raw.mp4`);
    if (!(await collectVideoBroll(req, raw))) continue;
    try {
      const fitted = path.join(args.tmp, `shot-${i}.mp4`);
      const [w, h] = args.format === "long" ? [1920, 1080] : [1080, 1920];
      // Fill the frame (models answer in their own aspect) and keep it a touch longer than the window.
      await runFFmpegArgs([
        "-y", "-i", raw, "-t", Math.max(1.5, b.endSec - b.startSec + 0.3).toFixed(2),
        "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`,
        "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", fitted,
      ], 120_000);
      const s3Url = await uploadFileToS3(fitted, `auto-edit-broll/${args.userId}/${args.projectId}-shot-${i}-${Date.now()}.mp4`, "video/mp4");
      const saved = await saveToolResult({
        userId: args.userId,
        toolSlug: "auto-edit",
        source: { s3Url },
        mimeType: "video/mp4",
        name: `Autopilot AI shot · ${b.prompt.slice(0, 40).replace(/[^\w\s-]/g, "").trim() || "shot"}.mp4`,
        durationMs: Math.round((b.endSec - b.startSec + 0.3) * 1000),
        meta: { from: "auto-edit", projectId: args.projectId, aiVideo: true },
      });
      if (!saved.assetId) continue;
      const at = out.findIndex((x) => x.startSec === b.startSec);
      const shot = { startSec: b.startSec, endSec: b.endSec, assetId: saved.assetId, prompt: b.prompt };
      if (at >= 0) out[at] = shot;
      else out.push(shot);
      videoShotsMade++;
    } catch (e) {
      logger.warn("auto-edit", `AI video shot ${i} skipped for ${args.projectId}`, e);
    }
  }
  out.sort((x, y) => x.startSec - y.startSec);
  return { broll: out, videoShotsMade };
}

/** One of the user's own clips as a cutaway: a video cropped to fill the frame, an image given a slow camera move. */
async function placeOwnClip(a: OwnAsset, b: AutoEditPlan["broll"][number], format: AutoEditFormat, userId: string, projectId: string, tmp: string): Promise<AutoEditRunCache["broll"][number] | null> {
  const frameAspect = format === "long" ? 16 / 9 : 9 / 16;
  if (a.kind === "video") {
    const crop = a.width && a.height ? fillCrop(a.width / a.height, frameAspect) : null;
    return { startSec: b.startSec, endSec: b.endSec, assetId: a.id, prompt: b.prompt, ...(crop ? { crop } : {}) };
  }
  try {
    const img = path.join(tmp, `own-${a.id}.img`);
    const out = path.join(tmp, `own-${a.id}.mp4`);
    await downloadFile(await getAssetReadUrl(a.s3Key, 600), img);
    await runFFmpegArgs(stillMotionArgs(img, out, format === "long" ? "16:9" : "9:16", b.endSec - b.startSec + 0.3), 120_000);
    const s3Url = await uploadFileToS3(out, `auto-edit-broll/${userId}/${projectId}-own-${a.id}-${Date.now()}.mp4`, "video/mp4");
    const saved = await saveToolResult({
      userId, toolSlug: "auto-edit", source: { s3Url }, mimeType: "video/mp4",
      name: `Autopilot B-roll · ${a.name.slice(0, 40)}.mp4`, durationMs: Math.round((b.endSec - b.startSec + 0.3) * 1000),
      meta: { from: "auto-edit", projectId, ownAssetId: a.id },
    });
    return saved.assetId ? { startSec: b.startSec, endSec: b.endSec, assetId: saved.assetId, prompt: b.prompt } : null;
  } catch (e) {
    logger.warn("auto-edit", `own B-roll ${a.id} skipped`, e);
    return null;
  }
}

/** Paid AI video shots that weren't made are refunded, one refId each. */
async function refundUnmadeShots(userId: string, refIds: string[] | undefined, made: number, included: number) {
  const paidMade = Math.max(0, made - included);
  for (const refId of (refIds ?? []).slice(paidMade)) {
    await restoreSpend({ userId, refId, reason: "refund:auto-edit-video-shot" }).catch((e) =>
      logger.error("auto-edit", `video shot refund failed for ${refId}`, e),
    );
  }
}

/** Copy the template's licensed music bed into the user's library. */
function addMusic(template: AutoEditTemplate, userId: string, seed: string, tmp: string): Promise<{ assetId: string; durationSec: number; beats?: number[] } | null> {
  return addMusicBed(template.music.mood, Boolean(template.beatSync), userId, seed, tmp);
}

/** Copy a licensed music bed of this mood into the user's library (with its beats, when asked). */
async function addMusicBed(mood: AutoEditTemplate["music"]["mood"], wantBeats: boolean, userId: string, seed: string, tmp: string): Promise<{ assetId: string; durationSec: number; beats?: number[] } | null> {
  const track = pickMusicTrack(mood, seed);
  if (!track) return null;
  try {
    const local = path.join(/*turbopackIgnore: true*/ tmp, `${track.id}.mp3`);
    await downloadFile(await getAssetReadUrl(track.s3Key, 600), local);
    const saved = await saveToolResult({
      userId,
      toolSlug: "auto-edit",
      source: { filePath: local },
      mimeType: "audio/mpeg",
      name: `${track.title}.mp3`,
      durationMs: Math.round(track.durationSec * 1000),
      meta: { from: "auto-edit", trackId: track.id, licence: track.licence },
    });
    if (!saved.assetId) return null;
    // Beat-synced styles need the bed's beats (decoded from the local copy).
    const beats = wantBeats ? await detectMusicBeats(local) : undefined;
    return { assetId: saved.assetId, durationSec: track.durationSec, ...(beats?.length ? { beats } : {}) };
  } catch (e) {
    logger.warn("auto-edit", `music bed skipped (${seed})`, e);
    return null;
  }
}

/**
 * A graphic image drawn here with ffmpeg rather than stored, saved to the
 * user's library so the doc can point at it. A failure just leaves it out.
 */
async function addDrawnGraphic(name: string, ffmpegInput: string[], userId: string, tmp: string): Promise<string | null> {
  try {
    const out = path.join(/*turbopackIgnore: true*/ tmp, `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
    await runFFmpegArgs(["-y", ...ffmpegInput, "-frames:v", "1", out], 30_000);
    const saved = await saveToolResult({
      userId,
      toolSlug: "auto-edit",
      source: { filePath: out },
      mimeType: "image/png",
      name: `${name}.png`,
      meta: { from: "auto-edit", graphic: name },
    });
    return saved.assetId ?? null;
  } catch (e) {
    logger.warn("auto-edit", `${name} skipped`, e);
    return null;
  }
}

/** 2160×12: the template's accent on the left half, transparent on the right (the assembler slides it across). */
function addProgressBar(template: AutoEditTemplate, userId: string, tmp: string): Promise<string | null> {
  const hex = template.graphics.accent.replace("#", "");
  if (!template.graphics.progressBar || !/^[0-9a-fA-F]{6}$/.test(hex)) return Promise.resolve(null);
  return addDrawnGraphic("Progress bar", [
    "-f", "lavfi", "-i", `color=c=0x${hex}:s=1080x12,format=rgba`,
    "-f", "lavfi", "-i", "color=c=black@0.0:s=1080x12,format=rgba",
    "-filter_complex", "[0:v][1:v]hstack=inputs=2,format=rgba",
  ], userId, tmp);
}

/** The frame, transparent, with black cinema bars top and bottom (9:16: 220 px each; 16:9: 132 px, a 2.39:1 picture). */
function addLetterbox(template: AutoEditTemplate, format: AutoEditFormat, userId: string, tmp: string): Promise<string | null> {
  if (!template.look.letterbox) return Promise.resolve(null);
  const [w, h, bar] = format === "long" ? [1920, 1080, 132] : [1080, 1920, 220];
  return addDrawnGraphic("Letterbox", [
    "-f", "lavfi", "-i", `color=c=black@0.0:s=${w}x${h},format=rgba,drawbox=x=0:y=0:w=${w}:h=${bar}:color=black@1:t=fill,drawbox=x=0:y=${h - bar}:w=${w}:h=${bar}:color=black@1:t=fill`,
  ], userId, tmp);
}

/**
 * Copy the template's sound effects into the user's library. A user who
 * already has one from an earlier edit (same Auto Edit file name) reuses it,
 * so the library doesn't fill up with copies of the same whoosh. A failure
 * just leaves that effect out.
 */
function addSoundEffects(template: AutoEditTemplate, userId: string, tmp: string) {
  return addSfxByKind(template.sfx, userId, tmp);
}

/** The effects named per moment kind, copied into the user's library (reused when already there). */
async function addSfxByKind(ids: Partial<Record<SfxKind, string | null>>, userId: string, tmp: string) {
  const out: Partial<Record<SfxKind, { assetId: string; durationSec: number }>> = {};
  for (const kind of ["whoosh", "pop", "hit", "riser"] as const) {
    const track = findSfx(ids[kind]);
    if (!track) continue;
    try {
      const existing = await prisma.asset.findFirst({
        where: { userId, archivedAt: null, sourceFeature: "auto-edit", kind: "audio", name: `${track.title}.mp3` },
        select: { id: true },
      });
      if (existing?.id) {
        out[kind] = { assetId: existing.id, durationSec: track.durationSec };
        continue;
      }
      const local = path.join(/*turbopackIgnore: true*/ tmp, `${track.id}.mp3`);
      await downloadFile(await getAssetReadUrl(track.s3Key, 600), local);
      const saved = await saveToolResult({
        userId,
        toolSlug: "auto-edit",
        source: { filePath: local },
        mimeType: "audio/mpeg",
        name: `${track.title}.mp3`,
        durationMs: Math.round(track.durationSec * 1000),
        meta: { from: "auto-edit", sfxId: track.id, licence: track.licence },
      });
      if (saved.assetId) out[kind] = { assetId: saved.assetId, durationSec: track.durationSec };
    } catch (e) {
      logger.warn("auto-edit", `sound effect ${track.id} skipped`, e);
    }
  }
  return out;
}

/** The source's width / height (null = unknown). */
async function sourceAspect(assetId: string): Promise<number | null> {
  const a = await prisma.asset.findUnique({ where: { id: assetId }, select: { width: true, height: true } }).catch(() => null);
  return a?.width && a?.height ? a.width / a.height : null;
}

/**
 * A PNG made once per user and name, then reused from their library (graphics
 * the assembler places: emoji, callout ring/arrow, lower-third bar).
 */
async function libraryImage(userId: string, name: string, make: (out: string) => Promise<void>, tmp: string): Promise<string | null> {
  try {
    const existing = await prisma.asset.findFirst({
      where: { userId, archivedAt: null, sourceFeature: "auto-edit", kind: "image", name: `${name}.png` },
      select: { id: true },
    });
    if (existing?.id) return existing.id;
    const out = path.join(/*turbopackIgnore: true*/ tmp, `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
    await make(out);
    const saved = await saveToolResult({
      userId, toolSlug: "auto-edit", source: { filePath: out }, mimeType: "image/png", name: `${name}.png`,
      meta: { from: "auto-edit", graphic: name },
    });
    return saved.assetId ?? null;
  } catch (e) {
    logger.warn("auto-edit", `${name} skipped`, e);
    return null;
  }
}

/** Emoji PNGs (public/emoji) for the plan's pops. */
async function addEmojiAssets(emoji: string[], userId: string, tmp: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of [...new Set(emoji)]) {
    const file = path.join(process.cwd(), "public/emoji", emojiAssetName(e));
    if (!fs.existsSync(file)) continue;
    const id = await libraryImage(userId, `Emoji ${emojiAssetName(e).replace(/\.png$/, "")}`, async (o) => { fs.copyFileSync(file, o); }, tmp);
    if (id) out[e] = id;
  }
  return out;
}

/** Aesthetic's warm light leak, frame-sized for the format. */
function addLightLeak(template: AutoEditTemplate, format: AutoEditFormat, userId: string, tmp: string): Promise<string | null> {
  if (!template.lightLeaks) return Promise.resolve(null);
  return libraryImage(userId, `Light leak ${format}`, (o) => renderSvgPng(lightLeakSvg(format === "long" ? "16:9" : "9:16"), o), tmp);
}

/** Toggle Reveal's switch art, off and on, in the template's accent (made once per user and colour). */
async function addToggleAssets(template: AutoEditTemplate, userId: string, tmp: string): Promise<{ off: string | null; on: string | null } | undefined> {
  if (template.hookStyle !== "toggle") return undefined;
  const accent = template.graphics.accent.toUpperCase();
  const tag = accent.replace("#", "");
  return {
    off: await libraryImage(userId, `Toggle off`, (o) => renderSvgPng(toggleSvg(accent, false), o), tmp),
    on: await libraryImage(userId, `Toggle on ${tag}`, (o) => renderSvgPng(toggleSvg(accent, true), o), tmp),
  };
}

/** The matting model the editor's background removal uses (WebM with alpha). */
const CUTOUT_ENDPOINT = "veed/video-background-removal";

/**
 * Behind the Head: the opening seconds rendered EXACTLY as the main lane draws
 * them (same crop, zoom and look — the editor's own renderer on a one-clip
 * doc), then matted, so the speaker's cut-out lines up pixel for pixel over
 * the title. Any failure leaves the title in front, like a normal hook.
 */
async function makeBehindCutout(doc: TimelineDoc, userId: string, projectId: string, tmp: string): Promise<{ assetId: string; durationSec: number } | null> {
  const range = behindCutoutRange(doc);
  if (!range || !falConfigured()) return null;
  const clip = structuredClone(range.clip);
  delete clip.transitionOut;
  delete clip.transitionDurationSec;
  clip.duration = range.durationSec;
  clip.muted = true;
  clip.volume = 0;
  const mini: TimelineDoc = {
    ...structuredClone(doc),
    normalizeAudio: false,
    tracks: { video: [clip], overlay: [], image: [], text: [], caption: [], audio: [] },
  };
  delete (mini as { cleanVoice?: unknown }).cleanVoice;
  const plate = path.join(tmp, "behind-plate.mp4");
  const tempFiles: string[] = [];
  try {
    await renderTimeline({
      doc: mini, userId, assetUrls: await docAssetUrls(mini, userId), tag: `auto-edit-${projectId}-plate`, outPath: plate, tempFiles,
      onProgress: async () => {},
    });
    const staged = await stageForProvider(userId, plate, "video/mp4");
    let raw: unknown;
    try {
      const req = await falSubmit(CUTOUT_ENDPOINT, { video_url: staged.url, output_codec: "vp9", refine_foreground_edges: true, subject_is_person: true });
      try {
        raw = await falPollUntilDone(req, { deadlineMs: 4 * 60 * 1000, pollIntervalMs: 3000 });
      } catch (e) {
        void falCancel(req);
        throw e;
      }
    } finally {
      await staged.remove();
    }
    const out = path.join(tmp, "behind-cutout.webm");
    await downloadFalResult(extractResultUrl(raw, ["video.0.url", "video.url"]), out);
    const saved = await saveToolResult({
      userId, toolSlug: "auto-edit", source: { filePath: out }, mimeType: "video/webm",
      name: "Autopilot speaker cut-out.webm", durationMs: Math.round(range.durationSec * 1000),
      meta: { from: "auto-edit", projectId, cutout: true },
    });
    return saved.assetId ? { assetId: saved.assetId, durationSec: range.durationSec } : null;
  } catch (e) {
    logger.warn("auto-edit", `speaker cut-out skipped for ${projectId}`, e);
    return null;
  } finally {
    for (const f of tempFiles) fs.rmSync(f, { force: true });
    fs.rmSync(plate, { force: true });
  }
}

/** Re-voices the plan's fixes in the speaker's own (temporarily cloned) voice. */
async function reVoiceFixes(plan: AutoEditPlan, assetId: string, userId: string, projectId: string, tmp: string): Promise<LineFix[]> {
  let sample = path.join(tmp, "audio.mp3");
  if (!fs.existsSync(sample)) {
    const { src } = await downloadTake(assetId, userId, tmp);
    sample = path.join(tmp, "voice-sample.mp3");
    await extractAudio(src, sample).catch(() => {});
  }
  return makeLineFixes({
    fixes: plan.fixes ?? [], voiceSample: sample, tmp, projectId,
    save: async (file, name, durationSec) => (await saveToolResult({
      userId, toolSlug: "auto-edit", source: { filePath: file }, mimeType: "audio/mpeg", name: `${name}.mp3`,
      durationMs: Math.round(durationSec * 1000), meta: { from: "auto-edit", projectId, lineFix: true },
    })).assetId ?? null,
  });
}

/** The template's drawn shapes, in its accent colour. */
async function addShapeAssets(template: AutoEditTemplate, userId: string, tmp: string) {
  const g = template.graphics;
  const accent = g.accent.toUpperCase();
  const tag = accent.replace("#", "");
  return {
    ring: g.callouts ? await libraryImage(userId, `Callout ring ${tag}`, (o) => renderSvgPng(ringSvg(accent), o), tmp) : null,
    arrow: g.callouts ? await libraryImage(userId, `Callout arrow ${tag}`, (o) => renderSvgPng(arrowSvg(accent), o), tmp) : null,
    lowerBar: g.lowerThird ? await libraryImage(userId, `Lower third ${tag}`, (o) => renderSvgPng(lowerBarSvg(accent), o), tmp) : null,
  };
}

/** The earlier runs' animated clips the user hasn't deleted since. */
async function stillInLibrary(made: Record<string, string> | undefined, userId: string): Promise<Record<string, string>> {
  const entries = Object.entries(made ?? {});
  if (!entries.length) return {};
  const found = await prisma.asset.findMany({ where: { id: { in: entries.map(([, id]) => id) }, userId, archivedAt: null }, select: { id: true } });
  const ids = new Set(found.map((a) => a.id));
  return Object.fromEntries(entries.filter(([, id]) => ids.has(id)));
}

/** Every asset the doc points at, presigned for the render. */
async function docAssetUrls(doc: TimelineDoc, userId: string): Promise<Record<string, string>> {
  const ids = [...new Set([...doc.tracks.video, ...doc.tracks.overlay, ...doc.tracks.audio, ...doc.tracks.image].map((c) => c.assetId))];
  const assets = await prisma.asset.findMany({ where: { id: { in: ids }, userId }, select: { id: true, s3Key: true } });
  if (assets.length !== ids.length) throw new AutoEditFailure("Some of this edit's media is missing from your library.");
  const urls: Record<string, string> = {};
  await Promise.all(assets.map(async (a) => { urls[a.id] = await getAssetReadUrl(a.s3Key); }));
  return urls;
}

/**
 * The take's transcript: from the cache the pick screen's suggestion filled
 * (suggest.ts) when there is one, else download + transcribe (and fill it).
 * Skipped entirely by a tweak, which keeps its own copy in the project meta.
 */
export async function transcribeTake(assetId: string, userId: string, tmp: string): Promise<CachedTake> {
  const cached = await getCachedTake(assetId);
  if (cached && cached.words.length > 0) {
    if (cached.analysis) return cached;
    // Transcribed by the pre-pay suggestion, never measured: measure + watch now.
    const { src } = await downloadTake(assetId, userId, tmp);
    const vision = startVision(src, cached.durationSec, tmp);
    const [measured, seen] = await Promise.all([analyzeSource(src, cached.durationSec), vision.ask(cached.words)]);
    const take = { ...cached, analysis: { ...measured, vision: seen, speakers: speakerCount(cached.words) } };
    await setCachedTake(assetId, take);
    return take;
  }
  const take = await understand(assetId, userId, tmp);
  await setCachedTake(assetId, take);
  return take;
}

async function downloadTake(assetId: string, userId: string, tmp: string): Promise<{ src: string; assetDuration: number | null }> {
  const asset = await prisma.asset.findFirst({ where: { id: assetId, userId }, select: { s3Key: true, url: true, duration: true } });
  if (!asset) throw new AutoEditFailure("The uploaded video is no longer in your library.");
  const ext = path.extname(new URL(asset.url).pathname) || ".mp4";
  const src = path.join(/*turbopackIgnore: true*/ tmp, `src${ext}`);
  if (!fs.existsSync(src)) await downloadFile(await getAssetReadUrl(asset.s3Key, 3600), src);
  return { src, assetDuration: asset.duration };
}

/** Download, measure and transcribe the take. */
async function understand(assetId: string, userId: string, tmp: string): Promise<CachedTake> {
  const t0 = Date.now();
  const mark = (what: string) => logger.info("auto-edit", `understand ${assetId}: ${what} (+${Date.now() - t0}ms)`);
  const { src, assetDuration } = await downloadTake(assetId, userId, tmp);
  mark("downloaded");
  const durationSec = (await probeMediaDuration(src)).durationSec ?? assetDuration ?? 0;
  if (!(durationSec > 0)) throw new AutoEditFailure("We couldn't read this video. Try re-uploading it.");
  // Audio + colour measurement and the vision upload run alongside transcription (never fail the edit).
  const analysisP = analyzeSource(src, durationSec);
  const vision = startVision(src, durationSec, tmp);
  const audio = path.join(tmp, "audio.mp3");
  await extractAudio(src, audio);
  mark("audio extracted");
  let words: WordTiming[];
  try {
    words = await withDeadline(transcribe(fs.readFileSync(audio), "audio/mpeg"), TRANSCRIBE_DEADLINE_MS, "Transcription");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new TranscribeError(
      /429|quota|insufficient|credit|401|403|api.?key|unavailable|ENOTFOUND|ECONN|timeout/i.test(msg)
        ? "Speech-to-text is temporarily unavailable, so we couldn't listen to your video. Please try again shortly."
        : "We couldn't transcribe this video. Make sure someone is speaking clearly, then try again.",
      e,
    );
  }
  mark(`transcribed, ${words.length} words`);
  if (words.length === 0) throw new AutoEditFailure("We couldn't hear any speech in this video. Autopilot needs someone talking.");
  const [measured, seen] = await Promise.all([analysisP, vision.ask(words)]);
  mark(`measured + watched (${seen ? `${seen.shots.length} shots` : "no vision"})`);
  return { words, durationSec, analysis: { ...measured, vision: seen, speakers: speakerCount(words) } };
}

/** Measures each B-roll shot's colour once (kept in the run cache) for the shot-match. */
async function withBrollColour(broll: AutoEditRunCache["broll"], userId: string): Promise<AutoEditRunCache["broll"]> {
  const missing = broll.filter((b) => b.colour === undefined).map((b) => b.assetId);
  if (missing.length === 0) return broll;
  const assets = await prisma.asset.findMany({ where: { id: { in: missing }, userId }, select: { id: true, s3Key: true } });
  const keys = new Map(assets.map((a) => [a.id, a.s3Key]));
  return Promise.all(broll.map(async (b) => {
    if (b.colour !== undefined) return b;
    const key = keys.get(b.assetId);
    const colour = key ? await measureClipColour(await getAssetReadUrl(key, 600)).catch(() => null) : null;
    return { ...b, colour };
  }));
}

export async function autoEditJob(payload: AutoEditPayload, ctx?: JobContext): Promise<void> {
  const { projectId, userId, assetId } = payload;
  const tweak = payload.tweak ?? null;
  const refId = payload.refId ?? autoEditRefId(projectId);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `auto-edit-${projectId}-`));
  const live: AutoEditLive = {};
  const pushLive = async (patch: Partial<AutoEditLive>) => {
    Object.assign(live, patch);
    await patchAutoEditMeta(projectId, { live: { ...live } }).catch(() => {});
  };

  try {
    await withDeadline(payload.montage ? runMontage(payload.montage) : runEdit(), JOB_DEADLINE_MS, "This edit");
  } catch (err) {
    const timedOut = err instanceof DeadlineError;
    const final = err instanceof NonRetryableError || timedOut || !ctx || ctx.isFinal;
    const userMessage = err instanceof AutoEditFailure ? err.message
      : err instanceof TranscribeError ? err.userMessage
      : timedOut ? "This edit took far longer than it should, so we stopped it."
      : classifyRenderFailure(err).userMessage;
    logger.error("auto-edit", `failed for ${projectId}${tweak ? ` (tweak ${tweak.n})` : ""}${final ? "" : " (will retry)"}`, err);
    if (!final) throw err;
    if (tweak) {
      // The previous edit is still there and still good.
      await prisma.project.update({ where: { id: projectId }, data: { status: "completed", progress: 100 } }).catch(() => {});
      await patchAutoEditMeta(projectId, { tweakError: `${userMessage} You weren't charged for this tweak.` }).catch(() => {});
    } else {
      await prisma.project.update({ where: { id: projectId }, data: { status: "failed", failureReason: userMessage } }).catch(() => {});
      await notify({
        userId, type: "editor_export_failed", title: "Your edit didn't finish",
        body: `${userMessage} You weren't charged.`, href: `/dashboard/auto-edit?project=${projectId}`,
      }).catch(() => {});
    }
    await refundAutoEdit(userId, refId, tweak ? "tweak-failed" : "failed");
    // Paid AI video shots of a failed edit go back too.
    for (const shotRef of tweak ? [] : payload.videoShotRefIds ?? []) await refundAutoEdit(userId, shotRef, "video-shot");
    throw timedOut ? new NonRetryableError(err.message) : err;
  } finally {
    fs.rmSync(/*turbopackIgnore: true*/ tmp, { recursive: true, force: true });
  }

  /**
   * Trend montage: the clips in order, photos made into short still clips,
   * a bed of the format's mood with its beats, then the format's cut. No
   * transcript and no planner. Rendered like an edit (draft first).
   */
  async function runMontage(m: NonNullable<AutoEditPayload["montage"]>): Promise<void> {
    const format = findMontageFormat(m.format);
    if (!format) throw new AutoEditFailure("This montage format isn't available any more.");
    await setProgress(projectId, AUTO_EDIT_PROGRESS.planning);
    await pushLive({ templateId: montageTemplateId(format.id) });
    const assets = await prisma.asset.findMany({
      where: { id: { in: m.assetIds }, userId, archivedAt: null, kind: { in: ["video", "image"] } },
      select: { id: true, kind: true, duration: true, s3Key: true, name: true },
    });
    const byId = new Map(assets.map((a) => [a.id, a]));
    const items: MontageItem[] = [];
    for (const [i, id] of m.assetIds.entries()) {
      const a = byId.get(id);
      if (!a) continue;
      const label = m.labels[i] ?? null;
      if (a.kind === "video") {
        if ((a.duration ?? 0) > 0.3) items.push({ assetId: a.id, durationSec: a.duration!, label });
        continue;
      }
      // A photo: a short still clip with a slow camera move, like own B-roll.
      const still = await placeOwnClip(
        { id: a.id, kind: "image", s3Key: a.s3Key, name: a.name, width: null, height: null } as OwnAsset,
        { startSec: 0, endSec: MONTAGE_STILL_SEC - 0.3, prompt: a.name, sentence: "" },
        "short", userId, projectId, tmp,
      );
      if (still) items.push({ assetId: still.assetId, durationSec: MONTAGE_STILL_SEC, label });
    }
    if (items.length < format.minItems) throw new AutoEditFailure(`${format.label} needs at least ${format.minItems} clips or photos that are still in your library.`);

    await setProgress(projectId, AUTO_EDIT_PROGRESS.broll);
    const music = await addMusicBed(format.music, true, userId, `${projectId}:montage`, tmp);
    const sfx = await addSfxByKind({ whoosh: format.sfxIds.whoosh, hit: format.sfxIds.hit }, userId, tmp);
    await pushLive({ finishing: { music: Boolean(music), grade: true } });

    await setProgress(projectId, AUTO_EDIT_PROGRESS.assembling);
    const { doc, durationSec: outSec, moments } = assembleMontageDoc({
      format, items, title: m.title, music, ...(music?.beats ? { musicBeats: music.beats } : {}), sfx, newId: newClipId,
    });
    const docError = validateDoc(doc);
    if (docError) throw new Error(`Montage doc failed validation: ${docError}`);
    if (doc.tracks.video.length === 0) throw new AutoEditFailure("None of these clips could be used.");
    await prisma.project.update({
      where: { id: projectId },
      data: { editorDoc: doc as unknown as object, title: (m.title ?? format.label).slice(0, 120) },
    });
    await patchAutoEditMeta(projectId, { outSec, inSec: Math.round(items.reduce((n, x) => n + x.durationSec, 0) * 10) / 10, moments, tweakError: null });

    await setProgress(projectId, AUTO_EDIT_PROGRESS.rendering);
    const assetUrls = await docAssetUrls(doc, userId);
    const render = async (draft: boolean, out: string, from: number, to: number) => {
      const tempFiles: string[] = [];
      try {
        await renderTimeline({
          doc, userId, assetUrls, tag: `auto-edit-${projectId}${draft ? "-draft" : ""}`, outPath: out, tempFiles, draft,
          onProgress: async (stage, pct) => {
            const p = from + Math.round((pct / 85) * (to - from));
            void setRenderProgress(projectId, stage, p).catch(() => {});
            void setProgress(projectId, p);
          },
        });
      } finally {
        for (const f of tempFiles) fs.rmSync(f, { force: true });
      }
    };
    const draftPath = path.join(tmp, "draft.mp4");
    try {
      await render(true, draftPath, AUTO_EDIT_PROGRESS.rendering, AUTO_EDIT_PROGRESS.drafted);
      await patchAutoEditMeta(projectId, { draftUrl: await uploadFileToS3(draftPath, `renders/${projectId}-draft.mp4`, "video/mp4") });
    } catch (e) {
      logger.warn("auto-edit", `montage draft skipped for ${projectId}`, e);
    } finally {
      fs.rmSync(draftPath, { force: true });
    }
    const outPath = path.join(tmp, "out.mp4");
    await render(false, outPath, AUTO_EDIT_PROGRESS.drafted, AUTO_EDIT_PROGRESS.uploading);
    await setProgress(projectId, AUTO_EDIT_PROGRESS.uploading);
    const videoUrl = await uploadFileToS3(outPath, `renders/${projectId}.mp4`, "video/mp4");
    await prisma.project.update({ where: { id: projectId }, data: { status: "completed", progress: 100, videoUrl, failureReason: null } });
    logger.info("auto-edit", `montage done ${projectId}`, { format: format.id, clips: items.length, outSec });
    await notify({
      userId, type: "editor_export_complete", title: "Your montage is ready 🎬",
      body: `Autopilot finished your ${format.label}.`, href: `/dashboard/auto-edit?project=${projectId}`,
    }).catch(() => {});
  }

  async function runEdit(): Promise<void> {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { subtitlesStyle: true } });
    const meta = readAutoEditMeta(project?.subtitlesStyle);
    const options = parseAutoEditOptions(payload.options ?? meta?.options);
    await pushLive({});
    // A tweak shows no draft: the first run's would be the old cut.
    if (tweak && meta?.draftUrl) await patchAutoEditMeta(projectId, { draftUrl: null }).catch(() => {});

    // ── 1. Understand ──
    await setProgress(projectId, AUTO_EDIT_PROGRESS.transcribing);
    void setRenderProgress(projectId, "downloading", AUTO_EDIT_PROGRESS.transcribing).catch(() => {});
    const cached = tweak && meta?.run?.words?.length ? meta.run : null;
    const { words, durationSec, analysis } = cached ?? (await transcribeTake(assetId, userId, tmp));

    // ── 2. Plan ──
    await setProgress(projectId, AUTO_EDIT_PROGRESS.planning);
    const templateId = payload.templateId === "auto"
      ? await chooseAutoEditTemplateId(words, AUTO_EDIT_TEMPLATES.map((t) => t.id), DEFAULT_AUTO_EDIT_TEMPLATE_ID, visionSummary(analysis?.vision))
      : resolveAutoEditTemplate(payload.templateId).id;
    // The user's brand kit, unless this run switched it off. A lookup failure just leaves it out.
    const brand = options.brandKit ? await loadBrandKit(userId).catch(() => null) : null;
    // An admin's tuning of this template (Admin → Models), then the run's options and brand kit.
    const overrides = await loadTemplateOverrides(AUTO_EDIT_TEMPLATES.map((t) => t.id));
    const tuned = applyTemplateOverride(resolveAutoEditTemplate(templateId), overrides[templateId]);
    const template = applyBrandKit(applyAutoEditOptions(tuned, options), brand);
    const ownAssets = template.broll.max > 0 ? await loadOwnAssets(userId, options.ownBroll) : [];
    const ownClips = await describeOwnClips(ownAssets, tmp);
    const { plan, usedModel } = await generateAutoEditPlan({
      words, durationSec, template, instructions: payload.instructions, scene: visionSummary(analysis?.vision),
      ownClips, fixLines: options.fixLines,
    });
    if (!usedModel) logger.warn("auto-edit", `planner unavailable for ${projectId}; pauses + fillers only`);
    await pushLive({
      templateId,
      hook: options.layers.hook ? { title: plan.hook.title, text: plan.hook.text, moved: Boolean(plan.hook.range) } : undefined,
      cuts: plan.stats,
      broll: plan.broll.map((b) => ({ prompt: b.prompt, ready: false })),
    });

    // ── 3. Generate ──
    await setProgress(projectId, AUTO_EDIT_PROGRESS.broll);
    let broll: AutoEditRunCache["broll"];
    if (tweak && !tweak.newBroll && cached && template.broll.max > 0) {
      // A tweak keeps the cutaways already made (they're in the library).
      broll = cached.broll.slice(0, template.broll.max);
      await pushLive({ broll: broll.map((b) => ({ prompt: b.prompt, ready: true })) });
    } else {
      // Tweaks never make new AI video shots: they were paid for once.
      const wantShots = tweak ? 0 : options.videoShots;
      const made = await generateBroll({
        plan, template, format: options.format, videoShots: wantShots, userId, projectId, tmp, ownAssets,
        onProgress: (done) => pushLive({ broll: plan.broll.map((b, i) => ({ prompt: b.prompt, ready: done[i] ?? false })) }),
      });
      broll = made.broll;
      if (!tweak) await refundUnmadeShots(userId, payload.videoShotRefIds, made.videoShotsMade, wantShots - (payload.videoShotRefIds?.length ?? 0));
    }
    if (options.layers.colour) broll = await withBrollColour(broll, userId);
    const music = await addMusic(template, userId, `${projectId}:${options.musicSeed}`, tmp);
    const progressBarAssetId = await addProgressBar(template, userId, tmp);
    const letterboxAssetId = await addLetterbox(template, options.format, userId, tmp);
    const sfx = await addSoundEffects(template, userId, tmp);
    const emojiAssets = await addEmojiAssets((plan.graphics.emoji ?? []).map((e) => e.emoji), userId, tmp);
    const shapeAssets = plan.graphics.name || analysis?.vision?.pointers.length ? await addShapeAssets(template, userId, tmp) : {};
    const aspect = await sourceAspect(assetId);
    const leakAssetId = await addLightLeak(template, options.format, userId, tmp);
    const toggleAssets = await addToggleAssets(template, userId, tmp);
    // Line fixes: made once (a tweak reuses them — the voice clone is gone by then).
    const lineFixes = cached?.lineFixes ?? (options.fixLines && plan.fixes?.length ? await reVoiceFixes(plan, assetId, userId, projectId, tmp) : []);
    const dimAssetId = options.format === "long" && plan.hook.title && options.layers.hook
      ? await libraryImage(userId, "Intro dim 16x9", (o) => renderSvgPng(dimSvg(), o), tmp)
      : null;
    await pushLive({ finishing: { music: Boolean(music), grade: options.layers.colour } });

    // ── 4. Assemble ──
    await setProgress(projectId, AUTO_EDIT_PROGRESS.assembling);
    const { doc, durationSec: outSec, hookSec, moments } = assembleAutoEditDoc({
      assetId, sourceDurationSec: durationSec, words, plan, template, broll, music,
      analysis, colour: options.layers.colour,
      format: options.format, sourcePortrait: aspect !== null && aspect < 1,
      ...(aspect ? { sourceAspect: aspect } : {}), emojiAssets, shapeAssets, leakAssetId,
      ...(music?.beats ? { musicBeats: music.beats } : {}),
      lineFixes, dimAssetId,
      logoAssetId: brand?.logoAssetId ?? null,
      captionScale: options.captionScale, progressBarAssetId, letterboxAssetId, sfx, newId: newClipId,
      ...(toggleAssets ? { toggleAssets } : {}),
    });
    // Behind the Head: the speaker's cut-out in front of the title (or the title back in front).
    if (doc.tracks.text.some((c) => c.behind)) {
      const cutout = options.format === "short" ? await makeBehindCutout(doc, userId, projectId, tmp) : null;
      if (cutout) addBehindCutout(doc, cutout, newClipId);
      else dropBehind(doc);
    }
    // Animated title and counters, where the graphics worker is set up.
    const graphics = options.animatedText && animatedGraphicsConfigured()
      ? await animateGraphics({
        doc, hookStyle: template.hookStyle ?? "plain", accent: template.graphics.accent, totalSec: outSec, newId: newClipId, tmp,
        made: await stillInLibrary(cached?.graphics, userId),
        save: async (file, name, sec) => (await saveToolResult({
          userId, toolSlug: "auto-edit", source: { filePath: file }, mimeType: "video/webm", name: `${name}.webm`,
          durationMs: Math.round(sec * 1000), meta: { from: "auto-edit", projectId, graphic: true },
        })).assetId ?? null,
      })
      : {};
    const docError = validateDoc(doc);
    if (docError) throw new Error(`Auto Edit doc failed validation: ${docError}`);
    if (doc.tracks.video.length === 0) throw new AutoEditFailure("There was nothing left to keep after removing the silences.");
    const run: AutoEditRunCache = { words, durationSec, broll, analysis: analysis ?? null, ...(lineFixes.length ? { lineFixes } : {}), graphics: { ...cached?.graphics, ...graphics } };
    const resultMeta = { options, hookSec, inSec: Math.round(durationSec * 10) / 10, outSec, run, tweakError: null, brandKit: brand?.name ?? null, postCopy: plan.post ?? null, moments };
    if (!tweak) {
      await prisma.project.update({
        where: { id: projectId },
        data: {
          editorDoc: doc as unknown as object,
          ...(plan.hook.title ? { title: plan.hook.title } : {}),
          warnings: usedModel ? undefined : ["auto_edit_planner_unavailable"],
        },
      });
      await patchAutoEditMeta(projectId, resultMeta);
    }

    // ── 5. Render ──
    await setProgress(projectId, AUTO_EDIT_PROGRESS.rendering);
    const outPath = path.join(tmp, "out.mp4");
    const assetUrls = await docAssetUrls(doc, userId);
    // renderTimeline reports 5-85; this pass's share of Auto Edit's 60-95 band.
    const pass = async (opts: { draft: boolean; out: string; from: number; to: number }) => {
      const tempFiles: string[] = [];
      try {
        await renderTimeline({
          doc, userId, assetUrls, tag: `auto-edit-${projectId}${opts.draft ? "-draft" : ""}`, outPath: opts.out, tempFiles,
          quality: options.quality, draft: opts.draft,
          onProgress: async (stage, pct) => {
            const p = opts.from + Math.round((pct / 85) * (opts.to - opts.from));
            // Best effort: ffmpeg reports many times a second, and waiting on a
            // slow progress store (Redis) must never hold the render up.
            void setRenderProgress(projectId, stage, p).catch(() => {});
            void setProgress(projectId, p);
          },
        });
      } finally {
        for (const f of tempFiles) fs.rmSync(f, { force: true });
      }
    };
    // A quick 540p draft first (PRD: something to watch inside the 3-minute target),
    // then the full-quality render. A failed draft just isn't shown.
    if (!tweak) {
      const draftPath = path.join(tmp, "draft.mp4");
      try {
        await pass({ draft: true, out: draftPath, from: AUTO_EDIT_PROGRESS.rendering, to: AUTO_EDIT_PROGRESS.drafted });
        const draftUrl = await uploadFileToS3(draftPath, `renders/${projectId}-draft.mp4`, "video/mp4");
        await patchAutoEditMeta(projectId, { draftUrl });
      } catch (e) {
        logger.warn("auto-edit", `draft render skipped for ${projectId}`, e);
      } finally {
        fs.rmSync(draftPath, { force: true });
      }
    }
    await pass({ draft: false, out: outPath, from: tweak ? AUTO_EDIT_PROGRESS.rendering : AUTO_EDIT_PROGRESS.drafted, to: AUTO_EDIT_PROGRESS.uploading });

    await setProgress(projectId, AUTO_EDIT_PROGRESS.uploading);
    // A tweak gets its own key, so a browser never plays a cached older cut.
    const key = tweak ? `renders/${projectId}-t${tweak.n}.mp4` : `renders/${projectId}.mp4`;
    const videoUrl = await uploadFileToS3(outPath, key, "video/mp4");
    await prisma.project.update({
      where: { id: projectId },
      data: { status: "completed", progress: 100, videoUrl, failureReason: null, ...(tweak ? { editorDoc: doc as unknown as object } : {}) },
    });
    if (tweak) await patchAutoEditMeta(projectId, resultMeta);
    logger.info("auto-edit", `done ${projectId}${tweak ? ` (tweak ${tweak.n})` : ""}`, { template: templateId, inSec: durationSec, outSec, broll: broll.length, music: Boolean(music) });
    if (!tweak) {
      await notify({
        userId, type: "editor_export_complete", title: "Your edit is ready 🎬",
        body: "Autopilot finished your video.", href: `/dashboard/auto-edit?project=${projectId}`,
      }).catch(() => {});
    }
  }
}
