// AutoClip pipeline (pick -> review -> render -> re-render). Job functions
// live here (not in the route files) so both the initial route and the
// confirm/rerender endpoints can share them, following the same pattern as
// lib/editor/render-job.ts + app/api/editor/render/route.ts. Each route file
// owns its own `createRenderQueue(...)` call.

import { MIN_SOURCE_SEC, fitRunToSource } from "@/lib/autoclip-source";
import type { ReframeAspect } from "@/lib/reframe";
import { Prisma, type Clip } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { analysisRefId } from "@/lib/autoclip-pricing";
import { restoreSpend, grantCredits } from "@/lib/credits";
import { addRunAiCost, chargeRunMinutes, refundRunMinutes, type RunQuote } from "@/lib/autoclip-minutes";
import { overflowCreditsFor } from "@/lib/plans/tiers";
import { resolveFontFile } from "@/lib/editor/filtergraph";
import { downloadFile } from "@/utils/download";
import {
  extractAudio,
  runFFmpegArgs,
  runFFmpegWithProgress,
  probeMediaDuration,
  getMediaDimensions,
  getMediaFps,
  analyzeAudio,
  encodeArgs,
  maybeUseFilterScript,
  ffmpegInputArgs,
  type RenderTarget,
} from "@/utils/ffmpeg-render";
import { uploadFileToS3 } from "@/utils/s3-upload";
import { type WordTiming } from "@/utils/elevenlabs";
import { transcribe } from "@/lib/transcription";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { GEMINI_TEXT_FALLBACK_MODEL, GEMINI_TEXT_MODEL, generateWithOverloadFallback } from "@/lib/gemini-overload";
import { NonRetryableError, type JobContext } from "@/lib/render-queue";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notify";
import { sendClipsReadyEmail } from "@/lib/email";
import { APP_URL } from "@/lib/email/tokens";
import { timeStage } from "@/lib/pipeline-metrics";
import { env } from "@/lib/env";
import { FILTER_PRESETS, type FilterPreset } from "@/lib/editor/types";
import {
  computeCropKeyframesForClip,
  computeMultiSpeakerKeyframes,
  buildDynamicCropFilter,
  buildLayoutFilterComplex,
  facecamFromFaces,
  gamingLayoutFromCam,
  isCornerFacecam,
  steadyFace,
  pipLayoutFromCam,
  fixedSplitLayout,
  holdCrop,
  mapStoredCropKeyframes,
  sanitizeReframeEnum,
  buildZoomEnvelope,
  cropSizeFrac,
  simplifyKeyframes,
  type FaceBox,
  type FaceTimelineResult,
  type StoredCrop,
  type ReframeOptions,
} from "@/lib/reframe";
import { layoutTemplateFor, sanitizeFacecamBox, SPEAKER_MODES, type FacecamBox, type SpeakerMode } from "@/lib/speaker-modes";
import {
  classifyScene, buildCutKeyframes, buildGroupKeyframes, buildDriftKeyframes,
} from "@/lib/scene-layout";
import { buildSignalTrack, computeAudioPeaks, EMPTY_SIGNAL_TRACK, type SignalTrack } from "@/lib/signal-track";
import {
  parseLiteEdits, planLitePass, speechRangesFromWords, type LiteEdits,
} from "@/lib/autoclip-lite";
import { computeDuckEnvelope, duckVolumeExpr } from "@/lib/audio-ducking";
import { buildClipCaptionTrack } from "@/lib/captions/clip-captions";
import { buildCaptionFilterChain } from "@/lib/captions/engine";
// position is a pure, dependency-free helper so it imports statically.
// deferral is NOT: it reaches Redis and the Config table through the renderer
// factory, and importing it here would pull a live ioredis client into the
// module graph of every consumer of this file — including its unit tests, which
// mock prisma but have no reason to stand up a Redis connection. It is
// dynamically imported at its one call site instead.
import { recommendCaptionPositionYForLayout } from "@/lib/captions/position";
import { buildCameraZoom, applyZoomToKeyframes, densifyKeyframes, ZOOM_STRENGTH_MAX } from "@/lib/camera-motion";
import { applyStepZoom, buildJumpZoomSteps, stepsFromPlan, JUMP_LIMITS } from "@/lib/jump-zoom";
import { storedZoomStyle, type ZoomStyle } from "@/lib/zoom-style";
import { clipMajorityScene, composeAiCrop, type AiReframeInput, type BaseLayout } from "@/lib/autoclip-ai/reframe-ai";
import { parseAiMeta } from "@/lib/autoclip-ai/types";
import { collectVideoBroll } from "@/lib/autoclip-ai/broll-generate";
import type { BrollWindowRow } from "@/lib/autoclip-ai/broll-select";
import type { AiRunResult } from "@/lib/autoclip-ai/run";
import { getFaceTimeline } from "@/lib/asd";
import { detectFacesLocal, localDetectorAvailable } from "@/lib/face-detect-local";
import { assignSpeaking } from "@/lib/active-speaker";
import { subjectBoxForWindow } from "@/lib/subject-saliency";
// P0-3: Project.uploadedVideoUrl is a PRESIGNED url minted at upload time and
// only valid for 6 hours, so every job that reused it later died on its first
// step with 403 "Request has expired". Always re-mint before downloading.
import { classifySource, freshSourceUrl } from "@/lib/source-url";
import { loadFaceTimeline, saveFaceTimeline } from "@/lib/face-timeline-store";
import { calibrateScore, getViralityWeights, type SubScores } from "@/lib/virality-score";
import { parseS3Url } from "@/lib/s3-url";
import { adoptExistingS3Object } from "@/lib/asset-service";
import { type BrollCue } from "@/lib/broll";
import { isAllowedStockHost } from "@/lib/stock-hosts";

/** A music bed is a few minutes of MP3; anything past this isn't one. */
const MAX_MUSIC_BYTES = 50 * 1024 * 1024;
/** `-map` for the source's audio: its first audio stream only (see the render). */
export const SOURCE_AUDIO_MAP = "0:a:0";
import { TARGET_RES } from "@/lib/reframe";
import { centeredAspectCrop } from "@/lib/crop";
import { discardAudioSafeSource } from "@/lib/audio-safe-source";
import { renderWithSourceFallbacks } from "@/lib/clip-source";
import os from "os";
import path from "path";
import fs from "fs";
import { greetingName } from "@/lib/display-name";

export type Aspect = ReframeAspect;

// Clamped to the frame: a source wider than 16:9 or taller than 9:16 used to
// get a crop larger than itself and fail the render (CLIPIRO-WEB-14).
function aspectRatioFilter(ratio: Aspect): string {
  return centeredAspectCrop(ratio);
}

const MOODS = ["energetic", "calm", "dramatic", "funny", "neutral"] as const;
type MoodTag = typeof MOODS[number];
const MOOD_TO_FILTER: Record<MoodTag, FilterPreset> = {
  energetic: "vivid", calm: "softGlow", dramatic: "noir", funny: "warm", neutral: "none",
};

// ── Credits (P2.6) ───────────────────────────────────────────────────────
// Replaces the old flat 2-credit charge, which cost the same whether the user
// asked for 1 short clip or 20 long ones. Rates are admin-adjustable via the
// Config table (see getAutoClipPricing) instead of hardcoded — nobody here
// can responsibly invent final prices, but the numbers should at least be a
// business decision made through an admin control, not a code deploy.

// 2026-07 audit repricing. Charge model:
//   analyze:  analysisPerHalfHour × ceil(sourceMin/30), charged when the
//             pick job starts (deters "scan everything, render nothing"),
//             then CREDITED against the confirm charge — net zero for users
//             who confirm.
//   confirm:  perClip × keptClips + perTwoMinutes × ceil(keptMin/2)
//             − analysis already paid (floored at 0).
//   rerender: first re-render of each clip free, then `rerender` each.
// Pricing shape, defaults and the pure cost arithmetic moved to
// lib/autoclip-pricing.ts so the create page can quote a price with the SAME
// function the server charges with — see that file. Re-exported here so every
// existing import site keeps working.
export {
  AUTOCLIP_PRICING_DEFAULTS, computeCreditCost, analysisRefId,
  type AutoClipPricing,
} from "@/lib/autoclip-pricing";
import { projectHref } from "@/lib/project-links";

export { getAutoClipPricing } from "@/lib/autoclip-pricing-config";

// What to persist on Project.failureReason for the UI to render.
//
// NonRetryableError messages are written for a creator ("Video is too short…",
// "…upgrade for longer uploads") and are safe and useful to show verbatim.
// Anything else is an internal fault — a Gemini timeout, an S3 error, an
// ffmpeg stderr dump — which would be noise at best and leak infrastructure
// detail at worst, so it collapses to a generic line.
export function userFacingFailure(err: unknown): string {
  if (err instanceof NonRetryableError) return err.message;
  return "We couldn't generate clips from this video. Please try again — you haven't been charged.";
}

/**
 * Reconciles what the create route charged against what the run actually cost.
 *
 * The create route has to charge BEFORE analysis, when it knows only the
 * requested clip count and the clip-length band the user picked — not real
 * durations. So it deliberately over-charges a worst case, and this refunds the
 * difference the moment the true numbers exist.
 *
 * `- analysisPaid` is the part that must not be dropped. The analysis charge is
 * an ADVANCE against the run, not an additional fee: the removed confirm route
 * computed `max(gross - analysisPaid, 0)` for exactly this reason. Without the
 * subtraction here, every run would cost analysis PLUS the full clip price —
 * a silent double-charge on every single generation.
 */
export async function settleRunCost(
  projectId: string,
  userId: string,
  clipCount: number,
  totalDurationSec: number,
): Promise<void> {
  // Since the Clip Minutes switch (2026-09-26) a run is paid for in MINUTES,
  // taken exactly in pickJob. The only credits still held under this refId
  // are the premium-caption worst-case hold (each caption render charges its
  // own refId) — or, for a run started before the switch, the old render
  // charge. Neither is owed any more, so the target is zero. clipCount and
  // totalDurationSec stay in the signature for the callers and tests.
  void clipCount; void totalDurationSec;
  const actual = 0;

  // What the create route actually took, read from the ledger rather than
  // recomputed — the estimate formula could change between deploys, and a
  // refund based on a stale formula would be wrong in the user's disfavour.
  const charged = await creditsSpentOnRun(userId, projectId);
  const overcharge = charged - actual;
  if (overcharge > 0) await refundCredits(projectId, overcharge);
}

/** Net credits spent under this run's refId, from the ledger. */
async function creditsSpentOnRun(userId: string, projectId: string): Promise<number> {
  const rows = await prisma.creditTransaction.findMany({
    where: { userId, refId: `auto-clip:${projectId}` },
    select: { delta: true },
  });
  // Spends are negative, refunds positive — the net is what is still held.
  return Math.max(0, -rows.reduce((sum, r) => sum + r.delta, 0));
}

/** Used when a job function is called directly (tests, scripts) rather than by a queue. */
const SINGLE_ATTEMPT: JobContext = { attempt: 1, isFinal: true };

/**
 * Returns EVERYTHING still held for a run — the up-front charge the create
 * route took under `auto-clip:{projectId}`. restoreSpend with no amount is
 * capped at the net held, so calling this after a partial refund, or twice,
 * never pays out more than was taken.
 *
 * This did not exist. The create route charges a worst case before analysis
 * even starts, and the only thing that ever gave any of it back was
 * settleRunCost — on the SUCCESS path. A run that failed analysis (too short,
 * over the plan's length cap, a Gemini outage) or failed its render kept the
 * whole charge, while the UI told the user "you haven't been charged".
 */
export async function refundRunCharge(userId: string, projectId: string, reason: string): Promise<number> {
  // Minutes and overflow credits first: since the Clip Minutes switch they are
  // what a run is actually paid with.
  const minutesBack = await refundRunMinutes(userId, projectId, reason);
  const creditsBack = await restoreSpend({ userId, refId: `auto-clip:${projectId}`, reason }).catch((e) => {
    logger.error("auto-clip", `run-charge refund failed for ${projectId}`, e);
    return 0;
  });
  return creditsBack + minutesBack.credits;
}

/**
 * Brings what is held for a run down to what its DELIVERED clips cost.
 *
 * Idempotent by construction: it computes a target ("the ready clips, at
 * their post-trim durations, less the analysis advance") and refunds only
 * what is held above it. The refunds it replaces were deltas — a proportional
 * "failed clips" refund and a separate trimmed-duration refund — and a delta
 * applied twice pays twice. renderJob, its retries and the stale-clip sweep
 * can all reach the end of a run; now it doesn't matter which, or how often.
 *
 * With nothing delivered, the analysis advance goes back as well: it is an
 * advance against clips, and there are none.
 */
export async function settleDeliveredRun(projectId: string, userId: string): Promise<number> {
  const ready = await prisma.clip.findMany({
    where: { projectId, status: "ready" },
    select: { durationSec: true },
  });
  let refunded = 0;
  if (ready.length === 0) {
    // Nothing delivered: the run's minutes (and any overflow credits) go back,
    // along with a pre-switch run's analysis advance.
    const back = await refundRunMinutes(userId, projectId, "refund:auto-clip-nothing-delivered");
    refunded += back.credits;
    refunded += await restoreSpend({ userId, refId: analysisRefId(projectId), reason: "refund:auto-clip-nothing-delivered" })
      .catch(() => 0);
  }
  // A delivered run keeps its minutes — it is billed on the source analysed,
  // not per clip. Credits held under the run refId are only the premium-
  // caption hold (or a pre-switch render charge), which is never owed: see
  // settleRunCost.
  const target = 0;
  const held = await creditsSpentOnRun(userId, projectId);
  if (held > target) {
    refunded += await restoreSpend({
      userId, refId: `auto-clip:${projectId}`, amount: held - target, reason: "refund:auto-clip-settle",
    }).catch((e) => {
      logger.error("auto-clip", `settle refund failed for ${projectId}`, e);
      return 0;
    });
  }
  return refunded;
}

/**
 * The single way a run ends: settle the money, then move the project out of
 * "rendering" to completed (any clip ready) or failed (none) — exactly once.
 *
 * The status flip is a conditional update, so only the caller that actually
 * moved the project sends the notification and email. renderJob, a retry of
 * it, and the stale-clip sweep can all arrive here; previously each one that
 * did sent its own "your clips are ready" (or "failed").
 */
export async function finalizeRun(projectId: string, userId: string, failureReason?: string): Promise<void> {
  await settleDeliveredRun(projectId, userId);

  const ready = await prisma.clip.findMany({
    where: { projectId, status: "ready", videoUrl: { not: null } },
    select: { videoUrl: true, score: true },
  });
  if (ready.length > 0) {
    const best = ready.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a));
    const moved = await prisma.project.updateMany({
      where: { id: projectId, status: "rendering" },
      data: { status: "completed", videoUrl: best.videoUrl, failureReason: null },
    });
    if (moved.count > 0) await notifyRenderOutcome(projectId, userId, "completed", { readyCount: ready.length });
    return;
  }
  const moved = await prisma.project.updateMany({
    where: { id: projectId, status: "rendering" },
    data: { status: "failed", ...(failureReason ? { failureReason } : {}) },
  });
  if (moved.count > 0) {
    await notifyRenderOutcome(projectId, userId, "failed", failureReason ? { reason: failureReason } : undefined);
  }
}

export async function refundCredits(projectId: string, amount: number): Promise<void> {
  if (amount <= 0) return;
  try {
    const proj = await prisma.project.findUnique({ where: { id: projectId }, select: { userId: true } });
    if (!proj) return;
    // Partial refund against the confirm-route spend (`auto-clip:{projectId}`)
    // — restores exactly the buckets it drained, capped at what was spent.
    const restored = await restoreSpend({
      userId: proj.userId,
      refId: `auto-clip:${projectId}`,
      amount,
      reason: "refund:auto-clip-partial",
    });
    if (restored < amount) {
      // Legacy project charged before the bucket split (no ledger rows).
      //
      // This used to fire on ANY shortfall, which quietly turned "we tried to
      // refund more than was ever spent" into freshly granted credits: a run
      // can refund twice (partial-failure, then the trimmed-duration delta),
      // and the amounts are computed from gross pricing while the confirm
      // charge is net of the analysis credit — so the sum can exceed the
      // spend. Restricting it to refIds with no ledger history at all keeps
      // the legacy path working and makes over-refund impossible.
      const spendRows = await prisma.creditTransaction.count({
        where: { userId: proj.userId, refId: `auto-clip:${projectId}` },
      });
      if (spendRows === 0) {
        await grantCredits({
          userId: proj.userId,
          bucket: "purchased",
          amount: amount - restored,
          reason: "refund:auto-clip-legacy",
          refId: `auto-clip:${projectId}`,
        });
      }
    }
  } catch (e) {
    logger.error("auto-clip", `failed to refund ${amount} credits for project ${projectId}`, e);
  }
}

/**
 * In-app bell notification (+ email, on success) for a render's FINAL
 * outcome — "your clips are ready" or "render didn't finish" — linking back
 * to the results grid. Renders take minutes and the user previously had to
 * sit on the page polling with no signal. Reused by the stale-clip sweep's
 * crash reconciliation, so this is the one place a "clips are ready" moment
 * can be raised regardless of which path the render finished through. `notify`
 * swallows its own errors, so this never throws; the email send below has its
 * own try/catch for the same reason — a lookup or send failure must not
 * suppress the in-app bell. Deliberately NOT called from the retrying catch
 * path (a transient failure about to be retried must not send a false
 * "failed"), and deliberately scoped to the main render outcome only — not
 * fired for a single-clip re-render or dub, which aren't the "your whole
 * batch is ready" moment this exists for.
 */
