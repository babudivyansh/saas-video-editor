// Prices and limits for the editor's AI video tools (editor Phase 7). Pure and
// client-safe, so the inspector can quote the exact number the route charges.
//
// Credits are priced at about 3x provider cost against the $0.0784 net floor
// of one credit (the same basis as lib/subtitle-remover-pricing.ts). The tools
// that reuse another product's price (subtitle removal, dubbing, Gemini
// images) charge that product's own formula, not one from here.
//
//   upscale        fal-ai/seedvr/upscale/video: $0.001 per output megapixel
//                  (width x height x frames). 1080p at 30 fps = $0.062/s.
//   bg removal     veed/video-background-removal (edge refine on): $0.0225
//                  per 30 frames, so $0.0225/s at 30 fps.
//   B-roll         one fal image (FLUX schnell class, <$0.01) + our ffmpeg move.
//   smart reframe  face detection on our own CPU, Gemini frames as fallback.
//
// VERIFY-BEFORE-SHIP: the fal rates are from fal's model pages (2026-12-02),
// not yet from an invoice. Upscale and background removal stay Pro+ until
// they are, the same mitigation subtitle-remover and face-swap use.

export const USD_PER_CREDIT_FLOOR = 0.0784;
const MARKUP = 3;

const creditsFor = (usd: number, min: number) => Math.max(min, Math.ceil((usd * MARKUP) / USD_PER_CREDIT_FLOOR));

export const UPSCALE_TARGETS = ["1080p", "1440p", "2160p"] as const;
export type UpscaleTarget = (typeof UPSCALE_TARGETS)[number];
/** Short side of each target. */
export const UPSCALE_SHORT_SIDE: Record<UpscaleTarget, number> = { "1080p": 1080, "1440p": 1440, "2160p": 2160 };
export const UPSCALE_MAX_SEC = 30;
export const UPSCALE_USD_PER_MP = 0.001;

/** Output size for a source of srcW x srcH upscaled to `target` (short side), keeping its shape. */
export function upscaleOutputSize(srcW: number, srcH: number, target: UpscaleTarget): { w: number; h: number } {
  const short = UPSCALE_SHORT_SIDE[target];
  const k = short / Math.max(1, Math.min(srcW, srcH));
  return { w: Math.round(srcW * k), h: Math.round(srcH * k) };
}

export function upscaleCostUsd(srcW: number, srcH: number, durationSec: number, fps: number, target: UpscaleTarget): number {
  const { w, h } = upscaleOutputSize(srcW, srcH, target);
  return ((w * h) / 1e6) * Math.max(1, Math.round(durationSec * fps)) * UPSCALE_USD_PER_MP;
}

export function upscaleCredits(srcW: number, srcH: number, durationSec: number, fps: number, target: UpscaleTarget): number {
  return creditsFor(upscaleCostUsd(srcW, srcH, durationSec, fps, target), 2);
}

export const BG_REMOVAL_MAX_SEC = 60;
export const BG_REMOVAL_USD_PER_30_FRAMES = 0.0225;

export function bgRemovalCostUsd(durationSec: number, fps: number): number {
  return Math.ceil(Math.max(1, Math.round(durationSec * fps)) / 30) * BG_REMOVAL_USD_PER_30_FRAMES;
}

export function bgRemovalCredits(durationSec: number, fps: number): number {
  return creditsFor(bgRemovalCostUsd(durationSec, fps), 2);
}

/** A generated B-roll still with a camera move. */
export const BROLL_CREDITS = 1;
export const BROLL_MIN_SEC = 1.5;
export const BROLL_MAX_SEC = 5;

/** Smart reframe on one clip: face detection is local, Gemini frames are the fallback. */
export const REFRAME_CREDITS = 1;
export const REFRAME_MAX_SEC = 10 * 60;

/** Dubbing: the clip's own range, billed like AutoClip clip dubs (per started minute). */
export const DUB_MAX_SEC = 10 * 60;
