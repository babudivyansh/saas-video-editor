// Auto Edit — measuring the take before planning (PRD "Understand": audio
// check + colour). Done once per upload, cached with the transcript, so
// tweaks and "Try another template" reuse it.
//
//   audio  → how much voice clean-up the edit gets (denoise strength, de-clip)
//   colour → an automatic correction (exposure, contrast, white balance)
//            applied under the template's look, and the same correction pulls
//            each B-roll shot to the same target so cutaways match the A-roll.

import { NEUTRAL_ADJUST, type CleanVoice, type VideoAdjust } from "@/lib/editor/types";
import { averageStats, matchAdjust, type ColorStats } from "@/lib/editor/color-match";
import { logger } from "@/lib/logger";
import type { TakeVision } from "./vision";

export interface AudioCheck {
  noiseFloorDb: number | null;
  peakDb: number | null;
  rmsDb: number | null;
  /** Share of samples sitting at a near-0 dBFS peak. */
  clippedShare: number;
}

export interface TakeAnalysis {
  audio?: AudioCheck | null;
  colour?: ColorStats | null;
  /** The vision pass (vision.ts): shots, faces, screen/product boxes, lighting, who is who. */
  vision?: TakeVision | null;
  /** Speakers with a real share of the talk (from diarization). */
  speakers?: number;
}

/** A take mostly shot in bad light gets a firmer correction. */
export function correctionStrength(vision: TakeVision | null | undefined): number {
  const shots = vision?.shots ?? [];
  const total = shots.reduce((a, s) => a + (s.endSec - s.startSec), 0);
  if (total <= 0) return CORRECTION_STRENGTH;
  const bad = shots.filter((s) => s.lighting !== "ok").reduce((a, s) => a + (s.endSec - s.startSec), 0);
  return bad / total >= 0.5 ? 0.8 : CORRECTION_STRENGTH;
}

/** Above this noise floor the room is audible under the voice: denoise harder. */
export const NOISY_FLOOR_DB = -52;
/** Peaks this close to full scale, held this often, read as clipping. */
export const CLIP_PEAK_DB = -0.1;
export const CLIP_SHARE = 0.0002;

export function audioCheckFrom(s: { noiseFloorDb: number | null; peakDb: number | null; rmsDb: number | null; peakCount: number; samples: number }): AudioCheck {
  return {
    noiseFloorDb: s.noiseFloorDb,
    peakDb: s.peakDb,
    rmsDb: s.rmsDb,
    clippedShare: s.samples > 0 && s.peakDb !== null && s.peakDb > CLIP_PEAK_DB ? s.peakCount / s.samples : 0,
  };
}

/** Voice clean-up for the take: always light (EQ + gentle denoise), strong in a noisy room. */
export function voicePlan(audio: AudioCheck | null | undefined): CleanVoice {
  const strong = audio?.noiseFloorDb != null && audio.noiseFloorDb > NOISY_FLOOR_DB;
  const declip = (audio?.clippedShare ?? 0) > CLIP_SHARE;
  return { denoise: strong ? "strong" : "light", ...(declip ? { declip: true } : {}) };
}

/**
 * Where a corrected picture lands: mid exposure, a healthy tonal spread and a
 * neutral white balance. Saturation is never touched here — on a tinted take
 * most of the "saturation" IS the tint, and boosting it made a blue cast
 * bluer (first real test). The template's look decides how colourful it is.
 */
export function correctionTarget(src: ColorStats): ColorStats {
  return { y: 118, spread: Math.max(src.spread, 165), sat: src.sat, u: 128, v: 128 };
}

/** How far the correction goes (1 = all the way to the target). Kept partial so it never looks processed. */
export const CORRECTION_STRENGTH = 0.6;
/** Changes smaller than this are left out: a well-shot take stays as it was. */
const MIN_CHANGE = { brightness: 0.02, contrast: 0.03, saturation: 0.05, warmth: 0.1 };