export async function notifyRenderOutcome(
  projectId: string,
  userId: string,
  outcome: "completed" | "failed",
  opts?: { readyCount?: number; reason?: string },
): Promise<void> {
  const href = projectHref(projectId);
  if (outcome === "completed") {
    const n = opts?.readyCount ?? 0;
    await notify({
      userId,
      type: "autoclip_render_complete",
      title: "Your clips are ready 🎉",
      body: n > 0 ? `${n} clip${n === 1 ? "" : "s"} finished rendering.` : "Your Auto Clips finished rendering.",
      href,
    });
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
      if (user) {
        await sendClipsReadyEmail(user.email, greetingName(user.name), n, `${APP_URL}${href}`);
      }
    } catch (e) {
      logger.error("auto-clip", "clips-ready email error", e);
    }
  } else {
    await notify({
      userId,
      type: "autoclip_render_failed",
      title: "Auto Clip render didn't finish",
      body: opts?.reason ?? "Something went wrong while rendering your clips. Please try again — you've been refunded for anything that didn't render.",
      href,
    });
    // Several failures close together usually mean an outage, not a bad file.
    const { noteAutoClipFailure } = await import("@/lib/admin/staff-alerts");
    await noteAutoClipFailure();
  }
}

// ── Word-timing slicing (P0.3) ──────────────────────────────────────────────

export function sliceWordsForClip(words: WordTiming[], startSec: number, endSec: number): WordTiming[] {
  const startMs = startSec * 1000, endMs = endSec * 1000;
  return words
    .filter((w) => w.end > startMs && w.start < endMs)
    .map((w) => ({ word: w.word, start: Math.max(0, w.start - startMs), end: Math.max(0, w.end - startMs), speaker: w.speaker }));
}

// A clip's transcriptJson is stored relative to the clip's own start (not the
// full video), so it can't be re-sliced from an absolute timeline once that's
// discarded after the pick job. When a re-render (P1.3) changes start/end, we
// can still shift+re-filter the already-sliced words — this covers trims
// within the original window; words in a newly-*extended* portion beyond the
// original start/end were never captured and are simply absent (no captions
// there) rather than fabricated.
export function rebaseClipWords(words: WordTiming[], oldStartSec: number, newStartSec: number, newEndSec: number): WordTiming[] {
  const shiftMs = (newStartSec - oldStartSec) * 1000;
  const newDurationMs = (newEndSec - newStartSec) * 1000;
  return words
    .map((w) => ({ word: w.word, start: w.start - shiftMs, end: w.end - shiftMs, speaker: w.speaker }))
    .filter((w) => w.end > 0 && w.start < newDurationMs)
    .map((w) => ({ word: w.word, start: Math.max(0, w.start), end: Math.min(newDurationMs, w.end), speaker: w.speaker }));
}

// ── Gemini highlight selection (P2.4 — structured sub-scores + mood) ───────

interface GeminiSegment {
  start: number; end: number; title: string;
  hook: number; pacing: number; payoff: number; engagement: number;
  mood: MoodTag;
  brollQuery: string | null;
  brollOffsetSec: number | null;
  // Nullable on purpose: null means the model did not produce this field, and
  // that has to survive all the way to the UI. These used to be filled with
  // stand-in sentences and persisted, which made an unanalyzed clip look
  // exactly like an analyzed one.
  reasoning: string | null;
  hookExplanation: string | null;
  retentionPrediction: string | null;
  audience: string | null;
  platform: string | null;
  suggestedPostingTime: string | null;
  hashtags: string[] | null;
  suggestedCaption: string | null;
  /**
   * Words the speaker leans on, as indexes into the clip's own word list.
   * Loudness alone can't find these — a calmly delivered key term carries the
   * point without carrying volume — so the model tags them and they feed both
   * the camera's energy envelope and caption emphasis.
   */
  emphasisWordIndexes: number[];
  /** Raw words as returned by the model, before index resolution. */
  emphasisWords: string[];
  /** Keyword-anchored B-roll suggestions, resolved to windows in pickJob. */
  brollCues: BrollCue[];
}

/**
 * Map the model's emphasis WORDS onto positions in a clip's word list.
 * Matching by normalised text rather than trusting model-supplied indexes,
 * which are unreliable — and taking the first unused occurrence so a repeated
 * word doesn't collapse onto one position.
 */
export function resolveEmphasisIndexes(words: WordTiming[], emphasisWords: string[]): number[] {
  if (emphasisWords.length === 0 || words.length === 0) return [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9']/g, "");
  const used = new Set<number>();
  const out: number[] = [];
  for (const target of emphasisWords.map(norm).filter(Boolean)) {
    const idx = words.findIndex((w, i) => !used.has(i) && norm(w.word) === target);
    if (idx >= 0) { used.add(idx); out.push(idx); }
  }
  return out.sort((a, b) => a - b);
}

// ── Transcript formatting for the LLM ───────────────────────────────────────
// The prompt used to carry one `[12.34] word` timestamp PER WORD. On a 6-hour
// source — which the Studio tier sells — that's ~60k words and well over 200k
// tokens of mostly punctuation, in a single call with a 30s timeout. It
// truncates or fails.
//
// Grouping into short phrases with one timestamp each cuts that by an order of
// magnitude while keeping every timestamp the model actually needs: it picks
// clip boundaries in seconds, and a boundary is only ever placed at a phrase
// edge anyway.

const PHRASE_GAP_MS = 700;   // a pause this long ends a phrase
const PHRASE_MAX_WORDS = 12;

export function formatTranscriptForPrompt(words: WordTiming[]): string {
  if (words.length === 0) return "";
  const lines: string[] = [];
  let start = words[0].start;
  let buf: string[] = [];

  const flush = () => {
    if (buf.length === 0) return;
    lines.push(`[${(start / 1000).toFixed(1)}] ${buf.join(" ")}`);
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    if (buf.length === 0) start = words[i].start;
    buf.push(words[i].word);
    const gapToNext = i + 1 < words.length ? words[i + 1].start - words[i].end : Infinity;
    if (buf.length >= PHRASE_MAX_WORDS || gapToNext > PHRASE_GAP_MS) flush();
  }
  flush();
  return lines.join("\n");
}

// Above this source length, one prompt can't hold the transcript at usable
// fidelity, so it's scored in windows and the winners ranked globally.
const MAP_REDUCE_THRESHOLD_SEC = 45 * 60;
const MAP_WINDOW_SEC = 20 * 60;

/** Split words into overlapping-free windows for the map phase. */
export function splitIntoWindows(
  words: WordTiming[],
  durationSec: number,
  windowSec: number,
): { startSec: number; endSec: number; words: WordTiming[] }[] {
  const windows: { startSec: number; endSec: number; words: WordTiming[] }[] = [];
  for (let start = 0; start < durationSec; start += windowSec) {
    const end = Math.min(durationSec, start + windowSec);
    const inWindow = words.filter((w) => w.start >= start * 1000 && w.start < end * 1000);
    // A window with no speech has nothing to select from.
    if (inWindow.length > 0 || words.length === 0) windows.push({ startSec: start, endSec: end, words: inWindow });
  }
  return windows;
}

// Clip picking. The fallback only runs while the primary is overloaded; it is
// the same family on separate capacity, and cheaper, so an outage costs less.
const GEMINI_PICK_MODEL = GEMINI_TEXT_MODEL;
// Was gemini-2.5-flash-lite, which 404s for this account ("no longer available
// to new users"): every time 2.5 Flash was overloaded the fallback failed too
// and the run died (Sentry CLIPIRO-WEB-P -> -C). 3.5 Flash-Lite answered a
// test call on the production key, 2026-11-17.
const GEMINI_PICK_FALLBACK_MODEL = GEMINI_TEXT_FALLBACK_MODEL;

async function getClipsFromGemini(
  transcriptText: string,
  durationSec: number,
  clipCount: number,
  minDuration: number,
  maxDuration: number,
  instructions: string,
): Promise<GeminiSegment[]> {
  const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY!);
  const model = genAI.getGenerativeModel({ model: GEMINI_PICK_MODEL });
  const hasTranscript = transcriptText.trim().length > 0;

  const sharedRules = `Return ONLY a valid JSON array — no explanation, no markdown fences. Example:
[{"start":12.5,"end":35.0,"title":"The mistake everyone makes","hook":87,"pacing":75,"payoff":80,"engagement":82,"mood":"energetic","brollQuery":"city traffic at night","brollOffsetSec":8.0,"reasoning":"A very high energy hook that immediately challenges the viewer. Pacing remains fast throughout.","hookExplanation":"The hook poses a counter-intuitive question in the first 2 seconds, forcing curiosity.","retentionPrediction":"High: Pacing has no gaps, and the story resolves in under 25 seconds.","audience":"Content creators, marketing professionals","platform":"YouTube Shorts, Instagram Reels","suggestedPostingTime":"5:00 PM - 8:00 PM local time","hashtags":["#videomarketing","#contentcreation","#growth"],"suggestedCaption":"Avoid this one mistake at all costs!"}]

For each clip include:
- "title": a short, punchy, scroll-stopping hook (max 60 characters), no quotes inside
- "hook": 0-99, how strong/attention-grabbing the first 2 seconds are
- "pacing": 0-99, how tight and well-paced the clip is (no dead air, no rambling)
- "payoff": 0-99, whether the clip has a clear punchline, insight, or resolution
- "engagement": 0-99, overall predicted engagement if posted to Reels/Shorts
- "mood": one of "energetic", "calm", "dramatic", "funny", "neutral" — the dominant emotional tone
- "brollQuery": a short visual description (4-10 words) of an illustrative cutaway IMAGE for this clip — a concrete scene, object or place, with no people's faces and no text (or null if none needed)
- "brollOffsetSec": seconds from THIS clip's own start (not the source video) where the B-roll should play — pick a moment where the speaker is describing something visual rather than delivering the hook or punchline (or null if brollQuery is null)
- "reasoning": 1-2 sentences explaining why this clip has viral potential (curiosity, value, story)
- "hookExplanation": brief explanation of the initial hook's strength
- "retentionPrediction": short sentence predicting viewer retention potential
- "audience": target audience demographic
- "platform": best social platforms for this video (e.g. YouTube Shorts, Instagram Reels)
- "suggestedPostingTime": time window suggestion for maximum exposure
- "hashtags": array of 3-4 trending hashtags
- "suggestedCaption": engaging, ready-to-use social caption
- "emphasisWords": array of up to 6 short strings — the exact words IN THIS CLIP the speaker leans on or that carry the point. Copy them verbatim from the transcript, lowercase, no punctuation.
- "brollCues": array of up to 3 objects [{"word":"city","query":"city skyline at night, aerial view"}] — a concrete NOUN the speaker says that a cutaway image could illustrate, paired with a short visual description of that image (a concrete scene, no faces, no text). Copy "word" verbatim from the transcript. Return [] if the clip is better served by staying on the speaker.

Rules:
- Return exactly ${clipCount} clip(s)
- Each clip between ${minDuration}s and ${maxDuration}s long
- Clips must not overlap
- start/end within 0 and ${durationSec.toFixed(1)}
- Sort by start time ascending
- Favor clips that stand alone without needing earlier context, and that end on a complete thought`;

  const prompt = hasTranscript
    ? `You are a viral video editor. Analyze this transcript and select the ${clipCount} most engaging, self-contained clips.

Each clip must be between ${minDuration} and ${maxDuration} seconds long.
${instructions ? `User instructions: ${instructions}` : "Focus on the most engaging, entertaining, or high-energy moments — prioritize a clear beginning and end (a complete thought, joke, or story) over arbitrary time slices."}

Video duration: ${durationSec.toFixed(1)} seconds

Transcript (each line is "[start seconds] phrase"):
${transcriptText}

${sharedRules}`
    : `You are a viral video editor. Select ${clipCount} clips from a ${durationSec.toFixed(1)}-second video.

Each clip must be between ${minDuration} and ${maxDuration} seconds long.
${instructions ? `User instructions: ${instructions}` : "Space clips across the video to capture a variety of moments."}
Note: no transcript is available, so these picks are not grounded in actual audio/video content — space them out reasonably.

${sharedRules}`;

  // gemini-2.5-flash thinks before answering, and this prompt asks for ~18
  // fields per clip over a full transcript: a 30s cap aborted every attempt
  // on a long source (nine straight timeouts across three job retries,
  // Sentry CLIPIRO-WEB-B/-C). A timeout that repeats at two minutes won't
  // clear on a third try, so two attempts.
  // A 503 "high demand" is a capacity spike, not a bad request: backed off and,
  // if 2.5 Flash stays saturated, retried on Flash-Lite (lib/gemini-overload.ts).
  const result = await generateWithOverloadFallback({
    call: (name, signal) => (name === GEMINI_PICK_MODEL ? model : genAI.getGenerativeModel({ model: name }))
      .generateContent(prompt, { signal }),
    primary: GEMINI_PICK_MODEL,
    fallback: GEMINI_PICK_FALLBACK_MODEL,
    timeoutMs: 120_000,
    onFallback: (err) => logger.warn("auto-clip", `${GEMINI_PICK_MODEL} overloaded, timed out or retired, using ${GEMINI_PICK_FALLBACK_MODEL}`, {
      reason: err instanceof Error ? err.message.slice(0, 200) : String(err),
    }),
  });
  const text = result.response.text().trim();
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error("Gemini returned no JSON array");

  const raw = JSON.parse(jsonMatch[0]) as Array<{
    start: number; end: number; title?: string;
    hook?: number; pacing?: number; payoff?: number; engagement?: number; mood?: string;
    brollQuery?: string | null;
    brollOffsetSec?: number | null;
    reasoning?: string;
    hookExplanation?: string;
    retentionPrediction?: string;
    audience?: string;
    platform?: string;
    suggestedPostingTime?: string;
    hashtags?: string[];
    suggestedCaption?: string;
    emphasisWords?: string[];
    brollCues?: { word?: string; query?: string }[];
  }>;
  const clampSub = (n: unknown) => Math.max(0, Math.min(99, Math.round(typeof n === "number" ? n : 50)));
  /** A trimmed non-empty string, or null. Never a stand-in sentence. */
  const textOrNull = (v: unknown): string | null =>
    typeof v === "string" && v.trim() ? v.trim() : null;

  const mapped = raw
    .filter((c) => typeof c.start === "number" && typeof c.end === "number" && c.end > c.start)
    .map((c, i) => {
      // The top of the user's clip-length band is a HARD ceiling, not a hint
      // in the prompt. The create route charged for clips of at most
      // maxDuration and settleRunCost only ever refunds, so a longer segment
      // — a drifting model, or instructions asking for "one clip, 0 to 3600s"
      // — was an hour-long render billed as fifteen seconds.
      // The bottom is stretched to rather than enforced by dropping: a pick a
      // few seconds short of minDuration (common on sparse transcripts) used
      // to be discarded by enforceNonOverlapping, and a run whose picks were
      // all short failed with "no valid clip segments" (CLIPIRO-WEB-10).
      const { start, end } = fitSegmentToBand(c.start, c.end, durationSec, minDuration, maxDuration);
      const brollQuery = (typeof c.brollQuery === "string" && c.brollQuery.trim()) ? c.brollQuery.trim().slice(0, 60) : null;
      const brollOffsetSec = (brollQuery && typeof c.brollOffsetSec === "number" && Number.isFinite(c.brollOffsetSec))
        ? Math.max(0, Math.min(c.brollOffsetSec, end - start))
        : null;
      return {
      start, end,
      title: (typeof c.title === "string" && c.title.trim()) ? c.title.trim().slice(0, 80) : `Clip ${i + 1}`,
      hook: clampSub(c.hook), pacing: clampSub(c.pacing), payoff: clampSub(c.payoff), engagement: clampSub(c.engagement),
      mood: (MOODS as readonly string[]).includes(c.mood ?? "") ? (c.mood as MoodTag) : "neutral",
      brollQuery, brollOffsetSec,
      // Absent analysis stays absent. These fields used to fall back to
      // invented sentences — "Strong dynamic start.", "5:00 PM local time",
      // #highlight #viral — which were then PERSISTED into scoreBreakdown.
      // Once stored, a clip the model never described was indistinguishable
      // from one it did, for every consumer from then on. The UI can say "not
      // available" honestly; it cannot un-say a confident fabrication.
      reasoning: textOrNull(c.reasoning),
      hookExplanation: textOrNull(c.hookExplanation),
      retentionPrediction: textOrNull(c.retentionPrediction),
      audience: textOrNull(c.audience),
      platform: textOrNull(c.platform),
      suggestedPostingTime: textOrNull(c.suggestedPostingTime),
      hashtags: Array.isArray(c.hashtags) ? c.hashtags.map(String) : null,
      suggestedCaption: textOrNull(c.suggestedCaption),
      // Resolved to word indexes later, once the clip's word slice is known —
      // the model returns words, not positions, because asking an LLM for
      // array indexes into a transcript it only saw as text is unreliable.
      emphasisWords: Array.isArray(c.emphasisWords) ? c.emphasisWords.map(String).slice(0, 6) : [],
      emphasisWordIndexes: [],
      brollCues: Array.isArray(c.brollCues)
        ? c.brollCues
            .filter((q) => typeof q?.word === "string" && typeof q?.query === "string")
            .map((q) => ({ word: String(q.word).slice(0, 40), query: String(q.query).slice(0, 60) }))
            .slice(0, 3)
        : [],
      };
    });

  const kept = enforceNonOverlapping(mapped, minDuration).slice(0, clipCount);
  if (kept.length === 0) {
    // Says WHICH way an empty pick happened next time, instead of the bare
    // "no valid clip segments" the job ends with.
    logger.warn("auto-clip", "Gemini pick kept no clips", {
      returned: raw.length,
      wellFormed: mapped.length,
      durationSec: Math.round(durationSec),
      band: [minDuration, maxDuration],
      lengths: mapped.slice(0, 10).map((s) => Math.round(s.end - s.start)),
    });
  }
  return kept;
}

