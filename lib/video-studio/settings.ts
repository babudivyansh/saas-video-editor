import { getVideoModel, getVideoQuality, type VideoAspect, type VideoModelEntry, type VideoQuality } from "@/lib/models/videoModels";
import { lowestTier, tierAtLeast, type TierId } from "@/lib/plans/tiers";

// A clip's settings: what a user may ask for, checked the same way in the page
// and on the server. Client-safe.

export const MAX_PROMPT_CHARS = 2000;

export interface ClipSettings {
  modelId: string;
  prompt: string;
  seconds: number;
  quality: VideoQuality["id"];
  /** null when the start image decides the shape. */
  aspect: VideoAspect | null;
  sound: boolean;
  startAssetId: string | null;
  endAssetId: string | null;
}

export type SettingsCheck =
  | { ok: true; settings: ClipSettings; model: VideoModelEntry; quality: VideoQuality }
  | { ok: false; error: string; requiredTier?: TierId };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Longest clip this model makes with these images. */
export function maxSecondsFor(model: VideoModelEntry, hasEndImage: boolean): number {
  return hasEndImage ? (model.maxSecondsWithEndImage ?? model.maxSeconds) : model.maxSeconds;
}

export function checkClipSettings(raw: Record<string, unknown>, tier: TierId): SettingsCheck {
  const model = getVideoModel(String(raw.modelId ?? ""));
  if (!model) return { ok: false, error: "Choose a video model." };
  const needs = lowestTier(model.allowedTiers);
  if (!tierAtLeast(tier, needs)) return { ok: false, error: `${model.displayName} isn't on your plan.`, requiredTier: needs };

  const quality = getVideoQuality(model, str(raw.quality) ?? undefined);
  if (!quality) return { ok: false, error: `${model.displayName} doesn't offer that quality.` };
  if (quality.minTier && !tierAtLeast(tier, quality.minTier)) return { ok: false, error: `${quality.label} isn't on your plan.`, requiredTier: quality.minTier };

  const prompt = str(raw.prompt) ?? "";
  if (!prompt) return { ok: false, error: "Describe your video first." };
  if (prompt.length > MAX_PROMPT_CHARS) return { ok: false, error: `Keep the description under ${MAX_PROMPT_CHARS} characters.` };

  const startAssetId = str(raw.startAssetId);
  const endAssetId = str(raw.endAssetId);
  if (endAssetId && !model.endImage) return { ok: false, error: `${model.displayName} doesn't take an end image.` };
  if (endAssetId && !startAssetId) return { ok: false, error: "Add a start image before an end image." };

  const seconds = Number(raw.seconds);
  const max = maxSecondsFor(model, !!endAssetId);
  if (!Number.isInteger(seconds) || seconds < model.minSeconds || seconds > max) {
    return { ok: false, error: `${model.displayName} makes clips of ${model.minSeconds} to ${max} seconds${endAssetId && max < model.maxSeconds ? " with an end image" : ""}.` };
  }

  let aspect: VideoAspect | null = null;
  if (!(startAssetId && model.imageSetsShape)) {
    aspect = model.aspects.find((a) => a === (str(raw.aspect) ?? "9:16")) ?? null;
    if (!aspect) return { ok: false, error: `${model.displayName} doesn't make that shape.` };
  }

  return {
    ok: true, model, quality,
    settings: { modelId: model.id, prompt, seconds, quality: quality.id, aspect, sound: model.audioKey ? raw.sound !== false : model.soundNote != null, startAssetId, endAssetId },
  };
}

/** The provider request for a clip: endpoint and exact input. */
export function buildProviderRequest(s: ClipSettings, images: { startUrl?: string; endUrl?: string } = {}): { endpoint: string; input: Record<string, unknown> } {
  const model = getVideoModel(s.modelId);
  const quality = model && getVideoQuality(model, s.quality);
  if (!model || !quality) throw new Error(`unknown video model or quality: ${s.modelId} ${s.quality}`);
  const withImage = !!images.startUrl;
  const input: Record<string, unknown> = { prompt: s.prompt, duration: s.seconds, resolution: quality.providerValue };
  if (s.aspect && !(withImage && model.imageSetsShape)) input.aspect_ratio = s.aspect;
  if (model.audioKey) input[model.audioKey] = s.sound;
  if (model.safetyChecker) input.enable_safety_checker = true;
  if (withImage) input[model.startImageKey] = images.startUrl;
  if (withImage && model.endImage && images.endUrl) input.end_image_url = images.endUrl;
  return { endpoint: withImage ? model.imageEndpoint : model.textEndpoint, input };
}
