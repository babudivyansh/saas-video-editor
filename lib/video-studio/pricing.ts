import { REVENUE_FLOOR_USD_PER_CREDIT, type TierId } from "@/lib/plans/tiers";
import { VIDEO_MODELS, getVideoModel, getVideoQuality, DEFAULT_VIDEO_MODEL_ID } from "@/lib/models/videoModels";

// The one price calculation for Video Studio. The page shows what this
// returns and the server charges what this returns, so they can't disagree.
//
// Rounded up once per clip, not per second: the old video generator rounded
// each second, which made a 5-second Grok clip 10 credits instead of 6.

export const VIDEO_STUDIO_MARGIN = 3;
/** The clip a model's headline (and admin-editable) price describes. */
export const HEADLINE_SECONDS = 5;

export const MAX_CLIPS_PER_REQUEST = 4;
/** Clips one account may have running on the provider at once; the rest wait. */
export const RUNNING_CLIPS_BY_TIER: Record<TierId, number> = { free: 1, creator: 2, pro: 4, studio: 6 };

export function creditsForCost(costUsd: number): number {
  // Cents-level float noise (0.03 * 5 = 0.15000000000000002) must not add a credit.
  return Math.max(1, Math.ceil(Number(((costUsd * VIDEO_STUDIO_MARGIN) / REVENUE_FLOOR_USD_PER_CREDIT).toFixed(6))));
}

export interface ClipPriceInput {
  modelId: string;
  quality?: string;
  seconds: number;
  /** Start and end images sent with the clip. */
  images?: number;
}

export interface ClipPrice { credits: number; costUsd: number }

/** What one clip costs, or null for a model or quality that doesn't exist.
 *  `headlineCredits` is an admin's price for the headline clip; every other
 *  length and quality of that model moves in proportion. */
export function priceClip(input: ClipPriceInput, headlineCredits?: number): ClipPrice | null {
  const model = getVideoModel(input.modelId);
  const quality = model && getVideoQuality(model, input.quality);
  if (!model || !quality) return null;
  const costUsd = Number((quality.usdPerSecond * input.seconds + (model.usdPerImage ?? 0) * (input.images ?? 0)).toFixed(6));
  return { costUsd, credits: scaled(creditsForCost(costUsd), model.id, headlineCredits) };
}

/** Turning a cheap draft into 1080p: a second, separate charge. */
export function priceFinish(modelId: string, seconds: number, headlineCredits?: number): ClipPrice | null {
  const finish = getVideoModel(modelId)?.draftFinish;
  if (!finish) return null;
  const costUsd = Number((finish.usdPerSecond * seconds).toFixed(6));
  return { costUsd, credits: scaled(creditsForCost(costUsd), modelId, headlineCredits) };
}

/** The registry price of a model's 5-second clip at its default quality. */
export function headlineCredits(modelId: string): number {
  return priceClip({ modelId, seconds: HEADLINE_SECONDS })?.credits ?? 0;
}

function scaled(credits: number, modelId: string, override: number | undefined): number {
  if (override == null || !Number.isFinite(override) || override <= 0) return credits;
  const base = priceClip({ modelId, seconds: HEADLINE_SECONDS })!.credits;
  return Math.max(1, Math.ceil(Number(((credits * override) / base).toFixed(6))));
}

export const VIDEO_STUDIO_STARTING_CREDITS = headlineCredits(DEFAULT_VIDEO_MODEL_ID);
export const VIDEO_STUDIO_STARTING_COST_USD = priceClip({ modelId: DEFAULT_VIDEO_MODEL_ID, seconds: HEADLINE_SECONDS })!.costUsd;
export const VIDEO_STUDIO_MODEL_COUNT = VIDEO_MODELS.length;