/**
 * Bring a model's [start, end] into the source and the user's length band:
 * capped at maxDuration, stretched (forward, then backward at the end of the
 * source) up to minDuration. Only a source shorter than minDuration leaves it
 * short, and the caller's "video is too short" check has already refused that.
 */
export function fitSegmentToBand(
  rawStart: number, rawEnd: number, durationSec: number, minDuration: number, maxDuration: number,
): { start: number; end: number } {
  let start = Math.max(0, Math.min(rawStart, durationSec - 1));
  let end = Math.min(rawEnd, durationSec, start + maxDuration);
  if (end - start < minDuration) {
    end = Math.min(durationSec, start + minDuration);
    start = Math.max(0, end - minDuration);
  }
  return { start, end };
}

/**
 * Clip selection that scales to long sources.
 *
 * Short videos take the single-call path unchanged. Past
 * MAP_REDUCE_THRESHOLD_SEC the transcript can't fit one prompt at usable
 * fidelity, so each window is scored independently (asking for a generous
 * share of clips so good windows aren't starved), then the pooled candidates
 * are ranked globally by their own sub-scores and the best kept. Ranking on
 * scores the model already returns avoids a second LLM round-trip.
 */
async function selectClips(
  words: WordTiming[],
  durationSec: number,
  clipCount: number,
  minDuration: number,
  maxDuration: number,
  instructions: string,
): Promise<GeminiSegment[]> {
  if (durationSec <= MAP_REDUCE_THRESHOLD_SEC || words.length === 0) {
    const transcript = formatTranscriptForPrompt(words);
    const first = await getClipsFromGemini(transcript, durationSec, clipCount, minDuration, maxDuration, instructions);
    if (first.length > 0) return first;
    // Gemini sometimes answers with nothing usable (an empty array, or only
    // clips shorter than minDuration) on sparse transcripts such as a music
    // trailer. A second ask usually works; letting the job retry instead
    // re-ran transcription as well (CLIPIRO-WEB-10 completed on attempt 2).
    logger.warn("auto-clip", "Gemini returned no usable clips, asking once more");
    return getClipsFromGemini(transcript, durationSec, clipCount, minDuration, maxDuration, instructions);
  }

  const windows = splitIntoWindows(words, durationSec, MAP_WINDOW_SEC);
  logger.info("auto-clip", `long source (${(durationSec / 60).toFixed(0)} min) — scoring ${windows.length} windows`);

  // Ask each window for a few candidates; the reduce step picks the winners.
  const perWindow = Math.max(2, Math.ceil((clipCount * 2) / windows.length));

  const results = await Promise.all(windows.map(async (win) => {
    try {
      // Each window is prompted in its OWN 0-based time frame, then shifted
      // back — otherwise the model has to reason about absolute offsets it
      // can't see, and reliably returns out-of-range values.
      const local = win.words.map((w) => ({
        word: w.word,
        start: w.start - win.startSec * 1000,
        end: w.end - win.startSec * 1000,
      }));
      const segs = await getClipsFromGemini(
        formatTranscriptForPrompt(local),
        win.endSec - win.startSec,
        perWindow, minDuration, maxDuration, instructions,
      );
      return segs.map((s) => ({ ...s, start: s.start + win.startSec, end: s.end + win.startSec }));
    } catch (err) {
      // One bad window must not lose the whole video.
      logger.warn("auto-clip", `window ${win.startSec}-${win.endSec}s failed, skipping`, err);
      return [];
    }
  }));

  const pooled = results.flat();
  if (pooled.length === 0) return [];

  const rank = (s: GeminiSegment) => s.hook * 0.4 + s.payoff * 0.25 + s.engagement * 0.25 + s.pacing * 0.1;
  const best = [...pooled].sort((a, b) => rank(b) - rank(a)).slice(0, clipCount * 2);
  // enforceNonOverlapping expects ascending order and resolves collisions
  // between windows that both claimed a boundary region.
  return enforceNonOverlapping(best.sort((a, b) => a.start - b.start), minDuration).slice(0, clipCount);
}

// The "clips must not overlap / sort by start ascending" rules above are only
// ever *requested* of Gemini in the prompt text — nothing stops a slightly-off
// response from returning overlapping segments. This is the deterministic
// backstop: sort by start, then push each segment's start forward past the
// previous kept segment's end, dropping it if that leaves it shorter than the
// requested minDuration rather than keeping a sliver.
export function enforceNonOverlapping<T extends { start: number; end: number }>(segments: T[], minDurationSec: number): T[] {
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  const result: T[] = [];
  let prevEnd = -Infinity;
  for (const seg of sorted) {
    const start = Math.max(seg.start, prevEnd);
    const end = seg.end;
    if (end - start < minDurationSec) continue;
    result.push(start === seg.start ? seg : { ...seg, start });
    prevEnd = end;
  }
  return result;
}

// Decides which reframe strategy a clip gets, in priority order: two-speaker
// split-screen (only for 9:16, only when the face timeline genuinely shows
// two consistently-separated people) > single-speaker pan > a mild zoom
// envelope for energetic/dramatic clips with no usable face signal > nothing
// (falls back to the existing static center crop at render time).
function computeStoredCrop(
  allFaces: FaceBox[],
  seg: GeminiSegment,
  aspectRatio: Aspect,
  srcW: number,
  srcH: number,
  options: ReframeOptions = {},
  /**
   * A layout forced from outside (the AI edit plan, lib/autoclip-ai): one of
   * the user's speaker modes, or "cuts" / "wide" for the dialogue-cut and
   * group framings the "auto" mode would otherwise only reach on its own.
   */
  layout?: BaseLayout,
): StoredCrop | null {
  if (srcW <= 0 || srcH <= 0) return null;

  // Scene type decides the layout, once per clip. Previously every clip got
  // either a single-face pan or a two-person stack, so a four-person panel or
  // a faceless stretch was framed by accident.
  const scene = classifyScene(allFaces, seg.start, seg.end);
  const duration = seg.end - seg.start;
  const inWindow = allFaces
    .filter((f) => f.tSec >= seg.start && f.tSec <= seg.end && f.confidence >= 60)
    .map((f) => ({ ...f, tSec: f.tSec - seg.start }));
  const { w: sceneCropW, h: sceneCropH } = cropSizeFrac(aspectRatio, srcW, srcH);
  if (layout === "cuts" || layout === "wide") {
    const forced = layout === "cuts"
      ? buildCutKeyframes(inWindow, duration, sceneCropW, sceneCropH)
      : buildGroupKeyframes(inWindow, duration, sceneCropW, sceneCropH);
    if (forced.length > 1) return { mode: "single", keyframes: forced };
  } else if (layout) {
    options = { ...options, speakerMode: layout };
  }
  const speakerMode0 = options.speakerMode ?? "auto";

  // Full frame: nothing to track, so it never depends on face data.
  if (speakerMode0 === "fit") return { mode: "fit" };

  if (speakerMode0 === "gaming" || speakerMode0 === "gaming_pip") {
    // The webcam: a hand-placed box first (it needs no face tracking and the
    // user has looked at the footage), else the steady face tracking found.
    // With neither, the whole frame: a centre crop would cut away most of the
    // gameplay, which is what the clip is about.
    if (aspectRatio !== "9:16") return { mode: "fit" };
    const handPlaced = options.facecamBox ?? null;
    const cam = handPlaced ?? facecamFromFaces(allFaces, seg.start, seg.end);
    if (!cam) return { mode: "fit" };
    const layout = speakerMode0 === "gaming"
      ? gamingLayoutFromCam(cam, srcW, srcH, duration, handPlaced ? 1.04 : 1)
      : pipLayoutFromCam(cam, srcW, srcH, duration);
    // Null only for a portrait or square source, which has no wide gameplay.
    return layout ?? null;
  }

  if (speakerMode0 === "split" && aspectRatio === "9:16" && inWindow.length === 0) {
    // No face tracking for this clip: the two-camera podcast shot, left half
    // over right half. Needs no detection, and it is how most two-person
    // podcasts are framed.
    const fixed = fixedSplitLayout(srcW, srcH, duration);
    if (fixed) return fixed;
  }

  if (speakerMode0 === "auto") {
    if (scene.type === "single" && aspectRatio === "9:16" && srcW > srcH) {
      // One small face that never leaves a corner is a stream's webcam over
      // gameplay (or a screen recording). Following it would show only the
      // webcam, so stack it over the rest of the frame instead.
      const face = steadyFace(allFaces, seg.start, seg.end);
      const cam = face && isCornerFacecam(face) ? facecamFromFaces(allFaces, seg.start, seg.end) : null;
      const stacked = cam ? gamingLayoutFromCam(cam, srcW, srcH, duration, 1) : null;
      if (stacked) return stacked;
    }
    if (scene.type === "dialogue" && aspectRatio === "9:16") {
      // Alternating conversation reads better as cuts than as a permanent
      // split: a split screen makes the viewer work out who is speaking.
      const cuts = buildCutKeyframes(inWindow, duration, sceneCropW, sceneCropH);
      if (cuts.length > 1) return { mode: "single", keyframes: cuts };
    }
    if (scene.type === "group") {
      const group = buildGroupKeyframes(inWindow, duration, sceneCropW, sceneCropH);
      if (group.length > 1) return { mode: "single", keyframes: group };
      // Too wide for the window and nobody clearly speaking: any crop would
      // cut people out, so show everyone.
      if (sceneCropW < 0.999 || sceneCropH < 0.999) return { mode: "fit" };
    }
    if (scene.type === "none") {
      const held = holdOnSubject(options.subjectBox, duration, sceneCropW, sceneCropH);
      if (held) return held;
      // No face to frame: the whole shot over a blurred fill, never a guess.
      // This was a slow drift around the centre, which cut the speaker in half
      // whenever detection missed them (every podcast demo clip, 2026-11) and
      // cuts the edges off screen recordings and gameplay. A crop that keeps
      // the shape of the source never drops anything, so it keeps the drift.
      if (sceneCropW < 0.999 || sceneCropH < 0.999) return { mode: "fit" };
      return { mode: "single", keyframes: buildDriftKeyframes(duration, sceneCropW, sceneCropH) };
    }
  }

  // Follow-one-face modes with no face in this clip: the same safe fallback.
  if ((speakerMode0 === "single" || speakerMode0 === "active") && inWindow.length === 0
    && (sceneCropW < 0.999 || sceneCropH < 0.999)) {
    return holdOnSubject(options.subjectBox, duration, sceneCropW, sceneCropH) ?? { mode: "fit" };
  }

  // `preset` is not read here — the two keyframe builders below each pull it
  // off the `options` object they're handed.
  const speakerMode = options.speakerMode ?? "auto";

  if (aspectRatio === "9:16" && allFaces.length > 0 && (speakerMode === "split" || speakerMode === "auto")) {
    const multi = computeMultiSpeakerKeyframes(allFaces, seg.start, seg.end, srcW, srcH, options);
    if (multi) return { mode: "split", a: multi.a, b: multi.b };
  }
  if (allFaces.length > 0) {
    const single = computeCropKeyframesForClip(allFaces, seg.start, seg.end, aspectRatio, srcW, srcH, options);
    if (single) return { mode: "single", keyframes: single };
  }
  if (seg.mood === "energetic" || seg.mood === "dramatic") {
    return { mode: "single", keyframes: buildZoomEnvelope(seg.end - seg.start, aspectRatio, srcW, srcH) };
  }
  return null;
}

/** A crop held on a faceless clip's subject (lib/subject-saliency.ts), or null without one. */
function holdOnSubject(box: FacecamBox | null | undefined, durationSec: number, cropW: number, cropH: number): StoredCrop | null {
  if (!box || cropW >= 0.999) return null;
  const cx = box.x + box.w / 2;
  const x = Math.min(1 - cropW, Math.max(0, cx - cropW / 2));
  return { mode: "single", keyframes: holdCrop({ x, y: (1 - cropH) / 2, w: cropW, h: cropH }, durationSec) };
}

/**
 * The face timeline for a run's chosen clips. Without a cache, the resolver's
 * rungs (lib/asd.ts) run over the clip windows. With one, windows the cache
 * never covered — a re-pick that chose new moments, or a timeline from before
 * detection was windowed — are topped up by the local detector, so a clip is
 * never framed blind just because an older run looked elsewhere. `changed`
 * says whether there is anything new to persist.
 */
export async function resolveClipFaces(
  userId: string,
  videoUrl: string,
  cached: FaceBox[] | null,
  local: { path: string; durationSec: number; windows: { start: number; end: number }[]; srcW: number; srcH: number },
): Promise<FaceTimelineResult & { changed: boolean }> {
  if (!cached) return { ...(await getFaceTimeline(userId, videoUrl, local)), changed: true };
  const missing = local.windows.filter((w) => !cached.some((f) => f.tSec >= w.start && f.tSec <= w.end));
  if (missing.length === 0 || !localDetectorAvailable()) return { boxes: cached, changed: false };
  const more = await detectFacesLocal(local.path, missing, local.durationSec, local.srcW, local.srcH);
  if (more.failure || more.boxes.length === 0) return { boxes: cached, changed: false };
  // Track ids restart per detection run; keep the new ones apart from the cache's.
  const tag = `r${Date.now().toString(36)}-`;
  const added = more.boxes.map((b) => (b.trackId ? { ...b, trackId: tag + b.trackId } : b));
  return { boxes: [...cached, ...added].sort((a, b) => a.tSec - b.tSec), changed: true };
}

/**
 * Face detection could not run for this source, so every clip falls back to a
 * centre crop. This was only a `Project.warnings` entry, which nobody watches:
 * for weeks every production run carried `reframe_failed` (no GPU service,
 * Rekognition off) with nothing in Sentry. It is a deployment fault, not a
 * fact about the video, so it goes to Sentry as one grouped issue.
 */
export function reportReframeFailure(projectId: string, failure: string): void {
  logger.error(
    "auto-clip",
    `face detection failed (${failure}): clips fall back to a centre crop`,
    { projectId, failure },
  );
}

// ── Phase 1: pick (analyze video, propose clips, no rendering/credits yet) ─

/** The AI inputs a clip's crop is computed from (lib/autoclip-ai/reframe-ai.ts). */
export type ClipAiReframe = Omit<AiReframeInput, "faces" | "words" | "smoothness" | "trackingSpeed">;

/** What a stored clip's aiMeta says its crop should be computed from, or null. */
export function aiReframeFromMeta(raw: unknown): ClipAiReframe | null {
  const meta = parseAiMeta(raw);
  if (!meta) return null;
  return {
    features: meta.features,
    shots: meta.shots ?? [],
    scenes: meta.scenes ?? null,
    tracks: meta.tracks ?? null,
    planLayout: meta.editPlan?.layout ?? null,
  };
}

/**
 * computeStoredCrop, plus the AI reframe stages when this clip has them. With
 * `ai` null this IS computeStoredCrop — the path every clip took before.
 */
export function computeClipCrop(
  allFaces: FaceBox[],
  seg: GeminiSegment,
  aspectRatio: Aspect,
  srcW: number,
  srcH: number,
  options: ReframeOptions,
  ai: ClipAiReframe | null,
): StoredCrop | null {
  if (!ai) return computeStoredCrop(allFaces, seg, aspectRatio, srcW, srcH, options);
  const duration = seg.end - seg.start;
  // A gaming layout with no hand-placed webcam takes the one Gemini's scene
  // labels found, before falling back to face tracking.
  const mode = options.speakerMode ?? "auto";
  if (!options.facecamBox && (mode === "gaming" || mode === "gaming_pip") && ai.features.sceneVision) {
    const cam = clipMajorityScene(ai.scenes, duration)?.facecamBox;
    if (cam) options = { ...options, facecamBox: cam };
  }
  const words = (options.words ?? null) as WordTiming[] | null;
  const faces = allFaces
    .filter((f) => f.tSec >= seg.start && f.tSec <= seg.end)
    .map((f) => ({ ...f, tSec: f.tSec - seg.start }));
  return composeAiCrop({
    durationSec: duration,
    aspect: aspectRatio,
    srcW,
    srcH,
    userSpeakerMode: options.speakerMode ?? "auto",
    // A sub-window of the clip (one shot): its own words, re-based to its start.
    base: (s, e, layout) => computeStoredCrop(allFaces, { ...seg, start: seg.start + s, end: seg.start + e }, aspectRatio, srcW, srcH, {
      ...options,
      words: options.words
        ?.filter((w) => w.end > s * 1000 && w.start < e * 1000)
        .map((w) => ({ ...w, start: Math.max(0, w.start - s * 1000), end: Math.max(0, w.end - s * 1000) })) ?? null,
    }, layout),
    ai: { ...ai, faces, words, smoothness: options.smoothness, trackingSpeed: options.trackingSpeed },
  });
}

