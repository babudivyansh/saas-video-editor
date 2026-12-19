// AutoClip pricing: the shape, the defaults, and the pure cost arithmetic.
//
// Leaf module — no prisma, no ffmpeg, no side effects — so the CREATE PAGE can
// price a run in the browser using exactly the same function the server charges
// with. That matters now that the review step is gone: the price quoted next to
// the Generate button is the last thing a user sees before being charged, and
// a second, independently-maintained copy of the formula on the client is how
// those two silently drift apart.
//
// These lived in lib/autoclip-pipeline.ts, which imports prisma, the ffmpeg
// wrapper, S3, Gemini and the face-detection stack. getAutoClipPricing() (the
// Config-table read) stays there; only the pure parts moved. That file
// re-exports everything here, so every existing import site is unchanged.

// 2026-07 audit repricing. Charge model:
//   analyze:  analysisPerHalfHour × ceil(sourceMin/30), charged when the pick
//             job starts (deters "scan everything, render nothing"), then
//             CREDITED against the run charge — net zero for a run that renders.
//   run:      perClip × clips + perTwoMinutes × ceil(totalMin/2)
//             − analysis already paid (floored at 0).
//   rerender: first re-render of each clip free, then `rerender` each.
export interface AutoClipPricing {
  perClip: number;
  perTwoMinutes: number;
  analysisPerHalfHour: number;
  rerender: number;
  /** Per MINUTE of dubbed clip — see computeDubCost in lib/autoclip-dub.ts. */
  dubPerMinute: number;
}

// Since the Clip Minutes switch (2026-09-26) a run is billed in minutes
// (lib/autoclip-minutes.ts), so perClip / perTwoMinutes / analysisPerHalfHour
// no longer price anything — they stay in the shape only so a stored admin
// Config row keeps parsing until Stage 4 removes them from the admin form.
// Re-renders are free, under a daily fair-use cap (lib/autoclip-rerender.ts).
export const AUTOCLIP_PRICING_DEFAULTS: AutoClipPricing = {
  perClip: 1, perTwoMinutes: 1, analysisPerHalfHour: 1, rerender: 0,
  // ElevenLabs Dubbing API: $0.50 per source minute without a watermark
  // (elevenlabs.io/pricing/api, checked 2026-09-26). The old 2 cr/min billed
  // ~$0.16 against that — 0.3x, a loss on every dub. ceil(0.50*3/0.0784) = 20.
  dubPerMinute: 20,
};

export function computeCreditCost(clipCount: number, totalDurationSec: number, pricing: AutoClipPricing): number {
  const twoMinuteBlocks = Math.ceil(totalDurationSec / 120);
  return clipCount * pricing.perClip + twoMinuteBlocks * pricing.perTwoMinutes;
}

export const analysisRefId = (projectId: string) => `auto-clip-analysis:${projectId}`;

/**
 * The lowest value each price may take. perClip/perTwoMinutes/dubPerMinute
 * are what a run or a dub actually costs, so 0 would make them free — a
 * misclick in admin, not a promotion (a promo belongs in a coupon, not the
 * base price). A free first re-render and a zero analysis advance are real
 * product choices, so those two may be 0.
 */
export const AUTOCLIP_PRICE_FLOORS: Record<keyof AutoClipPricing, number> = {
  perClip: 1, perTwoMinutes: 1, analysisPerHalfHour: 0, rerender: 0, dubPerMinute: 1,
};

/**
 * Reads the stored `autoclip_pricing` Config row field by field. A field that
 * is missing, not an integer, or below its floor falls back to its default
 * rather than being trusted: this used to be a bare spread of the parsed JSON,
 * so a `null` or a string stored in the row priced every run at zero.
 */
export function parseAutoClipPricing(raw: unknown): AutoClipPricing {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...AUTOCLIP_PRICING_DEFAULTS };
  for (const key of Object.keys(AUTOCLIP_PRICING_DEFAULTS) as (keyof AutoClipPricing)[]) {
    const v = src[key];
    if (typeof v === "number" && Number.isInteger(v) && v >= AUTOCLIP_PRICE_FLOORS[key]) out[key] = v;
  }
  return out;
}

/**
 * Clip Minutes a source of `durationSec` bills: whole minutes, rounded UP,
 * never below 1 (2026-09-26 pricing plan — a run costs 1 minute per source
 * minute, however many clips it yields). Shared by the server charge
 * (lib/autoclip-minutes.ts) and the create page's quote.
 */
export function billableSourceMinutes(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  return Math.max(1, Math.ceil(durationSec / 60));
}

/** Seconds of video one Clip Minute captions in the editor. */
export const CAPTION_SECONDS_PER_MINUTE = 120;

/**
 * Clip Minutes the editor's auto-captions bill: 1 per 2 minutes of video,
 * rounded up, never below 1 (2026-10-30). Captioning is speech-to-text only —
 * about a third of an AutoClip minute's cost — so it bills at half the rate.
 */
export function billableCaptionMinutes(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  return Math.max(1, Math.ceil(durationSec / CAPTION_SECONDS_PER_MINUTE));
}

/**
 * A clip dub's price: per started minute of clip, at the admin-set rate
 * (lib/autoclip-dub.ts explains the rate). Here, with no server imports, so
 * Clipiro AI can quote it without loading the dub queue.
 */
export function computeDubCost(durationSec: number, dubPerMinute: number): number {
  // Always at least one minute's worth: a 4-second dub still spins up a full
  // ElevenLabs job.
  return Math.max(1, Math.ceil(Math.max(durationSec, 0) / 60) * dubPerMinute);
}
