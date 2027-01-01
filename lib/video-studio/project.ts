import { getVideoModel, type VideoAspect } from "@/lib/models/videoModels";
import { tierAtLeast, type TierId } from "@/lib/plans/tiers";
import { checkClipSettings, type ClipSettings } from "@/lib/video-studio/settings";
import { priceClip, type ClipPrice } from "@/lib/video-studio/pricing";

// 30 and 45-second videos: what one may contain, checked the same way in the
// page and on the server. Client-safe.
//
//   joined      short scenes, made one by one and joined on our servers
//   continuous  one model makes the full length without a cut

export const LONG_SECONDS = [30, 45] as const;
/** Scenes come in 5-second steps, so any list can be made to fit 30 or 45. */
export const SCENE_SECONDS = [5, 10, 15] as const;
export const MAX_SCENE_PROMPT = 600;
export const MAX_IDEA = 2000;

export type LongWay = "joined" | "continuous";
export const LONG_MODELS: Record<LongWay, readonly string[]> = {
  joined: ["grok-imagine-1.5-lite", "minimax-h3-max-turbo"],
  continuous: ["kling-4.5-preview", "muse-video-2"],
};
export const WAY_TIER: Record<LongWay, TierId> = { joined: "creator", continuous: "pro" };

export interface LongSettings {
  idea: string;
  way: LongWay;
  modelId: string;
  quality: ClipSettings["quality"];
  aspect: VideoAspect;
  sound: boolean;
  /** Start each AI scene from the last picture of the AI scene before it. */
  chain: boolean;
}

export interface Scene {
  id: string;
  seconds: number;
  prompt: string;
  /** The user's own photo or clip for this scene; null means AI makes it. */
  assetId: string | null;
  /** News: a plain colour card with `prompt` written on it. Free. */
  plain?: true;
}

export const isAiScene = (s: Pick<Scene, "assetId" | "plain">) => !s.assetId && !s.plain;
export const MAX_CARD_TEXT = 120;

type Refusal = { ok: false; error: string; requiredTier?: TierId };
const bad = (error: string, requiredTier?: TierId): Refusal => ({ ok: false, error, requiredTier });

/** The models that can make this length in one shot. */
export const continuousModels = (seconds: number) => LONG_MODELS.continuous.filter((id) => getVideoModel(id)!.maxSeconds >= seconds);

export function checkLongSettings(raw: Record<string, unknown>, tier: TierId): { ok: true; settings: LongSettings; targetSeconds: number } | Refusal {
  const way: LongWay = raw.way === "continuous" ? "continuous" : "joined";
  if (!tierAtLeast(tier, WAY_TIER[way])) return bad(way === "joined" ? "Long videos aren't on your plan." : "One continuous shot isn't on your plan.", WAY_TIER[way]);
  const targetSeconds = Number(raw.targetSeconds);
  if (!LONG_SECONDS.some((s) => s === targetSeconds)) return bad("Choose 30 or 45 seconds.");
  const modelId = String(raw.modelId ?? "");
  if (!LONG_MODELS[way].includes(modelId)) return bad("Choose a model that makes long videos.");
  const model = getVideoModel(modelId)!;
  if (way === "continuous" && model.maxSeconds < targetSeconds) return bad(`${model.displayName} makes up to ${model.maxSeconds} seconds in one shot.`);
  const idea = typeof raw.idea === "string" ? raw.idea.trim() : "";
  if (!idea) return bad("Describe your video first.");
  if (idea.length > MAX_IDEA) return bad(`Keep the description under ${MAX_IDEA} characters.`);
  const clip = checkClipSettings({ modelId, prompt: idea, seconds: way === "joined" ? SCENE_SECONDS[0] : targetSeconds, quality: raw.quality, aspect: raw.aspect, sound: raw.sound }, tier);
  if (!clip.ok) return bad(clip.error, clip.requiredTier);
  return { ok: true, targetSeconds, settings: { idea, way, modelId, quality: clip.settings.quality, aspect: clip.settings.aspect!, sound: clip.settings.sound, chain: way === "joined" && raw.chain === true } };
}