export interface PickPayload {
  projectId: string;
  minDuration: number;
  maxDuration: number;
  clipCount: number;
  aspectRatio: Aspect;
  instructions: string;
  captionStyleIndex: number; // -1 = captions off
  /**
   * Clipiro caption template slug, or null when captions are off. This is the
   * real style selection now; captionStyleIndex above is derived from it and
   * kept only as the base style for the ASS renderer and for the public v1 API
   * contract. Optional so an older enqueued payload still runs after a deploy.
   */
  templateId?: string | null;
  reframingPreset?: string;
  removeSilence?: boolean;
  silenceThresholdMs?: number;
  removeFillers?: boolean;
  smartAutoReframe?: boolean;
  zoomStrength?: "low" | "medium" | "high";
  speakerMode?: SpeakerMode;
  /** Hand-placed webcam overlay for the gaming layouts (lib/speaker-modes.ts). */
  facecamBox?: FacecamBox | null;
  smoothness?: number;
  trackingSpeed?: number;
  animatedCaptions?: boolean;
  /** The user opted in to paying a Clip Minutes shortfall in AI credits. */
  allowCreditOverflow?: boolean;
  /** The user opted in to AI-generated video B-roll (Studio, lib/autoclip-ai). */
  aiVideoBroll?: boolean;
  /** "jump" (default for new runs) or "smooth" — lib/zoom-style.ts. */
  zoomStyle?: ZoomStyle;
  /** The price the person approved beforehand; the run may not take more. */
  quote?: RunQuote;
  /** Public API runs: keep the settings as asked, even for a short source. */
  exact?: boolean;
}

export async function pickJob(payload: PickPayload, ctx: JobContext = SINGLE_ATTEMPT): Promise<void> {
  const {
    projectId, aspectRatio, instructions, captionStyleIndex,
    templateId = null,
    reframingPreset = "balanced", removeSilence = false, silenceThresholdMs = 400, removeFillers = false,
    smartAutoReframe = true, zoomStrength = "medium", speakerMode = "auto", smoothness = 50, trackingSpeed = 50,
    animatedCaptions = false,
    // An older queued payload has no style: it was requested under smooth.
    zoomStyle = "smooth",
  } = payload;
  // Re-validated here: the payload has sat in Redis, and a box outside the
  // frame would fail every render after the run was charged.
  const facecamBox = sanitizeFacecamBox(payload.facecamBox);
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  // A deleted project, or one whose source is gone, stays that way: a plain
  // Error here was retried three times and paged as "exceeded max retries"
  // (CLIPIRO-WEB-1V / -C).
  if (!project?.uploadedVideoUrl) {
    throw new NonRetryableError(`Project ${projectId} ${project ? "has no source video" : "no longer exists"}`, { expected: true });
  }

  // Mark the moment work actually starts. The stale-clip sweep fails runs left
  // on "analyzing", measured from updatedAt; without this touch, time spent
  // WAITING in the queue (production's in-process driver runs one pick at a
  // time) was indistinguishable from time spent hung.
  await prisma.project.updateMany({ where: { id: projectId, status: "analyzing" }, data: { status: "analyzing" } })
    .catch(() => {});

  // Per attempt, not per project: an overlapping retry (or a re-run while a
  // slow first attempt was still going) shared these paths and deleted the
  // other's source in its `finally`.
  const tmp = os.tmpdir();
  const runTag = `${projectId}-${Date.now().toString(36)}`;
  const videoPath = path.join(tmp, `${runTag}-src.mp4`);
  const audioPath = path.join(tmp, `${runTag}-audio.mp3`);

  // Every individual step in this job is time-bounded, but a NEW unbounded
  // step (or an external service that hangs below its own timeout) could still
  // strand the project on "analyzing" forever — which is exactly what
  // happened in production. This watchdog is the backstop: if the whole job
  // outruns its budget, fail the project (so the UI unsticks and the analysis
  // charge is refunded) rather than leaving it spinning indefinitely. The
  // `aborted` flag is checked before the final write so a late-completing body
  // can't resurrect a job the watchdog already failed.
  const WATCHDOG_MS = 30 * 60 * 1000;
  let aborted = false;
  let refundDone = false;
  // Only a run started before the Clip Minutes switch holds analysis credits;
  // ledger-driven, so for every newer run this restores nothing.
  const refundAnalysis = async (reason: string) => {
    if (refundDone) return;
    refundDone = true;
    await restoreSpend({ userId: project.userId, refId: analysisRefId(projectId), reason }).catch(() => {});
  };
  const watchdog = setTimeout(() => {
    aborted = true;
    void (async () => {
      logger.error("auto-clip", `pick watchdog fired for ${projectId} after ${WATCHDOG_MS}ms — failing the job`);
      await refundAnalysis("refund:auto-clip-analysis-timeout");
      // Final by construction: the body throws NonRetryableError once it sees
      // `aborted`, so no later attempt can run on the money refunded here.
      await refundRunCharge(project.userId, projectId, "refund:auto-clip-timeout");
      await prisma.clip.deleteMany({ where: { projectId, status: "queued" } }).catch(() => {});
      await prisma.project.update({
        where: { id: projectId },
        data: {
          status: "failed",
          failureReason: "Analysis took too long and was stopped. Try a shorter video, or one in a standard format (MP4/MOV).",
        },
      }).catch(() => {});
    })();
  }, WATCHDOG_MS);
  watchdog.unref?.();

  try {
    await timeStage("download", async () => downloadFile(await freshSourceUrl(project.uploadedVideoUrl!, project.userId), videoPath));
    const probe = await probeMediaDuration(videoPath);
    if (probe.durationSec === null) {
      // A failed probe is NOT a short video. Reporting it as one blamed the
      // user's file for what was actually our side — a truncated download, an
      // unreadable container, or a missing ffmpeg binary — and, because that
      // was thrown as non-retryable, failed the job permanently with a message
      // nobody could act on. This is retryable and says what actually happened.
      logger.error("auto-clip", `duration probe failed for ${projectId}: ${probe.reason}`, {
        fileBytes: probe.fileBytes,
        sourceUrl: project.uploadedVideoUrl,
        stderrTail: probe.stderrTail,
      });
      throw new Error(`Could not read the uploaded video (${probe.reason}, ${probe.fileBytes} bytes)`);
    }

    const durationSec = probe.durationSec;
    // A source under a minute makes one clip, so a "60s+" pick or a 42-second
    // phone video isn't refused for being shorter than the clip length. The
    // half second is slack: browsers and ffmpeg disagree by a few frames.
    const shortest = payload.exact ? payload.minDuration : Math.min(payload.minDuration, MIN_SOURCE_SEC) - 0.5;
    const { minDuration, maxDuration, clipCount } = payload.exact ? payload : fitRunToSource(durationSec, payload);
    if (durationSec < shortest) {
      // Genuinely too short: the video will still be so on attempt 2 and 3,
      // and each retry re-downloads the whole source to find that out.
      throw new NonRetryableError(`Video is too short (${durationSec.toFixed(1)}s) for the requested clip duration (min ${Math.ceil(shortest)}s)`, { expected: true });
    }
    // Tiered source-length cap (cost ceiling per job + upgrade trigger).
    {
      const { getUserTier } = await import("@/lib/auth");
      const { TIER_MAX_AUTOCLIP_SOURCE_SECONDS } = await import("@/lib/plans/tiers");
      const tier = await getUserTier(project.userId);
      const cap = TIER_MAX_AUTOCLIP_SOURCE_SECONDS[tier];
      if (durationSec > cap) {
        throw new NonRetryableError(
          `Video is ${(durationSec / 60).toFixed(0)} min — your plan supports Auto Clips up to ${Math.round(cap / 60)} min per video. Upgrade for longer uploads.`,
          { expected: true },
        );
      }
    }

    // The run's charge: 1 Clip Minute per source minute, taken here — the
    // first moment the duration is exact, and before transcription, face
    // tracking or Gemini spend anything. Idempotent across retries, free for a
    // re-run of a source paid for in the last few days, refunded by
    // refundRunCharge if the job fails. See lib/autoclip-minutes.ts.
    {
      const charge = await chargeRunMinutes({
        userId: project.userId,
        projectId,
        uploadedVideoUrl: project.uploadedVideoUrl!,
        durationSec,
        allowCreditOverflow: payload.allowCreditOverflow === true,
        quote: payload.quote,
      });
      if (!charge.ok && charge.overQuote) {
        throw new NonRetryableError(
          `This video is longer than it said: it needs ${charge.needed} Clip Minutes, not ${charge.available}. Nothing was charged. Ask again to see the right price.`,
          { expected: true },
        );
      }
      if (!charge.ok) {
        const short = charge.needed - charge.available;
        throw new NonRetryableError(
          `This video needs ${charge.needed} Clip Minute${charge.needed === 1 ? "" : "s"} and you have ${charge.available}. ` +
          `Top up minutes, upgrade, or allow the ${short}-minute shortfall to be paid with ${overflowCreditsFor(short)} AI credit${overflowCreditsFor(short) === 1 ? "" : "s"}. Nothing was charged.`,
          { expected: true },
        );
      }
    }

    // Face detection runs AFTER clip selection (below), over the chosen clip
    // windows only. The local CPU detector (lib/face-detect-local.ts) takes
    // ~30s for a dozen clips at 4 frames a second; scanning the whole source
    // up front was what forced the old Gemini rung down to one frame every
    // few seconds. Timelines are cached via loadFaceTimeline/saveFaceTimeline
    // (an S3 sidecar, not a Postgres JSON column).
    const cached = await loadFaceTimeline(project);

    let wordTimings: WordTiming[] = [];
    let sttFailed = false;
    try {
      await extractAudio(videoPath, audioPath);
      // retries internally + falls back to Whisper, see lib/transcription.ts
      wordTimings = await timeStage(
        "transcribe",
        () => transcribe(fs.readFileSync(audioPath)),
        { meta: { sourceMin: Math.round(durationSec / 60) } },
      );
    } catch (err) {
      sttFailed = true;
      logger.warn("auto-clip", "transcription failed, Gemini will work without transcript", err);
    }

    const segments = await timeStage(
      "select",
      () => selectClips(wordTimings, durationSec, clipCount, minDuration, maxDuration, instructions),
      { meta: { sourceMin: Math.round(durationSec / 60), clipCount } },
    );
    if (segments.length === 0) throw new Error("Gemini returned no valid clip segments");

    const { w: srcW, h: srcH } = await getMediaDimensions(videoPath);
    const windows = segments.map((s) => ({ start: s.start, end: s.end }));
    const faceResult = await timeStage(
      "faces",
      () => resolveClipFaces(project.userId, project.uploadedVideoUrl!, cached, { path: videoPath, durationSec, windows, srcW, srcH }),
      { meta: { sourceMin: Math.round(durationSec / 60), clipCount: segments.length } },
    );
    // Who is speaking in each two-or-more-face moment: diarized transcript +
    // mouth movement (lib/active-speaker.ts). Persisted with the timeline so a
    // re-render frames the same speaker.
    const allFaces = faceResult.changed ? assignSpeaking(faceResult.boxes, wordTimings) : faceResult.boxes;
    if (faceResult.changed && allFaces.length > 0) {
      await saveFaceTimeline(projectId, allFaces);
    }

    const warnings: string[] = [];
    if (sttFailed || wordTimings.length === 0) warnings.push("transcription_failed");
    if (allFaces.length === 0) {
      // "we couldn't run face detection" is a different message from "this
      // footage has no faces to track" — the first is ours to fix and applies
      // to every video on the deployment, the second is a fact about the file.
      warnings.push(faceResult.failure ? "reframe_failed" : "reframe_unavailable");
    }
    if (faceResult.failure) reportReframeFailure(projectId, faceResult.failure);

    // Speech signal tracks (P2.1) — loudness/pitch/energy envelopes, shot
    // boundaries and pauses per clip. Computed here, while the source video is
    // already on local disk, so the render never has to decode it again.
    // Best-effort: a clip without one simply renders non-reactively. (Before
    // the B-roll lookup now: the AI stages read its shot boundaries.)
    const signalTracks = await Promise.all(segments.map(async (seg) => {
      const words = sliceWordsForClip(wordTimings, seg.start, seg.end);
      if (words.length === 0) return EMPTY_SIGNAL_TRACK;
      seg.emphasisWordIndexes = resolveEmphasisIndexes(words, seg.emphasisWords);
      return buildSignalTrack(videoPath, seg.start, seg.end, words, seg.emphasisWordIndexes);
    }));

    // AI B-roll, reframing and keyframing (lib/autoclip-ai). Every feature is
    // off unless the autoclip_ai Config row turns it on for this tier, and
    // every step is best-effort: null here is exactly the old pipeline.
    // Dynamically imported for the same reason as the render queue below: it
    // reaches Redis and the GPU client, which this module's tests don't stand up.
    let ai: AiRunResult | null = null;
    if (!aborted) {
      try {
        const [{ runAiStages }, { getUserTier }] = await Promise.all([import("@/lib/autoclip-ai/run"), import("@/lib/auth")]);
        const aiTier = await getUserTier(project.userId);
        ai = await timeStage("ai", () => runAiStages({
          tier: aiTier,
          projectId,
          userId: project.userId,
          uploadedVideoUrl: project.uploadedVideoUrl!,
          sourceAssetId: project.sourceAssetId ?? null,
          videoPath,
          aspect: aspectRatio,
          instructions,
          allowAiVideo: payload.aiVideoBroll === true,
          sourceDurationSec: durationSec,
          clips: segments.map((seg, i) => ({
            index: i,
            start: seg.start,
            end: seg.end,
            title: seg.title,
            words: sliceWordsForClip(wordTimings, seg.start, seg.end),
            signal: signalTracks[i],
            brollCues: seg.brollCues,
            brollQuery: seg.brollQuery,
            brollOffsetSec: seg.brollOffsetSec,
          })),
        }), { meta: { clipCount: segments.length } });
        if (ai) void addRunAiCost(project.userId, projectId, ai.spentUsd);
      } catch (err) {
        logger.warn("auto-clip", `AI stages failed for ${projectId}; rendering without them`, err);
        ai = null;
      }
    }

    // Clip creation and the final status flip must succeed or fail together —
    // splitting them (as an earlier version did) let a late, unrelated
    // failure (e.g. a transient error right after Gemini) leave real
    // queued Clip rows attached to a Project stuck on "failed",
    // silently discarding a pick that had actually completed.
    // The watchdog already failed and cleaned up this job; do not write clips
    // or flip the status back, which would resurrect a job the user has been
    // told failed (and refunded for).
    if (aborted) return;

    // One multi-row INSERT, not one create() per clip: every clip row carries
    // its full transcript + signal track, and N sequential round trips from
    // Hostinger (Mumbai) to Supabase (Tokyo) ran past Prisma's 5s transaction
    // timeout on bigger picks, failing the run after all the paid work was
    // done (Sentry CLIPIRO-WEB-Z). The timeout is raised as well, since a
    // large pick's payload is still several MB.
    // Faceless clips: where the action is, so the crop can hold on it instead
    // of showing the whole frame (lib/subject-saliency.ts). One clip at a time
    // — a tiny ffmpeg decode each — and none at all for clips with a face.
    const subjectBoxes: (FacecamBox | null)[] = [];
    for (const seg of segments) {
      const hasFace = allFaces.some((f) => f.confidence >= 60 && f.tSec >= seg.start && f.tSec <= seg.end);
      subjectBoxes.push(hasFace ? null : await subjectBoxForWindow(videoPath, seg.start, seg.end, aspectRatio, srcW, srcH));
    }

    const clipRows: Prisma.ClipCreateManyInput[] = segments.map((seg, i) => {
        const words = sliceWordsForClip(wordTimings, seg.start, seg.end);
        const hasCaptions = captionStyleIndex >= 0 && words.length > 0;
        const aiClip = ai?.clips[i];
        // Generated B-roll only (lib/autoclip-ai/broll-select.ts): stock
        // footage was removed on 2026-11-21.
        const broll: BrollWindowRow[] | null = aiClip?.brollWindows?.length ? aiClip.brollWindows : null;
        // B-roll used to disable reframing for the WHOLE clip, so a 2.5s
        // insert cost the other ~30 seconds their speaker tracking. The
        // B-roll segments are ordinary crops in the same graph and can carry
        // the same dynamic expressions, so the pan path is computed either way
        // (buildBrollFilterComplex applies it to the main-footage segments).
        const cropKeyframes = computeClipCrop(allFaces, seg, aspectRatio, srcW, srcH, {
          preset: reframingPreset,
          smartAutoReframe,
          zoomStrength,
          speakerMode,
          smoothness,
          trackingSpeed,
          words,
          facecamBox,
          subjectBox: subjectBoxes[i],
        }, aiClip?.reframe ?? null);
        const sub: SubScores = { hook: seg.hook, pacing: seg.pacing, payoff: seg.payoff, engagement: seg.engagement };
        const initialComposite = Math.round((seg.hook + seg.pacing + seg.payoff + seg.engagement) / 4);

        return {
            projectId,
            index: i,
            title: seg.title,
            startSec: seg.start,
            endSec: seg.end,
            durationSec: seg.end - seg.start,
            aspectRatio,
            score: initialComposite,
            scoreBreakdown: {
              ...sub,
              audio: 0,
              speechRate: 0,
              composite: initialComposite,
              reasoning: seg.reasoning,
              hookExplanation: seg.hookExplanation,
              retentionPrediction: seg.retentionPrediction,
              audience: seg.audience,
              platform: seg.platform,
              suggestedPostingTime: seg.suggestedPostingTime,
              hashtags: seg.hashtags,
              suggestedCaption: seg.suggestedCaption,
            } as unknown as Prisma.InputJsonValue,
            mood: seg.mood,
            signalTrack: signalTracks[i] as unknown as Prisma.InputJsonValue,
            // Straight to "queued" — there is no review step. renderJob already
            // selects on this status, so it picks these up unchanged.
            status: "queued",
            transcriptJson: words as unknown as Prisma.InputJsonValue,
            captionStyleIndex: hasCaptions ? captionStyleIndex : null,
            hasCaptions,
            // captionPositionY is a RECOMMENDATION derived from where the face
            // actually is during this clip (§14) — the most common way
            // auto-captions look amateur is landing on the speaker's chin, and
            // the face timeline needed to avoid that is already computed here
            // for speaker-tracked reframing. It is only a starting value: the
            // Captions panel lets the user move it, and it falls back to the
            // plain default whenever there is no usable face data.
            subtitleStyleOverride: {
              animated: animatedCaptions,
              captionPositionY: recommendCaptionPositionYForLayout(
                cropKeyframes, allFaces, { startSec: seg.start, endSec: seg.end },
                { srcW, srcH, outW: TARGET_RES[aspectRatio].w, outH: TARGET_RES[aspectRatio].h },
              ),
              // The chosen look, as a template id. Writing it here means the
              // render path (lib/captions/clip-captions.ts) and the Studio
              // drawer both pick it up with no further plumbing.
              ...(hasCaptions && templateId ? { templateId } : {}),
            } as unknown as Prisma.InputJsonValue,
            silenceSettings: {
              removeSilence,
              silenceThresholdMs,
              removeFillers,
              reframingPreset,
              smartAutoReframe,
              zoomStrength,
              speakerMode,
              smoothness,
              trackingSpeed,
              zoomStyle,
              ...(facecamBox ? { facecamBox } : {}),
              ...(subjectBoxes[i] ? { subjectBox: subjectBoxes[i] } : {}),
            } as unknown as Prisma.InputJsonValue,
            ...(cropKeyframes ? { cropKeyframes: cropKeyframes as unknown as Prisma.InputJsonValue } : {}),
            ...(broll && broll.length > 0 ? {
              brollWindows: broll as unknown as Prisma.InputJsonValue,
              // The single-window columns stay populated with the first insert
              // so anything still reading them (older code paths, the results
              // grid's "B-roll" badge) keeps working.
              // (A pending generated video has no URL yet — "" is stored as null.)
              brollQuery: broll[0].query, brollUrl: broll[0].url || null,
              brollStartSec: broll[0].startSec, brollEndSec: broll[0].endSec,
            } : {}),
            ...(aiClip ? { aiMeta: aiClip.aiMeta as unknown as Prisma.InputJsonValue } : {}),
        };
      });

    await prisma.$transaction([
      prisma.clip.createMany({ data: clipRows }),
      prisma.project.update({
        where: { id: projectId },
        data: {
          status: "rendering",
          autoClipCaptionStyle: captionStyleIndex,
          warnings: (warnings.length ? warnings : Prisma.JsonNull) as Prisma.InputJsonValue,
          // A retry that succeeds must not keep showing the previous attempt's error.
          failureReason: null,
        },
      }),
    ], { timeout: 30_000 });

    // ── Settle up, then render ────────────────────────────────────────────
    // The create route charged a WORST-CASE estimate before analysis, because
    // real clip durations aren't known until now. Refund the difference.
    //
    // The `- analysisPaid` subtraction is load-bearing: the analysis charge is
    // an ADVANCE against the run, not a separate fee. This mirrors exactly what
    // the (now removed) confirm route did, and dropping it would make every
    // single run cost analysis PLUS the full clip price.
    const renderedSeconds = segments.reduce((sum, seg) => sum + (seg.end - seg.start), 0);
    await settleRunCost(projectId, project.userId, segments.length, renderedSeconds).catch((e) =>
      logger.error("auto-clip", `cost reconciliation failed for ${projectId}`, e),
    );

    // Enqueue the render itself. This used to be the confirm route's job, so
    // the tier priority it applied has to come with it — without it paid tiers
    // silently stop jumping the free queue.
    //
    // Dynamically imported for the same reason lib/captions/deferral.ts is: a
    // static import would pull a live Redis client into this module's graph and
    // into every test that touches it.
    const [{ createRenderQueue }, { tierPriority }, { getUserTier }] = await Promise.all([
      import("@/lib/render-queue"),
      import("@/lib/plans/tiers"),
      import("@/lib/auth"),
    ]);
    await createRenderQueue<RenderPayload>("auto-clip-render", renderJob).enqueue(
      // Per-run id: BullMQ silently drops an add whose jobId it still retains,
      // so a re-run of this project keyed on projectId alone never rendered.
      `${projectId}-render-${Date.now().toString(36)}`,
      { projectId },
      { priority: tierPriority(await getUserTier(project.userId)), rejectOnFailure: true },
    );
  } catch (err) {
    // If the watchdog already fired, it has done the cleanup and the refunds.
    // NonRetryable so no queue retries a job the user was told had failed and
    // been refunded for — a retry would render on money already given back.
    if (aborted) throw new NonRetryableError(err instanceof Error ? err.message : "Analysis stopped");
    const final = ctx.isFinal || err instanceof NonRetryableError;
    // An EXPECTED NonRetryableError (not enough Clip Minutes, video over the
    // plan's length cap, too short) is the user's situation, not a bug: it
    // ends the run but must not page (CLIPIRO-WEB-11). Same rule as
    // lib/job-queue.ts.
    const pages = final && !(err instanceof NonRetryableError && err.expected);
    // A non-final attempt is retried by the queue; it pages only if the last
    // one fails too (see lib/job-queue.ts).
    (pages ? logger.error : logger.warn)("auto-clip", `pick failed for ${projectId} (attempt ${ctx.attempt})`, err);
    // A failed analysis is never billed. Safe on every attempt: the next one
    // takes the analysis charge again before doing any work.
    await refundAnalysis("refund:auto-clip-analysis-failed");
    // Clean up any clips from a prior attempt on this project so a retry
    // doesn't accumulate duplicates alongside the ones about to be re-picked.
    await prisma.clip.deleteMany({ where: { projectId, status: "queued" } }).catch(() => {});

    if (final) {
      // The run charge only on the LAST attempt. Refunding it before a retry
      // that then succeeds would render every clip for free.
      await refundRunCharge(project.userId, projectId, "refund:auto-clip-failed");
      await prisma.project.update({
        where: { id: projectId },
        data: { status: "failed", failureReason: userFacingFailure(err) },
      }).catch(() => {});
    }
    // Not final: leave the project on "analyzing". Flipping it to "failed"
    // between attempts showed an error for a run that was about to succeed,
    // and let the user click Generate again and be charged a second time
    // while the retry was still coming.
    // Rethrow (after the cleanup above already ran) so createRenderQueue's
    // wrapper sees a real failure and BullMQ's attempts:3/backoff actually
    // retries transient errors (a flaky Gemini/S3 call) instead of stopping
    // dead after one try — previously only rerenderJob got this for free by
    // never catching its own errors.
    throw err;
  } finally {
    clearTimeout(watchdog);
    for (const f of [videoPath, audioPath]) {
      try { if (fs.existsSync(/*turbopackIgnore: true*/ f)) fs.unlinkSync(/*turbopackIgnore: true*/ f); } catch {}
    }
  }
}

