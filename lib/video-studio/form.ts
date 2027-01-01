import { VIDEO_MODELS, getVideoModel, getVideoQuality, DEFAULT_VIDEO_MODEL_ID, type VideoAspect, type VideoModelEntry, type VideoQuality } from "@/lib/models/videoModels";
import { lowestTier, tierAtLeast, type TierId } from "@/lib/plans/tiers";
import { maxSecondsFor } from "@/lib/video-studio/settings";
import { priceClip } from "@/lib/video-studio/pricing";

// The page's form rules, apart from React so they can be tested: what carries
// over when the model changes, and which cheaper model to suggest.

export const CLIP_LENGTHS = [5, 10, 15] as const;

export interface FormImage { id: string; url: string; name: string }
export interface StudioForm {
  modelId: string;
  prompt: string;
  seconds: number;
  aspect: VideoAspect;
  quality: VideoQuality["id"];
  sound: boolean;
  count: number;
  start: FormImage | null;
  end: FormImage | null;
}

export const DEFAULT_FORM: StudioForm = {
  modelId: DEFAULT_VIDEO_MODEL_ID, prompt: "", seconds: 5, aspect: "9:16", quality: getVideoModel(DEFAULT_VIDEO_MODEL_ID)!.defaultQuality,
  sound: true, count: 1, start: null, end: null,
};

export const modelTier = (m: VideoModelEntry): TierId => lowestTier(m.allowedTiers);
export const canUseModel = (m: VideoModelEntry, tier: TierId) => tierAtLeast(tier, modelTier(m));
export const canUseQuality = (q: VideoQuality, tier: TierId) => !q.minTier || tierAtLeast(tier, q.minTier);

/**
 * Make a form fit its model, and say what had to change. Used on a model
 * switch, when an end image is added, and when old settings are run again.
 */
export function fitForm(form: StudioForm, tier: TierId): { form: StudioForm; changes: string[] } {
  const model = getVideoModel(form.modelId) ?? getVideoModel(DEFAULT_VIDEO_MODEL_ID)!;
  const next = { ...form, modelId: model.id };
  const changes: string[] = [];

  if (next.end && (!model.endImage || !next.start)) {
    next.end = null;
    changes.push(model.endImage ? "the end image was removed" : `${model.displayName} doesn't take an end image, so it was removed`);
  }
  const q = model.qualities.find((x) => x.id === next.quality);
  if (!q || !canUseQuality(q, tier)) {
    next.quality = model.defaultQuality;
    changes.push(`quality is now ${getVideoQuality(model, next.quality)!.label}`);
  }
  if (!model.aspects.includes(next.aspect)) {
    next.aspect = model.aspects[0];
    changes.push(`shape is now ${next.aspect}`);
  }
  const max = maxSecondsFor(model, !!next.end);
  if (next.seconds > max || next.seconds < model.minSeconds) {
    next.seconds = [...CLIP_LENGTHS].reverse().find((s) => s <= max) ?? CLIP_LENGTHS[0];
    changes.push(`length is now ${next.seconds} seconds`);
  }
  return { form: next, changes };
}

/** "Shape is now 9:16, and length is now 10 seconds." */
export function changesText(changes: string[]): string | null {
  if (!changes.length) return null;
  const text = changes.length === 1 ? changes[0] : `${changes.slice(0, -1).join(", ")} and ${changes[changes.length - 1]}`;
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export type Prices = Record<string, number | undefined>;

export function formPrice(form: StudioForm, prices: Prices = {}) {
  const images = (form.start ? 1 : 0) + (form.end ? 1 : 0);
  return priceClip({ modelId: form.modelId, quality: form.quality, seconds: form.seconds, images }, prices[form.modelId])!;
}

/** The dearest model and quality the balance covers for this same clip, if any. */
export function cheaperOption(form: StudioForm, tier: TierId, balance: number, prices: Prices = {}, unavailable: readonly string[] = []): { modelId: string; quality: VideoQuality["id"]; label: string; credits: number } | null {
  const images = (form.start ? 1 : 0) + (form.end ? 1 : 0);
  const options = VIDEO_MODELS.filter((m) => canUseModel(m, tier) && !unavailable.includes(m.id) && form.seconds >= m.minSeconds && form.seconds <= maxSecondsFor(m, !!form.end) && (!form.end || m.endImage))
    .flatMap((m) => m.qualities.filter((q) => canUseQuality(q, tier)).map((q) => ({
      modelId: m.id, quality: q.id, label: `${m.displayName} at ${q.label}`,
      credits: priceClip({ modelId: m.id, quality: q.id, seconds: form.seconds, images }, prices[m.id])!.credits * form.count,
    })))
    .filter((o) => o.credits <= balance);
  return options.sort((a, b) => b.credits - a.credits)[0] ?? null;
}