/** `complete`: ready to make, so the lengths must add up and no prompt may be empty. */
export function checkScenes(raw: unknown, settings: LongSettings, targetSeconds: number, complete: boolean): { ok: true; scenes: Scene[] } | Refusal {
  if (!Array.isArray(raw) || !raw.length) return bad("Add at least one scene.");
  if (raw.length > targetSeconds / SCENE_SECONDS[0]) return bad(`A ${targetSeconds}-second video has up to ${targetSeconds / SCENE_SECONDS[0]} scenes.`);
  const scenes: Scene[] = [];
  for (const [i, r] of (raw as Record<string, unknown>[]).entries()) {
    const id = typeof r?.id === "string" && /^[\w-]{1,40}$/.test(r.id) ? r.id : null;
    if (!id || scenes.some((s) => s.id === id)) return bad("The scene list is damaged. Reload the page.");
    const seconds = Number(r.seconds);
    const allowed = settings.way === "continuous" ? [targetSeconds] : SCENE_SECONDS;
    if (!allowed.some((s) => s === seconds)) return bad(`Scene ${i + 1} can be ${allowed.join(", ")} seconds.`);
    const prompt = typeof r.prompt === "string" ? r.prompt.trim() : "";
    const max = settings.way === "continuous" ? MAX_IDEA : MAX_SCENE_PROMPT;
    if (prompt.length > max) return bad(`Keep scene ${i + 1} under ${max} characters.`);
    const assetId = settings.way === "joined" && typeof r.assetId === "string" && r.assetId ? r.assetId : null;
    const plain = !assetId && r.plain === true;
    if (plain && prompt.length > MAX_CARD_TEXT) return bad(`Keep the words on card ${i + 1} under ${MAX_CARD_TEXT} characters.`);
    if (complete && !prompt && !assetId && !plain) return bad(`Describe scene ${i + 1}, or add your own photo or clip.`);
    scenes.push({ id, seconds, prompt, assetId, ...(plain ? { plain } : {}) });
  }
  const total = totalSeconds(scenes);
  if (complete && total !== targetSeconds) return bad(`The scenes add up to ${total} seconds. Make them ${targetSeconds}.`);
  return { ok: true, scenes };
}

export const totalSeconds = (scenes: readonly { seconds: number }[]) => scenes.reduce((n, s) => n + s.seconds, 0);

/** The AI scene this one continues from, if scenes are matched and it has one. */
export function chainedFrom(scenes: readonly Scene[], index: number, chain: boolean): Scene | null {
  const before = index > 0 ? scenes[index - 1] : null;
  return chain && before && isAiScene(before) && isAiScene(scenes[index]) ? before : null;
}

export function sceneSettings(s: LongSettings, scene: Scene): ClipSettings {
  return { modelId: s.modelId, prompt: scene.prompt, seconds: scene.seconds, quality: s.quality, aspect: s.aspect, sound: s.sound, startAssetId: null, endAssetId: null };
}

/** One AI scene's price; the user's own photo or clip, or a plain card, is free. */
export function priceScene(s: LongSettings, scenes: readonly Scene[], index: number, headlineCredits?: number): ClipPrice {
  const scene = scenes[index];
  if (!isAiScene(scene)) return { credits: 0, costUsd: 0 };
  return priceClip({ modelId: s.modelId, quality: s.quality, seconds: scene.seconds, images: chainedFrom(scenes, index, s.chain) ? 1 : 0 }, headlineCredits)!;
}

/** Nudge a written list of lengths, one 5-second step at a time, until it adds up. */
export function fitSeconds(lengths: readonly number[], target: number): number[] {
  const out = lengths.slice(0, target / 5).map((n) => Math.min(15, Math.max(5, Math.round(n / 5) * 5 || 5)));
  if (!out.length) out.push(15);
  for (let total = out.reduce((a, b) => a + b, 0); total !== target; total = out.reduce((a, b) => a + b, 0)) {
    if (total > target) out[out.lastIndexOf(Math.max(...out))] -= 5;
    else if (Math.min(...out) < 15) out[out.indexOf(Math.min(...out))] += 5;
    else out.push(5);
  }
  return out;
}

/** Output size for a shape and quality: the short side is the quality's number. */
export function frameSize(aspect: VideoAspect, quality: string): { w: number; h: number } {
  const short = parseInt(quality, 10) || 720;
  const [a, b] = aspect.split(":").map(Number);
  const long = Math.round((short * Math.max(a, b)) / Math.min(a, b) / 2) * 2;
  return a >= b ? { w: long, h: short } : { w: short, h: long };
}