// B-roll splice (P2.3): [0:v] is the already `-ss/-to`-seeked main clip, so
// its timeline is clip-relative and 0-based (same rebasing the pan-crop
// expressions already rely on) — segments A/C are cut straight from it,
// segment B comes from the (looped, cover-scaled) B-roll input instead. The
// three are concatenated back into one continuous stream, so the clip's
// overall duration and audio track are completely unaffected — captions
// (burned in after the concat) need no re-slicing.
export interface BrollWindow { startSec: number; endSec: number }

/**
 * Splice one or more B-roll windows into a clip.
 *
 * The crop is applied to the WHOLE clip before it is split, not to each
 * segment after trimming. `trim` + `setpts=PTS-STARTPTS` rebases `t` to zero
 * for each segment, so a time-varying crop applied afterwards would replay the
 * start of the pan path in every later segment instead of continuing it. Doing
 * the crop first keeps `t` clip-relative, which is the basis every crop
 * keyframe is expressed in.
 *
 * Windows must be sorted and non-overlapping; the caller (lib/broll.ts's
 * planBrollWindows) guarantees both.
 */
export function buildMultiBrollFilterComplex(
  clipDurationSec: number,
  windows: BrollWindow[],
  aspect: Aspect,
  moodFilter: string | null,
  captionsFilter: string | null,
  videoSrc = "[0:v]",
  mainCropFilter?: string | null,
  /**
   * Frame rate every segment is brought to. Stock clips rarely match the
   * source's rate, and concat gives up on a frame rate when its segments
   * disagree: ffmpeg then encodes at its 25 fps fallback, dropping or
   * repeating frames across the whole clip. Omitted = left as they are.
   */
  fps?: number | null,
): string {
  const target = TARGET_RES[aspect];
  const scaleToTarget = `scale=${target.w}:${target.h},setsar=1`;
  const fpsFilter = fps && fps > 0 ? `,fps=${fps}` : "";
  const cropChain = `${mainCropFilter ?? aspectRatioFilter(aspect)},${scaleToTarget}${fpsFilter}`;

  // Main-footage segments sit between the windows: one before the first, one
  // after the last, and one in each gap.
  const mainSpans: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const w of windows) {
    mainSpans.push({ start: cursor, end: w.startSec });
    cursor = w.endSec;
  }
  mainSpans.push({ start: cursor, end: clipDurationSec });

  // A zero-length span would produce an empty segment that breaks concat.
  const usableMain = mainSpans.filter((s) => s.end - s.start > 0.04);

  const parts: string[] = [];
  parts.push(`${videoSrc}${cropChain}[mainraw]`);
  parts.push(`[mainraw]split=${usableMain.length}${usableMain.map((_, i) => `[m${i}]`).join("")}`);

  const order: string[] = [];
  let mainIdx = 0;
  const emitMain = (span: { start: number; end: number }) => {
    const label = `[vm${mainIdx}]`;
    parts.push(`[m${mainIdx}]trim=start=${span.start}:end=${span.end},setpts=PTS-STARTPTS${label}`);
    order.push(label);
    mainIdx++;
  };

  let spanCursor = 0;
  for (const [i, w] of windows.entries()) {
    const before = mainSpans[i];
    if (before.end - before.start > 0.04) emitMain(usableMain[spanCursor++] ?? before);
    const label = `[vb${i}]`;
    const dur = w.endSec - w.startSec;
    // Each B-roll clip is its own input, cover-scaled to the target frame.
    parts.push(
      `[${i + 1}:v]scale=${target.w}:${target.h}:force_original_aspect_ratio=increase,` +
      `crop=${target.w}:${target.h},setsar=1${fpsFilter},trim=0:${dur},setpts=PTS-STARTPTS${label}`,
    );
    order.push(label);
  }
  const tail = mainSpans[mainSpans.length - 1];
  if (tail.end - tail.start > 0.04) emitMain(usableMain[spanCursor++] ?? tail);

  // The rate again after the join: concat drops its output frame rate on
  // ffmpeg 7 even when every segment agrees, and the encoder then falls back
  // to 25 fps. Per-segment alone was enough on ffmpeg 6.
  const postConcat = [fps && fps > 0 ? `fps=${fps}` : null, moodFilter, captionsFilter].filter((f): f is string => !!f);
  const concat = `${order.join("")}concat=n=${order.length}:v=1:a=0`;
  parts.push(postConcat.length > 0
    ? `${concat}[vconcatraw];[vconcatraw]${postConcat.join(",")}[video]`
    : `${concat}[video]`);

  return parts.join(";");
}

/** Single-window convenience wrapper, kept for the common case. */
/** Highest frame rate an AutoClip render outputs. AUTOCLIP_MAX_FPS overrides (e.g. 60 for gaming). */
export function autoclipMaxFps(): number {
  const n = Number.parseFloat(process.env.AUTOCLIP_MAX_FPS ?? "");
  return Number.isFinite(n) && n >= 15 && n <= 120 ? n : 30;
}

/** The fps filter to bring a source down to the cap, or null when it is already at or under it (or unknown). */
export function renderFpsCap(sourceFps: number, max = autoclipMaxFps()): number | null {
  return Number.isFinite(sourceFps) && sourceFps > max + 0.5 ? max : null;
}

export function buildBrollFilterComplex(
  clipDurationSec: number,
  brollStartSec: number,
  brollEndSec: number,
  aspect: Aspect,
  moodFilter: string | null,
  captionsFilter: string | null,
  videoSrc = "[0:v]",
  mainCropFilter?: string | null,
): string {
  return buildMultiBrollFilterComplex(
    clipDurationSec,
    [{ startSec: brollStartSec, endSec: brollEndSec }],
    aspect, moodFilter, captionsFilter, videoSrc, mainCropFilter,
  );
}

interface CutSegment { startMs: number; endMs: number }
interface KeepSegment { startMs: number; endMs: number }

// Single-token fillers, matched against one normalized word at a time.
const FILLERS = new Set([
  "um", "umm", "uh", "uhh", "erm", "hmm",
  "like", "basically", "actually", "yknow", "y'know",
]);
// Two-word fillers ASR emits as separate tokens (e.g. "you"/"know") — a
// single-token Set.has() can never match these, so they get their own pass.
const FILLER_BIGRAMS = new Set(["you know", "i mean", "sort of", "kind of"]);

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "").trim();
}

export function computeKeeps(
  words: WordTiming[],
  clipDurationSec: number,
  removeSilence: boolean,
  silenceThresholdMs: number,
  removeFillers: boolean
): { keeps: KeepSegment[]; cuts: CutSegment[] } {
  const durationMs = clipDurationSec * 1000;
  const cuts: CutSegment[] = [];

  if (removeFillers) {
    let i = 0;
    while (i < words.length) {
      const bigram = i + 1 < words.length
        ? `${normalizeWord(words[i].word)} ${normalizeWord(words[i + 1].word)}`
        : null;
      if (bigram && FILLER_BIGRAMS.has(bigram)) {
        cuts.push({ startMs: words[i].start, endMs: words[i + 1].end });
        i += 2;
        continue;
      }
      if (FILLERS.has(normalizeWord(words[i].word))) {
        cuts.push({ startMs: words[i].start, endMs: words[i].end });
      }
      i += 1;
    }
  }

  if (removeSilence) {
    if (words.length > 0) {
      if (words[0].start > silenceThresholdMs) {
        cuts.push({ startMs: 0, endMs: words[0].start });
      }
      for (let i = 0; i < words.length - 1; i++) {
        const gap = words[i+1].start - words[i].end;
        if (gap > silenceThresholdMs) {
          cuts.push({ startMs: words[i].end, endMs: words[i+1].start });
        }
      }
      const lastWordEnd = words[words.length - 1].end;
      if (durationMs - lastWordEnd > silenceThresholdMs) {
        cuts.push({ startMs: lastWordEnd, endMs: durationMs });
      }
    }
  }

  if (cuts.length === 0) {
    return { keeps: [{ startMs: 0, endMs: durationMs }], cuts: [] };
  }

  cuts.sort((a, b) => a.startMs - b.startMs);
  const mergedCuts: CutSegment[] = [cuts[0]];
  for (let i = 1; i < cuts.length; i++) {
    const last = mergedCuts[mergedCuts.length - 1];
    const cur = cuts[i];
    if (cur.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, cur.endMs);
    } else {
      mergedCuts.push(cur);
    }
  }

  const keeps: KeepSegment[] = [];
  let lastEnd = 0;
  for (const cut of mergedCuts) {
    if (cut.startMs > lastEnd) {
      keeps.push({ startMs: lastEnd, endMs: cut.startMs });
    }
    lastEnd = cut.endMs;
  }
  if (lastEnd < durationMs) {
    keeps.push({ startMs: lastEnd, endMs: durationMs });
  }

  const validKeeps = keeps.filter((k) => k.endMs - k.startMs > 50);
  if (validKeeps.length === 0) {
    return { keeps: [{ startMs: 0, endMs: durationMs }], cuts: [] };
  }

  return { keeps: validKeeps, cuts: mergedCuts };
}

/**
 * Map a time on the TRIMMED timeline back to the original one.
 * The inverse of shiftTime: walk the kept spans, consuming output time until
 * the target lands inside one.
 */
export function unshiftTime(outMs: number, keeps: KeepSegment[]): number {
  let consumed = 0;
  for (const k of keeps) {
    const span = k.endMs - k.startMs;
    if (outMs <= consumed + span) return k.startMs + (outMs - consumed);
    consumed += span;
  }
  return keeps.length > 0 ? keeps[keeps.length - 1].endMs : outMs;
}

/**
 * Re-index a signal track onto the trimmed timeline so the cinematic layer
 * reacts to the audio that is actually in the rendered clip.
 */