/**
 * The furthest an automatic correction may push. Averages hide the bright parts:
 * a dark-ish take with a glowing sky was stretched until the clouds were solid
 * white and the captions unreadable. A take shot in bad light gets more room.
 */
const CORRECTION_LIMITS = { normal: { contrast: 1.12, brightness: 0.08 }, badLight: { contrast: 1.25, brightness: 0.18 } };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The automatic correction for a clip from its measured colour, or null when it needs none. */
export function correctionAdjust(src: ColorStats | null | undefined, strength = CORRECTION_STRENGTH): VideoAdjust | null {
  if (!src) return null;
  const target = correctionTarget(src);
  const full = matchAdjust(src, target);
  const k = clamp(strength, 0, 1);
  const limit = k > CORRECTION_STRENGTH ? CORRECTION_LIMITS.badLight : CORRECTION_LIMITS.normal;
  const contrast = clamp(1 + (full.contrast - 1) * k, 0.5, limit.contrast);
  // Contrast pivots on mid grey, so brightness is worked out for the contrast actually used.
  const y = src.y + (target.y - src.y) * k;
  const brightness = clamp((y - 128 - (src.y - 128) * contrast) / 255, -limit.brightness, limit.brightness);
  const out: VideoAdjust = {
    brightness: r2(brightness),
    contrast: r2(contrast),
    saturation: r2(1 + (full.saturation - 1) * k),
    // White balance is the riskiest guess (warm rooms, sunsets): a bit less again.
    warmth: r2(full.warmth * k * 0.75),
  };
  if (Math.abs(out.brightness) < MIN_CHANGE.brightness) out.brightness = 0;
  if (Math.abs(out.contrast - 1) < MIN_CHANGE.contrast) out.contrast = 1;
  if (Math.abs(out.saturation - 1) < MIN_CHANGE.saturation) out.saturation = 1;
  if (Math.abs(out.warmth) < MIN_CHANGE.warmth) out.warmth = 0;
  const neutral = out.brightness === 0 && out.contrast === 1 && out.saturation === 1 && out.warmth === 0;
  return neutral ? null : out;
}

/** Correction first, then the template's look on top — one fine-tune the editor can show and change. */
export function combineAdjust(fix: VideoAdjust | null | undefined, look: VideoAdjust | null | undefined): VideoAdjust {
  const base = look ?? NEUTRAL_ADJUST;
  if (!fix) return structuredClone(base);
  return {
    ...structuredClone(base),
    brightness: r2(clamp(fix.brightness + base.brightness, -0.3, 0.3)),
    contrast: r2(clamp(fix.contrast * base.contrast, 0.5, 1.5)),
    saturation: r2(clamp(fix.saturation * base.saturation, 0, 2)),
    warmth: r2(clamp(fix.warmth + base.warmth, -1, 1)),
  };
}

/** Measures a local source file. Each half fails on its own; a failed measurement just skips that fix. */
export async function analyzeSource(srcPath: string, durationSec: number): Promise<TakeAnalysis> {
  const { measureAudioLevels, measureColorStats } = await import("@/utils/ffmpeg-render");
  const span = Math.min(20, Math.max(1, durationSec * 0.8));
  const [audio, colour] = await Promise.all([
    measureAudioLevels(srcPath, 60_000).then(audioCheckFrom).catch((e) => {
      logger.warn("auto-edit", `audio check skipped: ${e instanceof Error ? e.message : e}`);
      return null;
    }),
    measureColorStats(srcPath, { startSec: durationSec * 0.1, durationSec: span }, 60_000).then(averageStats).catch((e) => {
      logger.warn("auto-edit", `colour measurement skipped: ${e instanceof Error ? e.message : e}`);
      return null;
    }),
  ]);
  return { audio, colour };
}

/** Colour of one B-roll shot (a URL or path); null on failure. */
export async function measureClipColour(input: string): Promise<ColorStats | null> {
  const { measureColorStats } = await import("@/utils/ffmpeg-render");
  return measureColorStats(input, { startSec: 0, durationSec: 4 }, 30_000).then(averageStats).catch(() => null);
}