export function remapSignalTrack(signal: SignalTrack, keeps: KeepSegment[], newDurationSec: number): SignalTrack {
  const hz = signal.hz || 20;
  const n = Math.max(1, Math.round(newDurationSec * hz));
  const resample = (values: number[]): number[] => {
    if (values.length === 0) return [];
    return Array.from({ length: n }, (_, i) => {
      const originalSec = unshiftTime((i / hz) * 1000, keeps) / 1000;
      const idx = Math.round(originalSec * hz);
      return values[Math.max(0, Math.min(values.length - 1, idx))];
    });
  };

  return {
    ...signal,
    rms: resample(signal.rms),
    pitch: resample(signal.pitch),
    energy: resample(signal.energy),
    // Shot boundaries and pauses that fell inside a removed span no longer
    // exist; the rest move forward.
    scenes: signal.scenes
      .filter((s) => keeps.some((k) => s * 1000 >= k.startMs && s * 1000 <= k.endMs))
      .map((s) => shiftTime(s * 1000, keeps) / 1000),
    pauses: signal.pauses
      .filter((p) => keeps.some((k) => p.start * 1000 >= k.startMs && p.start * 1000 <= k.endMs))
      .map((p) => ({ start: shiftTime(p.start * 1000, keeps) / 1000, end: shiftTime(p.end * 1000, keeps) / 1000 })),
  };
}

function shiftTime(tMs: number, keeps: KeepSegment[]): number {
  let prevKeptDuration = 0;
  for (let i = 0; i < keeps.length; i++) {
    const k = keeps[i];
    if (tMs >= k.startMs && tMs <= k.endMs) {
      return prevKeptDuration + (tMs - k.startMs);
    }
    if (tMs < k.startMs) {
      return prevKeptDuration;
    }
    prevKeptDuration += (k.endMs - k.startMs);
  }
  return prevKeptDuration;
}

/**
 * A clip's transcript as it lines up with the RENDERED video.
 *
 * Clip.transcriptJson is kept on the clip's source window — the same timeline
 * as startSec/endSec, the crop keyframes and the signal track — because every
 * re-render recomputes silence/filler trimming from it. When trimming is on,
 * the rendered file is shorter than that window, so anything laying words over
 * the RENDERED file (the editor hand-off, dub captions) needs them shifted.
 * With trimming off, or nothing to cut, this returns the words unchanged.
 */
export function wordsOnRenderedTimeline(
  words: WordTiming[],
  windowSec: number,
  silenceSettings: unknown,
): WordTiming[] {
  const opts = (silenceSettings ?? {}) as { removeSilence?: boolean; silenceThresholdMs?: number; removeFillers?: boolean };
  const removeSilence = !!opts.removeSilence;
  const removeFillers = !!opts.removeFillers;
  if (words.length === 0 || (!removeSilence && !removeFillers)) return words;
  const { keeps, cuts } = computeKeeps(words, windowSec, removeSilence, opts.silenceThresholdMs ?? 400, removeFillers);
  if (cuts.length === 0) return words;
  return words
    .filter((w) => {
      const mid = (w.start + w.end) / 2;
      return keeps.some((k) => mid >= k.startMs && mid <= k.endMs);
    })
    .map((w) => ({ ...w, start: shiftTime(w.start, keeps), end: shiftTime(w.end, keeps) }));
}

// ── Per-clip render (shared by the batch render job and single-clip re-render) ─

/**
 * Applies the lite-editor pass to a finished clip, in place.
 *
 * Runs as its own encode over `clipPath` and swaps the result back, so the
 * main render is untouched by any of it. Returns the (possibly changed)
 * duration. Best-effort: if the pass fails the original render stands rather
 * than the whole clip failing over a music bed.
 */
async function applyLiteEditsPass(args: {
  lite: LiteEdits;
  clipPath: string;
  litePath: string;
  musicPath: string;
  durationSec: number;
  words: WordTiming[] | null;
  target: RenderTarget;
}): Promise<number> {
  const { lite, clipPath, litePath, musicPath, durationSec, words, target } = args;

  let downloadedMusic: string | null = null;
  if (lite.music?.url) {
    try {
      // Re-checked here, not only in the schema: a row saved before the
      // allowlist existed still carries whatever URL it was given, and every
      // redirect hop has to stay on an allowed host too.
      await downloadFile(lite.music.url, musicPath, undefined, {
        maxBytes: MAX_MUSIC_BYTES,
        allowHost: (host) => isAllowedStockHost(host, "audio"),
      });
      downloadedMusic = musicPath;
    } catch (err) {
      logger.warn("auto-clip", "music bed download failed, rendering without it", err);
    }
  }

  // Duck the bed under speech using the already-written, previously-unused
  // envelope builder in lib/audio-ducking.ts.
  let duckExpr: string | null = null;
  if (downloadedMusic && lite.music?.duck && words && words.length > 0) {
    const speech = speechRangesFromWords(words);
    const segments = computeDuckEnvelope(speech, durationSec, {
      duckGain: lite.music.volume * 0.25,
      fullGain: lite.music.volume,
    });
    duckExpr = duckVolumeExpr(segments, lite.music.volume);
  }

  const plan = planLitePass(lite, durationSec, { musicPath: downloadedMusic, duckExpr });
  if (!plan.needed) return durationSec;

  try {
    await runFFmpegArgs([
      "-y", "-i", clipPath,
      ...plan.extraInputs.flatMap((p) => ["-i", p]),
      "-filter_complex", plan.filterComplex,
      "-map", plan.videoMap, "-map", plan.audioMap,
      ...encodeArgs(target),
      litePath,
    ]);
    fs.renameSync(litePath, clipPath);
    return plan.durationSec;
  } catch (err) {
    logger.warn("auto-clip", "lite-edit pass failed, keeping the base render", err);
    return durationSec;
  }
}

// Free-tier output treatment: cap the short edge at 720p and burn a corner
// "Clipiro" watermark. Chained after every other filter so it applies over
// captions/B-roll and can't be cropped away.
function watermarkFilterChain(): string {
  const font = resolveFontFile("Poppins").replace(/\\/g, "/").replace(/:/g, "\\:");
  return (
    `scale=w='if(gt(iw,ih),-2,min(720,iw))':h='if(gt(iw,ih),min(720,ih),-2)',` +
    `drawtext=fontfile='${font}':text='Clipiro':fontsize=h/18:fontcolor=white@0.6:` +
    `borderw=2:bordercolor=black@0.35:x=w-tw-24:y=h-th-24`
  );
}

/**
 * Record both directions of a finished clip's provenance:
 *  - the rendered mp4 becomes an Asset in the user's library, tagged with the
 *    clip and project it came from (Asset.sourceClipId / sourceProjectId);
 *  - the clip points at the project's source media (Clip.sourceAssetId), so
 *    "which upload produced this?" is one hop rather than a URL string match.
 *
 * Adoption goes through adoptExistingS3Object, which dedups on (userId,
 * s3Key) — a re-render overwrites the same key, so this stays idempotent and
 * never bills the user twice for one object.
 */
async function linkClipProvenance(
  projectId: string,
  clip: Clip,
  videoUrl: string,
  durationSec: number,
): Promise<void> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true, sourceAssetId: true },
  });
  if (!project) return;

  const loc = parseS3Url(videoUrl);
  if (loc) {
    const { asset } = await adoptExistingS3Object({
      userId: project.userId,
      s3Key: loc.key,
      mimeType: "video/mp4",
      name: clip.title || `AutoClip ${clip.index + 1}`,
      duration: durationSec,
      sourceFeature: "autoclip",
      sourceProjectId: projectId,
      sourceClipId: clip.id,
      // Derived from source bytes this user already passed through moderation;
      // re-running Rekognition on every rendered clip would burn worker slots
      // for no additional signal.
      skipModeration: true,
    });
    void asset;
  }

  if (project.sourceAssetId && !clip.sourceAssetId) {
    await prisma.clip.update({
      where: { id: clip.id },
      data: { sourceAssetId: project.sourceAssetId },
    });
  }
}

export interface ClipFileOptions {
  /** Burn the clip's caption template in. Off for a dub, which burns its own translated captions. */
  captions: boolean;
  /** Free-tier watermark. */
  watermark: boolean;
  target?: RenderTarget;
  /** Encode progress, 0-100. */
  onProgress?: (pct: number) => void;
}

// How long the B-roll splice may go without encoding a new frame before it is
// killed and the clip renders without B-roll. Frames arrive many times a
// second on a healthy render, so this is generous; the alternative was the
// full 15-minute ffmpeg timeout, per clip, before the fallback ran.
const BROLL_STALL_MS = Math.max(15_000, parseInt(process.env.BROLL_STALL_MS || "", 10) || 90_000);

/**
 * Encodes one clip from the source video into `outPath`: crop and reframe,
 * B-roll, split screen, mood grade, captions, watermark and the lite-editor
 * pass. Returns the rendered length and the words on the rendered timeline.
 *
 * Shared by the clip render and the dub, which needs the same clip without
 * its captions underneath the translated ones. Temp files go in `tmp`, which
 * the caller owns and removes.
 */
export async function renderClipFile(
  args: { projectId: string; clip: Clip; videoPath: string; tmp: string; outPath: string } & ClipFileOptions,
): Promise<{ finalDurationSec: number; words: WordTiming[] | null }> {
  const { projectId, clip, videoPath, tmp, watermark } = args;
  const target: RenderTarget = args.target ?? "cpu";
  const clipPath = args.outPath;
  const base = path.join(/*turbopackIgnore: true*/ tmp, `${projectId}-clip${clip.index}-${clip.id}`);
  const assPath = `${base}.ass`;
  const brollPath = `${base}-broll.mp4`;
  const scriptPath = `${base}.filter`;
  const litePath = `${base}-lite.mp4`;
  const musicPath = `${base}-music.mp3`;

  const aspect = (clip.aspectRatio as Aspect) || "9:16";
  let stored = clip.cropKeyframes as unknown as StoredCrop | null;
  const moodKey = (clip.mood && (MOODS as readonly string[]).includes(clip.mood)) ? (clip.mood as MoodTag) : "neutral";
  const moodFilter = FILTER_PRESETS[MOOD_TO_FILTER[moodKey]].ffmpeg;

  // Load silence and filler removal settings
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const silenceOpts = (clip.silenceSettings as any) ?? {};
  const removeSilence = !!silenceOpts.removeSilence;
  const silenceThresholdMs = (silenceOpts.silenceThresholdMs as number) ?? 400;
  const removeFillers = !!silenceOpts.removeFillers;

  let words = clip.transcriptJson as unknown as WordTiming[] | null;
  let keeps: KeepSegment[] = [];
  let isTrimmed = false;
  let finalDurationSec = clip.durationSec;

  if (words && words.length > 0 && (removeSilence || removeFillers)) {
    // The WINDOW, not durationSec: durationSec is the rendered (trimmed)
    // length once a clip has rendered, and the words are on the window.
    const result = computeKeeps(words, clip.endSec - clip.startSec, removeSilence, silenceThresholdMs, removeFillers);
    if (result.cuts.length > 0) {
      keeps = result.keeps;
      isTrimmed = true;

      // Shift word timings
      words = words
        .filter((w) => {
          const mid = (w.start + w.end) / 2;
          return keeps.some((k) => mid >= k.startMs && mid <= k.endMs);
        })
        .map((w) => ({
          word: w.word,
          start: shiftTime(w.start, keeps),
          end: shiftTime(w.end, keeps),
          // Kept so speaker-coloured caption templates still know who is talking.
          ...(w.speaker ? { speaker: w.speaker } : {}),
        }));

      // Shift crop keyframes
      if (stored) {
        stored = mapStoredCropKeyframes(stored, (kf) => kf
          .filter((k) => keeps.some((kp) => k.tSec * 1000 >= kp.startMs && k.tSec * 1000 <= kp.endMs))
          .map((k) => ({ ...k, tSec: shiftTime(k.tSec * 1000, keeps) / 1000 })));
      }

      finalDurationSec = keeps.reduce((s, k) => s + (k.endMs - k.startMs), 0) / 1000;

      // The shifted words and keyframes are used for THIS render only and
      // deliberately not written back. They used to be, while startSec/
      // endSec kept the original window — so the next re-render ran the
      // trim again over already-trimmed timings against the untrimmed
      // source: the tail was cut off and captions drifted, worse on every
      // re-render. The stored transcript stays on the source window, and
      // durationSec (written with the final status below) records the
      // trimmed length. wordsOnRenderedTimeline gives the shifted view to
      // anything that lays words over the rendered file.
    }
  }

  let signal = (clip.signalTrack as unknown as SignalTrack | null) ?? null;

  // The signal track is indexed on the clip's ORIGINAL timeline. Silence and
  // filler removal shorten that timeline, so without remapping, the camera
  // and captions would react to moments that have been cut out — drifting
  // further out of sync the more was removed. Same problem the word timings
  // and crop keyframes above already solve, so it uses the same keeps.
  if (signal && isTrimmed && keeps.length > 0) {
    signal = remapSignalTrack(signal, keeps, finalDurationSec);
  }

  // Lite-editor adjustments (speed, music bed, fades) are applied as a
  // separate pass AFTER this render — see applyLiteEditsPass. Doing them
  // here would mean rescaling every time-indexed artifact the clip owns
  // (words, crop keyframes, B-roll window, signal track) and threading three
  // filtergraph branches; doing them afterwards means captions and the zoom
  // path are already pixels and scale with the video for free, which cannot
  // desync. The cost is one extra encode on clips that use the lite editor.
  const lite = parseLiteEdits(clip.liteEdits);

  // Energy-reactive camera (P2.2). The zoom curve is layered onto whatever
  // crop path the layout produced, so it composes with speaker tracking
  // rather than replacing it — the camera keeps following the subject and
  // tightens around them when the delivery intensifies.
  //
  // The AI edit plan (lib/autoclip-ai/edit-plan.ts), when the clip has one,
  // leads: its punch-ins and resets are on the ORIGINAL clip timeline, so they
  // are shifted through the same keeps as everything else.
  const plan = parseAiMeta(clip.aiMeta)?.editPlan ?? null;
  const onRendered = (tSec: number) => (isTrimmed && keeps.length > 0 ? shiftTime(tSec * 1000, keeps) / 1000 : tSec);
  const plannedZooms = (plan?.zooms ?? []).map((z) => ({ ...z, tSec: onRendered(z.tSec) }));
  const plannedResets = (plan?.resets ?? []).map(onRendered);
  //
  // Two styles (lib/zoom-style.ts). "jump" snaps between a wide and a tight
  // framing on new phrases and emphasised words (or on the edit plan's
  // punch-ins); "smooth" is the energy-reactive push-in below. A clip stored
  // without a style predates the setting and keeps smooth.
  const zoomStyle = storedZoomStyle(silenceOpts.zoomStyle);
  const zoomStrengthSetting = (silenceOpts.zoomStrength as "low" | "medium" | "high") ?? "medium";
  let jumped = false;
  if (zoomStyle === "jump" && silenceOpts.smartAutoReframe !== false && stored?.mode === "single" && stored.keyframes.length > 0) {
    // Built on the ORIGINAL clip timeline — the stored transcript and the
    // signal track's emphasis indexes both live there — then shifted through
    // the same keeps as everything else.
    const sourceWords = (clip.transcriptJson as unknown as WordTiming[] | null) ?? [];
    const emphasis = ((clip.signalTrack as unknown as SignalTrack | null)?.emphasis) ?? [];
    const windowSec = clip.endSec - clip.startSec;
    const rawSteps = (plan?.zooms?.length ?? 0) > 0
      ? stepsFromPlan(plan!.zooms, windowSec, zoomStrengthSetting)
      : buildJumpZoomSteps({ words: sourceWords, emphasis, durationSec: windowSec, strength: zoomStrengthSetting });
    const steps = rawSteps
      .map((st) => ({ ...st, tSec: onRendered(st.tSec) }))
      .filter((st) => st.tSec > JUMP_LIMITS.leadInSec && st.tSec < finalDurationSec - 0.5);
    if (steps.length > 0) {
      stored = { mode: "single", keyframes: applyStepZoom(stored.keyframes, steps, finalDurationSec) };
      jumped = true;
    }
    // No transcript to cut on: fall through to the smooth zoom below.
  }
  if (!jumped && (signal?.energy?.length || plannedZooms.length > 0) && stored?.mode === "single" && stored.keyframes.length > 0) {
    const zoomStrength = zoomStrengthSetting;
    const smartOn = silenceOpts.smartAutoReframe !== false;
    if (smartOn) {
      const curve = buildCameraZoom(signal ?? EMPTY_SIGNAL_TRACK, finalDurationSec, {
        maxZoom: ZOOM_STRENGTH_MAX[zoomStrength],
        planned: plannedZooms,
        resets: plannedResets,
      });
      // Resample first, ALWAYS. applyZoomToKeyframes reads the zoom curve only
      // at keyframe times, and a still speaker's path simplifies to just its
      // two end keyframes — so a 2-second punch-in at 1.12x came out as one
      // 30-second ramp to 1.05x (measured 2026-11-21). With the path resampled
      // the curve is applied where it rises and falls; simplifying afterwards
      // keeps those moves (they are exactly the deviations RDP preserves).
      let zoomed = applyZoomToKeyframes(densifyKeyframes(stored.keyframes), curve);
      if (zoomed.length > 64) zoomed = simplifyKeyframes(zoomed, undefined, 64);
      stored = { mode: "single", keyframes: zoomed };
    }
  }

  // Captions are authored at the target resolution and burned after the crop/
  // B-roll/split stage, onto `[video]` scaled to that size: the engine pins
  // every word, emoji and glass panel in pixels, so it must know the frame.
  // Caption animation reads the SAME energy envelope the camera does, so the
  // two agree about where the emphasis is.
  const capRes = TARGET_RES[aspect];
  const captionTrack = args.captions && words && words.length > 0
    ? buildClipCaptionTrack({
        words,
        subtitleStyleOverride: clip.subtitleStyleOverride,
        captionStyleIndex: clip.captionStyleIndex,
        signal,
        W: capRes.w,
        H: capRes.h,
        durationMs: finalDurationSec * 1000,
      })
    : null;
  if (captionTrack) fs.writeFileSync(assPath, captionTrack.ass);
  // `[video]` → captions → `[videocap]`; empty when the clip has none.
  const captionComplex = captionTrack
    ? `;[video]scale=${capRes.w}:${capRes.h},setsar=1[capin];` +
      buildCaptionFilterChain({ track: captionTrack, assPath, inLabel: "capin", outLabel: "videocap" })
    : "";
  const captionedLabel = captionTrack ? "videocap" : "video";

  // `videoPath` may be a presigned URL (a re-render): ffmpegInputArgs adds the
  // reconnect options, and the input seek then reads only this window.
  const baseArgs = ["-y", "-ss", String(clip.startSec), "-to", String(clip.endSec), ...ffmpegInputArgs(videoPath)];
  const outputArgs = encodeArgs(target);

  let selectFilter: string | null = null;
  let aselectFilter: string | null = null;
  if (isTrimmed && keeps.length > 0) {
    const parts = keeps.map((k) => `between(t,${(k.startMs / 1000).toFixed(3)},${(k.endMs / 1000).toFixed(3)})`);
    selectFilter = `select='${parts.join("+")}',setpts=PTS-STARTPTS`;
    aselectFilter = `aselect='${parts.join("+")}',asetpts=PTS-STARTPTS`;
  }

  // B-roll downloads are best-effort: any window that fails is dropped and
  // the clip renders with whatever succeeded (or none at all), rather than
  // failing over a stock clip.
  const plannedWindows: Pick<BrollWindowRow, "startSec" | "endSec" | "url" | "pending">[] =
    (clip.brollWindows as unknown as BrollWindowRow[] | null)
    ?? (clip.brollUrl && clip.brollStartSec != null && clip.brollEndSec != null
      ? [{ startSec: clip.brollStartSec, endSec: clip.brollEndSec, url: clip.brollUrl }]
      : []);

  // Inserts the AI stages stored in our own bucket (a generated still, a
  // cutaway from the source, the creator's library) are private: presign them
  // as the project owner, exactly like the source video. Everything else is a
  // third-party stock URL and may only come from an allowlisted host.
  let ownerUserId: string | null | undefined;
  const brollUrlFor = async (url: string): Promise<{ url: string; external: boolean }> => {
    if (!parseS3Url(url)) return { url, external: true };
    if (ownerUserId === undefined) {
      ownerUserId = (await prisma.project.findUnique({ where: { id: projectId }, select: { userId: true } }).catch(() => null))?.userId ?? null;
    }
    return { url: ownerUserId ? await freshSourceUrl(url, ownerUserId) : url, external: false };
  };

  // A layout that composes the whole frame (split, full frame, picture-in-
  // picture) owns it: the B-roll splice only knows single crops, and used to
  // replace a split with a plain centre crop for the WHOLE clip. The layout
  // wins, and the inserts aren't downloaded at all.
  const layoutOwnsFrame = !!stored && stored.mode !== "single";
  const readyWindows: { startSec: number; endSec: number; path: string }[] = [];
  for (const [i, w] of (layoutOwnsFrame ? [] : plannedWindows).entries()) {
    const dest = i === 0 ? brollPath : `${brollPath}-${i}.mp4`;
    try {
      if (w.pending) {
        // A generated video submitted during analysis: wait a bounded time.
        if (await collectVideoBroll(w.pending, dest)) readyWindows.push({ startSec: w.startSec, endSec: w.endSec, path: dest });
        continue;
      }
      if (!w.url) continue;
      const src = await brollUrlFor(w.url);
      await downloadFile(src.url, dest, undefined, src.external ? { allowHost: (h: string) => isAllowedStockHost(h, "broll") } : {});
      readyWindows.push({ startSec: w.startSec, endSec: w.endSec, path: dest });
    } catch (err) {
      logger.warn("auto-clip", `B-roll window ${i} failed for clip ${clip.index}, skipping it`, err);
    }
  }
  const brollReady = readyWindows.length > 0;
  // The source's own frame rate, capped at AUTOCLIP_MAX_FPS (30). A 60 fps
  // source rendered at 60 doubles every filter and encode pass on a host
  // whose libx264 is pinned to one thread: a 1080p60 source took 0.059x
  // realtime and every clip hit the 15-min watchdog (Sentry CLIPIRO-WEB-20).
  // zoompan reframes already render at ZOOM_FPS = 30. The B-roll splice keeps
  // the same rate (see buildMultiBrollFilterComplex); unknown = 30, never
  // ffmpeg's 25 fallback.
  let sourceFps = 0;
  try {
    sourceFps = await getMediaFps(videoPath);
  } catch { /* unknown: no cap filter, splice uses 30 */ }
  const capFps = renderFpsCap(sourceFps);
  const spliceFps = capFps ?? (sourceFps > 0 ? Math.round(sourceFps * 1000) / 1000 : 30);

  const videoSrc = isTrimmed ? "[trimmedv]" : capFps ? "[cappedv]" : "[0:v]";
  // Only the FIRST audio stream: a bare `0:a` maps every audio track, and
  // iPhone recordings carry a second spatial-audio (APAC) track FFmpeg has no
  // decoder for — "Decoder (codec none) not found for input stream #0:1"
  // failed every render and re-render of those uploads (Sentry CLIPIRO-WEB-A).
  // `[0:a]` filter labels already resolve to the first matching stream.
  const audioSrc = isTrimmed ? "[trimmeda]" : SOURCE_AUDIO_MAP;
  const fpsCapFilter = capFps ? `,fps=${capFps}` : "";
  const prepends = isTrimmed && selectFilter && aselectFilter
    ? `[0:v]${selectFilter}${fpsCapFilter}[trimmedv];[0:a]${aselectFilter}[trimmeda];`
    : capFps ? `[0:v]fps=${capFps}[cappedv];` : "";
  // Every branch exposes its result as [video]; captions and then the
  // free-tier watermark are chained onto it.
  const wmComplex = captionComplex + (watermark ? `;[${captionedLabel}]${watermarkFilterChain()}[videowm]` : "");
  const videoMap = watermark ? "[videowm]" : `[${captionedLabel}]`;

  // `useBroll` is a parameter rather than just reading `brollReady`, so the
  // render can be retried with B-roll forced off (see below). The B-roll
  // splice uses a much heavier -filter_complex + concat graph with one looped
  // input per window; on some hosts/inputs that graph fails where the plain
  // -vf path renders fine — a mid-stream filter reinit the concat path can't
  // survive, or the extra filter/encoder threads tripping a constrained
  // host's resource limit (the -11 EAGAIN "Could not open encoder" seen in
  // prod logs). Building args in one place keeps the retry identical bar B-roll.
  const buildRenderArgs = (useBroll: boolean): string[] => {
    if (useBroll && brollReady) {
      // Silence removal shifts the clip's timeline, so the windows move with it.
      const shifted = readyWindows
        .map((w) => ({
          ...w,
          startSec: isTrimmed ? shiftTime(w.startSec * 1000, keeps) / 1000 : w.startSec,
          endSec: isTrimmed ? shiftTime(w.endSec * 1000, keeps) / 1000 : w.endSec,
        }))
        .filter((w) => w.endSec > w.startSec && w.startSec < finalDurationSec)
        .sort((a, b) => a.startSec - b.startSec);

      // Speaker tracking now survives a B-roll splice (P2.6).
      const brollKeyframes = stored?.mode === "single" && stored.keyframes.length > 1 ? stored.keyframes : null;
      const complex = prepends + buildMultiBrollFilterComplex(
        finalDurationSec, shifted, aspect, moodFilter, null, videoSrc,
        brollKeyframes ? buildDynamicCropFilter(brollKeyframes, aspect) : null,
        spliceFps,
      ) + wmComplex;
      return [
        ...baseArgs,
        // Each window is its own input, looped so a short stock clip still
        // covers its window.
        ...shifted.flatMap((w) => ["-stream_loop", "-1", "-i", w.path]),
        "-filter_complex", complex, "-map", videoMap, "-map", audioSrc,
        ...outputArgs, "-shortest", clipPath,
      ];
    }
    // Split screen (two speakers, or facecam over gameplay), full frame over
    // a blurred fill, or gameplay with a picture-in-picture webcam.
    const layout = buildLayoutFilterComplex(stored, aspect, moodFilter, videoSrc);
    if (layout) {
      const complex = prepends + layout + wmComplex;
      return [...baseArgs, "-filter_complex", complex, "-map", videoMap, "-map", isTrimmed ? audioSrc : `${SOURCE_AUDIO_MAP}?`, ...outputArgs, "-shortest", clipPath];
    }
    const keyframes = stored?.mode === "single" ? stored.keyframes : null;
    const cropExpr = keyframes && keyframes.length > 1
      ? buildDynamicCropFilter(keyframes, aspect)
      : aspectRatioFilter(aspect);
    const filters = [cropExpr, moodFilter].filter((f): f is string => !!f);
    // Trimming happens in `prepends` ([trimmedv]/[trimmeda]); the source may
    // have no audio when untrimmed, hence the optional map.
    const complex = `${prepends}${videoSrc}${filters.join(",")}[video]${wmComplex}`;
    return [...baseArgs, "-filter_complex", complex, "-map", videoMap, "-map", isTrimmed ? audioSrc : `${SOURCE_AUDIO_MAP}?`, ...outputArgs, clipPath];
  };

  const onRenderProgress = (pct: number) => args.onProgress?.(pct);
  // The pan/zoom expressions can push the filtergraph past the command-line
  // length limit on long clips; spill it to a file when that happens.
  const renderOnce = (useBroll: boolean) => timeStage(
    "render",
    () => runFFmpegWithProgress(maybeUseFilterScript(buildRenderArgs(useBroll), scriptPath), onRenderProgress, {
      // Against the clip's own length, not the source's.
      totalSec: finalDurationSec,
      // Only the B-roll attempt: it has a fallback to give way to. Without
      // one, a slow-but-moving render is better left to the total timeout.
      stallMs: useBroll && brollReady ? BROLL_STALL_MS : undefined,
    }),
    // `target` is what makes the CPU-vs-GPU comparison measurable rather
    // than assumed — see gpu-service/README.md's ROI note.
    { target, meta: { durationSec: Math.round(finalDurationSec), aspect, broll: useBroll && brollReady } },
  );

  try {
    await renderOnce(brollReady);
  } catch (err) {
    if (!brollReady) throw err;
    // B-roll is a best-effort enhancement (already best-effort at the download
    // step) — a splice that ffmpeg can't render must not cost the user the
    // whole clip. Retry without it: the exact path a B-roll-less clip takes,
    // so the clip still renders (just without the stock cutaways).
    // logger.error, so it reaches Sentry with ffmpeg's own last words: this
    // fallback hid a B-roll splice that never once rendered in production.
    logger.error("auto-clip", `B-roll render failed for clip ${clip.index}, retrying without B-roll`, err);
    await renderOnce(false);
  }

  // Lite-editor pass: speed / fades / music bed over the finished clip.
  if (lite) {
    finalDurationSec = await applyLiteEditsPass({
      lite, clipPath, litePath, musicPath, durationSec: finalDurationSec, words, target,
    });
  }

  return { finalDurationSec, words };
}

async function renderOneClip(
  projectId: string,
  clip: Clip,
  /** A local path, or a presigned URL ffmpeg reads with Range requests. */
  videoPath: string,
  watermark = false,
  target: RenderTarget = "cpu",
  /** For a URL `videoPath`: downloads the whole source and resolves to its
   *  path. Only called when a render cannot be done from the URL. */
  localSource?: () => Promise<string>,
): Promise<{ ok: boolean }> {
  // Each render gets its own directory rather than sharing os.tmpdir(). Two
  // reasons: concurrent clips (the pool added in P1.4) can no longer collide
  // on a filename, and a worker killed mid-render leaks one directory that is
  // trivially identifiable and sweepable — previously it leaked loose
  // multi-gigabyte files into the shared temp root with no way to tell them
  // apart from anything else's.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `autoclip-${clip.id}-`));
  const clipPath = path.join(/*turbopackIgnore: true*/ tmp, `${projectId}-clip${clip.index}-${clip.id}.mp4`);
  const thumbPath = path.join(/*turbopackIgnore: true*/ tmp, `${projectId}-clip${clip.index}-${clip.id}.jpg`);

  try {
    await prisma.clip.update({ where: { id: clip.id }, data: { status: "rendering", progress: 5 } });

    const renderFrom = (source: string) => renderClipFile({
      projectId, clip, videoPath: source, tmp, outPath: clipPath,
      captions: clip.hasCaptions, watermark, target,
      onProgress: (pct) => {
        void prisma.clip.update({ where: { id: clip.id }, data: { progress: Math.round(5 + pct * 0.75) } }).catch(() => {});
      },
    });
    // Corrupt source audio is repaired and rendered again; a remote source
    // (a re-render's presigned URL) falls back to a full download when the
    // repair needs a local file or the http read failed. See lib/clip-source.ts.
    const { finalDurationSec, words } = await renderWithSourceFallbacks(videoPath, renderFrom, localSource);

    await prisma.clip.update({ where: { id: clip.id }, data: { progress: 82 } });
    await runFFmpegArgs([
      "-y", "-ss", String(finalDurationSec / 2), "-i", clipPath,
      "-frames:v", "1", "-vf", "scale=480:-2", thumbPath,
    ]).catch(() => {});

    // Calibrated scoring (P2.4) — refine Gemini's sub-scores with signals
    // measured off the actual rendered clip's audio.
    const analysis = await analyzeAudio(clipPath);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fullBreakdown = (clip.scoreBreakdown as any) ?? {};
    const sub = {
      hook: fullBreakdown.hook ?? 50,
      pacing: fullBreakdown.pacing ?? 50,
      payoff: fullBreakdown.payoff ?? 50,
      engagement: fullBreakdown.engagement ?? 50,
    };
    const weights = await getViralityWeights();
    const breakdown = calibrateScore(sub, analysis, finalDurationSec, words?.length ?? 0, weights);

    await prisma.clip.update({ where: { id: clip.id }, data: { progress: 90 } });
    // A key per RENDER, not per clip slot. Every re-render used to overwrite
    // renders/{project}/clip-{i}.mp4 in place, so an asset the editor had
    // already adopted from that key silently changed content underneath it,
    // and deleting a clip could delete the object Project.videoUrl pointed at.
    // The previous object stays with whatever still references it (the asset
    // library owns adopted renders; see linkClipProvenance).
    const renderTag = `${clip.index}-r${clip.rerenderCount}-${Date.now().toString(36)}`;
    const videoUrl = await uploadFileToS3(clipPath, `renders/${projectId}/clip-${renderTag}.mp4`, "video/mp4");
    const thumbnailUrl = fs.existsSync(thumbPath)
      ? await uploadFileToS3(thumbPath, `renders/${projectId}/clip-${renderTag}.jpg`, "image/jpeg").catch(() => null)
      : null;

    // Waveform peaks for the editor scrubber, computed here from the finished
    // clip so the browser never has to decode audio (a multi-hour source would
    // hang the tab) and so they match exactly what the user is looking at.
    const audioPeaks = await computeAudioPeaks(clipPath);

    // The project's cover points at its best clip's video; if that was this
    // clip's previous render, follow it to the new one.
    if (clip.videoUrl && clip.videoUrl !== videoUrl) {
      await prisma.project.updateMany({ where: { id: projectId, videoUrl: clip.videoUrl }, data: { videoUrl } })
        .catch(() => {});
    }

    await prisma.clip.update({
      where: { id: clip.id },
      data: {
        status: "ready", progress: 100, videoUrl, thumbnailUrl,
        durationSec: finalDurationSec,
        renderTarget: target,
        ...(audioPeaks.length > 0 ? { audioPeaks: audioPeaks as unknown as Prisma.InputJsonValue } : {}),
        score: breakdown.composite,
        scoreBreakdown: {
          ...fullBreakdown,
          ...breakdown,
        } as unknown as Prisma.InputJsonValue,
      },
    });

    // Provenance. Until now nothing the pipeline produced ever entered the
    // asset library — every adopt call site in the codebase was an *input* —
    // so "autoclip" was a declared sourceFeature that no code ever wrote, and
    // a finished clip had no traversable link back to the video it came from.
    // Both directions are recorded here.
    //
    // Deliberately best-effort and after the status flip: the user's clip is
    // already rendered and playable, and a library-adoption failure must never
    // turn a successful render into a failed one.
    await linkClipProvenance(projectId, clip, videoUrl, finalDurationSec).catch((e) => {
      logger.warn("auto-clip", "clip provenance linking failed", {
        clipId: clip.id,
        reason: (e as Error).message,
      });
    });

    return { ok: true };
  } catch (err) {
    // The clip row is gone (its project was deleted, or the picks were redone,
    // mid-render): nothing to record a failure on, and nothing went wrong.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      logger.info("auto-clip", `clip ${clip.index} of ${projectId} was deleted mid-render; skipped`);
      return { ok: false };
    }
    logger.error("auto-clip", `clip ${clip.index} failed for ${projectId}`, err);
    // Record WHY, not just that it failed. Without this the UI can only say
    // "Failed to render" — Project has carried a user-facing failureReason for
    // a while; Clip now does too.
    await prisma.clip
      .update({
        where: { id: clip.id },
        data: { status: "failed", failureReason: userFacingFailure(err) },
      })
      .catch(() => {});
    return { ok: false };
  } finally {
    // One directory to remove, rather than a list of files to keep in sync
    // with every new intermediate the renderer learns to produce.
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

// ── Phase 2: render (after the user confirms picks in the review step) ────

export interface RenderPayload { projectId: string }

export async function renderJob(payload: RenderPayload, ctx: JobContext = SINGLE_ATTEMPT): Promise<void> {
  const { projectId } = payload;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project?.uploadedVideoUrl) {
    throw new NonRetryableError(`Project ${projectId} ${project ? "has no source video" : "no longer exists"}`, { expected: true });
  }

  const clips = await prisma.clip.findMany({ where: { projectId, status: "queued" }, orderBy: { index: "asc" } });
  if (clips.length === 0) {
    // Nothing left to render. On a retry after partial work this is the
    // NORMAL case — the previous attempt rendered the clips and then died —
    // and it used to mark a project full of finished clips "failed" and tell
    // the user so. finalizeRun looks at what actually exists.
    await finalizeRun(projectId, project.userId);
    return;
  }

  // Per job, not per project: two renders of one project (a retry overlapping
  // a slow first attempt) shared this path and deleted each other's source.
  const videoPath = path.join(os.tmpdir(), `${projectId}-src-render-${Date.now().toString(36)}.mp4`);

  try {
    await downloadFile(await freshSourceUrl(project.uploadedVideoUrl, project.userId), videoPath);

    // Tier decided once per run, inside the worker, so it's correct even for
    // jobs queued across an upgrade.
    // Free plan, unless a minute pack paid for or recently came with it.
    const { clipWatermarkFor } = await import("@/lib/clip-watermark");
    const watermark = await clipWatermarkFor(project.userId, projectId);

    // Where each clip encodes. Resolved once per run rather than per clip: it
    // depends on the user's tier and the source dimensions, neither of which
    // varies within a run, and it costs a Config read plus a Redis check.
    const { w: srcW, h: srcH } = await getMediaDimensions(videoPath);
    const { resolveRenderTarget } = await import("@/lib/render-target");
    const longestClipSec = clips.reduce((m, c) => Math.max(m, c.durationSec), 0);
    const target = await resolveRenderTarget(project.userId, {
      sourceW: srcW, sourceH: srcH, clipDurationSec: longestClipSec,
    });

    // Clips were rendered strictly one after another, so a 20-clip project
    // took 20x one clip's wall time on a machine with idle cores. They're
    // independent — same read-only source file, separate temp paths, separate
    // DB rows — so a bounded pool is safe and is the single biggest
    // improvement to the time a user actually experiences.
    //
    // The bound matters: each render is itself multi-threaded ffmpeg, so
    // unbounded parallelism would thrash. RENDER_CLIP_CONCURRENCY tunes it per
    // deployment; 2 suits the few cores a shared Hostinger plan gets (3 kept
    // that plan at 100% CPU — see ffmpegThreads in utils/ffmpeg-render.ts).
    const poolSize = Math.max(1, Math.min(
      parseInt(env.RENDER_CLIP_CONCURRENCY || "2", 10) || 2,
      clips.length,
    ));

    const queue = [...clips];
    const runWorker = async () => {
      for (;;) {
        const clip = queue.shift();
        if (!clip) return;
        await renderOneClip(projectId, clip, videoPath, watermark, target);
      }
    };
    await Promise.all(Array.from({ length: poolSize }, runWorker));

    // Settle and finish from what was ACTUALLY delivered — the ready clips and
    // their post-trim durations — rather than from counters kept in this
    // attempt. That makes it safe to run twice: a retry, the stale-clip sweep
    // and this line can all reach it, and the second one finds nothing left
    // to refund and no status left to flip.
    await finalizeRun(projectId, project.userId);
  } catch (err) {
    logger.error("auto-clip", `render failed for ${projectId} (attempt ${ctx.attempt})`, err);
    // Everything below happens on the FINAL failure only. A retryable error is
    // about to be retried, and that attempt picks up the still-"queued" clips:
    // failing the project, refunding or notifying now would all be undone —
    // or worse, not undone — by an attempt that then succeeds.
    if (ctx.isFinal || err instanceof NonRetryableError) {
      // Clips this run never reached. Left "queued", the stale-clip sweep
      // would fail them later — but it only reconciles projects still marked
      // "rendering", so it never refunded this one. That is how a run that
      // died on its source download kept every credit it had been charged.
      await prisma.clip.updateMany({
        where: { projectId, status: { in: ["queued", "rendering"] } },
        data: { status: "failed", failureReason: userFacingFailure(err) },
      }).catch(() => {});
      await finalizeRun(projectId, project.userId, userFacingFailure(err)).catch((e) =>
        logger.error("auto-clip", `could not finalize failed run ${projectId}`, e),
      );
    }
    // See pickJob's matching comment — rethrow so BullMQ's attempts:3/backoff
    // actually retries transient failures instead of stopping after one try.
    throw err;
  } finally {
    try { if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath); } catch {}
    discardAudioSafeSource(videoPath);
  }
}

// ── Phase 3: single-clip re-render (P1.3) — reuses persisted transcript/crop ─
// data so it never re-runs STT/Gemini/Rekognition, only re-downloads the
// source video and re-cuts this one clip.

export interface RerenderPayload { projectId: string; clipId: string }

/**
 * Lifetime of the presigned source URL a re-render hands ffmpeg. ffmpeg
 * re-requests it on every seek and every reconnect, so it must outlive the
 * whole job: probe + render (15-minute watchdog) + its B-roll-less retry +
 * the lite-edit pass is well under an hour; six leaves room for a queue
 * that started the job late. A fallback download mints its own URL.
 */
const RERENDER_SOURCE_URL_TTL_SEC = 6 * 3600;

export async function rerenderJob(payload: RerenderPayload): Promise<void> {
  const { projectId, clipId } = payload;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  const clip = await prisma.clip.findUnique({ where: { id: clipId } });
  if (!project?.uploadedVideoUrl || !clip) throw new Error(`Missing project/clip for rerender ${clipId}`);

  // Imported lazily to avoid a module-scope cycle: lib/autoclip-rerender.ts
  // registers its queue with this file's rerenderJob at import time. Same
  // pattern as the getUserTier imports elsewhere in this module.
  const { refundFailedRerender } = await import("@/lib/autoclip-rerender");

  const tmp = os.tmpdir();
  // Where the whole source lands IF it is downloaded (see localSource).
  const videoPath = path.join(tmp, `${projectId}-src-rerender-${clipId}.mp4`);
  try {
    // Our own bucket: ffmpeg reads the presigned URL directly, fetching the
    // moov atom and this clip's window — not the whole file, which for an
    // 81-minute upload was 1.1 GB per re-render and stalled on Hostinger.
    // Anything else (a third-party URL, a key the owner can't be shown to
    // own) still goes through downloadFile, whose network guard refuses
    // private addresses on every hop; ffmpeg has no such guard.
    const uploadedVideoUrl = project.uploadedVideoUrl;
    const source = await classifySource(uploadedVideoUrl, project.userId, RERENDER_SOURCE_URL_TTL_SEC);
    let downloaded: Promise<string> | null = null;
    const localSource = () => (downloaded ??= (async () => {
      await downloadFile(await freshSourceUrl(uploadedVideoUrl, project.userId), videoPath);
      return videoPath;
    })());
    let renderSource = source.kind === "owned" ? source.url : await localSource();

    let updatedClip = clip;
    let allFaces = (await loadFaceTimeline(project)) ?? [];
    // A clip the timeline never covered (picked while production had no face
    // detector, or by the sparse Gemini rung): detect its window now, on this
    // server, so re-rendering it frames the speaker instead of the centre.
    if (localDetectorAvailable() && !allFaces.some((f) => f.tSec >= clip.startSec && f.tSec <= clip.endSec)) {
      try {
        const local = await localSource();
        const dims = await getMediaDimensions(local);
        const topped = await resolveClipFaces(project.userId, project.uploadedVideoUrl!, allFaces, {
          path: local, durationSec: clip.endSec + 3,
          windows: [{ start: clip.startSec, end: clip.endSec }], srcW: dims.w, srcH: dims.h,
        });
        if (topped.changed) {
          // The clip's transcript is clip-relative; speaking needs source time.
          const words = ((clip.transcriptJson as unknown as WordTiming[] | null) ?? [])
            .map((w) => ({ ...w, start: w.start + clip.startSec * 1000, end: w.end + clip.startSec * 1000 }));
          allFaces = assignSpeaking(topped.boxes, words);
          await saveFaceTimeline(project.id, allFaces);
        }
      } catch (err) {
        logger.warn("auto-clip", `could not detect faces for clip ${clipId} on re-render`, err);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rerenderSettings = (clip.silenceSettings as any) ?? {};
    const storedBefore = clip.cropKeyframes as unknown as StoredCrop | null;
    // Recompute whenever there is something to compute from. Without face
    // tracking that still includes every layout that needs none (split,
    // gaming, full frame), and leaving one of those for a tracked mode:
    // before, a clip with no face timeline kept its old crop whatever the
    // user picked, so switching layout re-rendered the same framing. A
    // tracked mode with no faces and no layout to leave keeps what it had.
    const recompute = allFaces.length > 0
      || layoutTemplateFor(sanitizeReframeEnum(rerenderSettings.speakerMode, SPEAKER_MODES) ?? "auto").noTracking
      || (!!storedBefore && storedBefore.mode !== "single");
    if (recompute) {
      let { w: srcW, h: srcH } = await getMediaDimensions(renderSource);
      // The probe reports failure as 0x0. Over a URL that means the read
      // failed (a local file always probed): crop keyframes computed for a
      // 0x0 frame would be persisted and ruin this render and every later
      // one, so switch the whole job to a downloaded copy instead.
      if ((!srcW || !srcH) && renderSource !== videoPath) {
        logger.warn("auto-clip", `probing the source over http failed for clip ${clipId}; downloading it instead`);
        renderSource = await localSource();
        ({ w: srcW, h: srcH } = await getMediaDimensions(renderSource));
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const silenceOpts = (clip.silenceSettings as any) ?? {};
      const preset = silenceOpts.reframingPreset ?? "balanced";

      const dummySeg = {
        start: clip.startSec,
        end: clip.endSec,
        title: clip.title ?? "",
        hook: 50, pacing: 50, payoff: 50, engagement: 50,
        mood: (clip.mood as MoodTag) ?? "neutral",
        brollQuery: clip.brollQuery,
        brollOffsetSec: null,
        reasoning: "", hookExplanation: "", retentionPrediction: "", audience: "", platform: "", suggestedPostingTime: "", hashtags: [], suggestedCaption: "",
        // Re-render reuses the clip's persisted signal track, so the emphasis
        // the model originally found is already baked into it — nothing to
        // re-derive here.
        emphasisWords: [], emphasisWordIndexes: [], brollCues: [],
      };

      // Computed with B-roll too. The initial pick stopped dropping speaker
      // tracking for B-roll clips (the inserts are ordinary crops in the same
      // graph), but this path still did — so re-rendering such a clip, for any
      // reason, silently froze its camera.
      // The clip's stored AI decisions (shots, scene labels, subject tracks)
      // are reused rather than recomputed — they were paid for once.
      const cropKeyframes = computeClipCrop(allFaces, dummySeg, clip.aspectRatio as Aspect, srcW, srcH, {
        preset,
        smartAutoReframe: silenceOpts.smartAutoReframe !== false,
        zoomStrength: silenceOpts.zoomStrength ?? "medium",
        speakerMode: silenceOpts.speakerMode ?? "auto",
        smoothness: silenceOpts.smoothness ?? 50,
        trackingSpeed: silenceOpts.trackingSpeed ?? 50,
        words: clip.transcriptJson as unknown as WordTiming[],
        facecamBox: sanitizeFacecamBox(silenceOpts.facecamBox),
        subjectBox: sanitizeFacecamBox(silenceOpts.subjectBox),
      }, aiReframeFromMeta(clip.aiMeta));
      // A new layout moves where the faces land in the output (a split puts
      // them in two panels), so the recommended caption height moves with it.
      // Only the recommendation: a position the user set (positionY) wins.
      const override = (clip.subtitleStyleOverride && typeof clip.subtitleStyleOverride === "object"
        ? clip.subtitleStyleOverride : {}) as Record<string, unknown>;
      const layoutChanged = (storedBefore?.mode ?? null) !== (cropKeyframes?.mode ?? null);
      const target = TARGET_RES[clip.aspectRatio as Aspect] ?? TARGET_RES["9:16"];
      const subtitleStyleOverride = layoutChanged && "captionPositionY" in override
        ? {
          ...override,
          captionPositionY: recommendCaptionPositionYForLayout(
            cropKeyframes, allFaces, { startSec: clip.startSec, endSec: clip.endSec },
            { srcW, srcH, outW: target.w, outH: target.h },
          ),
        }
        : null;
      updatedClip = await prisma.clip.update({
        where: { id: clipId },
        data: {
          cropKeyframes: (cropKeyframes ? cropKeyframes : Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
          ...(subtitleStyleOverride ? { subtitleStyleOverride: subtitleStyleOverride as unknown as Prisma.InputJsonValue } : {}),
        },
      });
    }

    // Free plan, unless a minute pack paid for or recently came with it.
    const { clipWatermarkFor } = await import("@/lib/clip-watermark");
    const watermark = await clipWatermarkFor(project.userId, projectId);
    const { ok } = await renderOneClip(projectId, updatedClip, renderSource, watermark, "cpu", localSource);
    // renderOneClip swallows its own error and marks the clip failed, so a
    // failed re-render used to leave the user charged for a clip they never
    // received — the batch path refunds, this one never did.
    if (!ok) await refundFailedRerender(clipId);
  } catch (err) {
    // Anything thrown before/around renderOneClip (a failed source download,
    // for instance) would otherwise leave the clip stuck on "queued" forever
    // with the charge still standing. (This is the same "stuck forever" bug the
    // studio-insights branch fixed by rethrowing for a BullMQ retry — the newer
    // refund-and-fail path here supersedes it: the user is made whole rather
    // than retried against an already-expired source.)
    const { classifyAutoClipFailure } = await import("@/lib/autoclip-failure");
    const { category, userMessage } = classifyAutoClipFailure(err);
    logger.error("auto-clip", `rerender failed for clip ${clipId} [${category}]`, err);
    // Bookkeeping below must never mask the original failure. `.catch()` alone
    // is not enough: it guards a rejected promise, not a synchronous throw, so
    // each step is wrapped. (Caught in CI — a missing method threw a TypeError
    // that replaced the real error and made the true cause unreportable, which
    // is precisely the class of blindness this P0-3 work exists to remove.)
    // The reason goes on the CLIP. It used to go on the project, because Clip
    // had no failureReason column at the time — so one clip's failed re-render
    // put an error banner over a completed project full of good clips.
    try {
      await prisma.clip.update({ where: { id: clipId }, data: { status: "failed", failureReason: userMessage } });
    } catch (e) {
      logger.error("auto-clip", `could not mark clip ${clipId} failed`, e);
    }
    try {
      await refundFailedRerender(clipId);
    } catch (e) {
      logger.error("auto-clip", `could not refund failed re-render for clip ${clipId}`, e);
    }
    // P0-3 (billing): this path refunds AND used to rethrow a plain Error, so
    // the queue retried it (in-process MAX_RETRIES=2 → 3 attempts). Because
    // refundFailedRerender decrements rerenderCount, each retry recomputed a
    // LOWER `attempt` and therefore refunded a DIFFERENT, earlier refId — an
    // already-delivered re-render — handing the user net credits (the observed
    // 781 → 783). restoreSpend's per-refId idempotency cannot catch that,
    // because every retry targets a different key.
    //
    // Retrying is also pointless here: the refund has already made the user
    // whole and the clip is marked failed, which is exactly what this path's
    // own comment says it supersedes. NonRetryableError is honoured by both
    // drivers (in-process skips retry; the BullMQ driver maps it to
    // UnrecoverableError), while still throwing so the queue wrapper records
    // the run as failed rather than completed.
    throw new NonRetryableError(err instanceof Error ? err.message : String(err));
  } finally {
    try { if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath); } catch {}
    discardAudioSafeSource(videoPath);
    // A change the user made while this render ran (a second caption pick, a
    // speed change) was queued behind it rather than refused — render it now,
    // so the clip always ends on the newest settings. Never masks the result
    // of this render.
    try {
      const { runPendingRerender } = await import("@/lib/autoclip-rerender");
      await runPendingRerender({ userId: project.userId, projectId, clipId });
    } catch (e) {
      logger.error("auto-clip", `could not start the queued change for clip ${clipId}`, e);
    }
  }
}
