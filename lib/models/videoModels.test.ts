import { describe, expect, it } from "vitest";
import { VIDEO_MODELS, getVideoModel, DEFAULT_VIDEO_MODEL_ID } from "./videoModels";
import { priceClip, priceFinish, creditsForCost, headlineCredits, VIDEO_STUDIO_MARGIN } from "@/lib/video-studio/pricing";
import { buildProviderRequest, checkClipSettings } from "@/lib/video-studio/settings";
import { screenVideoPrompt } from "@/lib/video-studio/policy";
import { REVENUE_FLOOR_USD_PER_CREDIT } from "@/lib/plans/tiers";

// fal's published schemas, read 2027-01-01. If fal changes one, re-read it and
// update both sides; a wrong value is a refused (or dearer) clip.
const SCHEMA: Record<string, { duration: [number, number]; resolutions: string[]; aspects: string[] }> = {
  "grok-imagine-1.5-lite": { duration: [1, 15], resolutions: ["480p", "720p", "1080p"], aspects: ["16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16", "21:9", "5:2"] },
  "minimax-h3-max-turbo": { duration: [0.92, 15], resolutions: ["480P", "768P", "1080P"], aspects: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] },
  "kling-4.5-preview": { duration: [3, 45], resolutions: ["480p", "1080p"], aspects: ["auto", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] },
  "gemini-omni-flash-1.2": { duration: [3, 15], resolutions: ["360p", "720p", "1080p", "4k"], aspects: ["16:9", "9:16"] },
  "muse-video-2": { duration: [4, 30], resolutions: ["720p"], aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] },
  "happy-wan": { duration: [2, 45], resolutions: ["480p", "720p", "1080p"], aspects: ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] },
};

describe("video models match the provider's schema", () => {
  it("covers every model", () => expect(VIDEO_MODELS.map((m) => m.id).sort()).toEqual(Object.keys(SCHEMA).sort()));
  for (const m of VIDEO_MODELS) {
    it(m.id, () => {
      const s = SCHEMA[m.id];
      expect(m.minSeconds).toBeGreaterThanOrEqual(s.duration[0]);
      expect(m.maxSeconds).toBeLessThanOrEqual(s.duration[1]);
      for (const q of m.qualities) expect(s.resolutions).toContain(q.providerValue);
      for (const a of m.aspects) expect(s.aspects).toContain(a);
      expect(m.qualities.map((q) => q.id)).toContain(m.defaultQuality);
    });
  }
});

describe("pricing", () => {
  it("bills at least three times cost, and no more than rounding needs, for every model, quality and length", () => {
    for (const m of VIDEO_MODELS) for (const q of m.qualities) for (let s = m.minSeconds; s <= m.maxSeconds; s++) {
      const p = priceClip({ modelId: m.id, quality: q.id, seconds: s, images: 1 })!;
      const exact = (p.costUsd * VIDEO_STUDIO_MARGIN) / REVENUE_FLOOR_USD_PER_CREDIT;
      expect(p.credits).toBeGreaterThanOrEqual(exact - 1e-5);
      expect(p.credits).toBeLessThan(Math.max(1, exact) + 1);
    }
  });
  it("matches the approved 5-second prices", () => {
    expect(Object.fromEntries(VIDEO_MODELS.map((m) => [m.id, headlineCredits(m.id)]))).toEqual({
      "grok-imagine-1.5-lite": 6, "minimax-h3-max-turbo": 8, "kling-4.5-preview": 13, "gemini-omni-flash-1.2": 16, "muse-video-2": 16, "happy-wan": 20,
    });
    expect(priceFinish("kling-4.5-preview", 5)!.credits).toBe(48);
    expect(priceClip({ modelId: DEFAULT_VIDEO_MODEL_ID, seconds: 5, images: 1 })!.credits).toBe(7);
  });
  it("scales every length with an admin's 5-second price", () => {
    expect(priceClip({ modelId: DEFAULT_VIDEO_MODEL_ID, seconds: 5 }, 12)!.credits).toBe(12);
    expect(priceClip({ modelId: DEFAULT_VIDEO_MODEL_ID, seconds: 10 }, 12)!.credits).toBe(24);
    expect(priceClip({ modelId: DEFAULT_VIDEO_MODEL_ID, seconds: 5 }, 0)!.credits).toBe(6);
  });
  it("refuses unknown models and never charges nothing", () => {
    expect(priceClip({ modelId: "seedance", seconds: 5 })).toBeNull();
    expect(priceFinish("happy-wan", 5)).toBeNull();
    expect(creditsForCost(0.0001)).toBe(1);
  });
});

const base = { modelId: DEFAULT_VIDEO_MODEL_ID, prompt: "A cat surfing", seconds: 5 };
describe("settings", () => {
  const error = (raw: object, tier: "free" | "creator" | "pro" = "pro") => { const r = checkClipSettings({ ...base, ...raw }, tier); return r.ok ? null : r; };
  it("accepts a plain request and fills in the defaults", () => {
    const r = checkClipSettings(base, "free");
    expect(r.ok && r.settings).toEqual({ ...base, quality: "720p", aspect: "9:16", sound: true, startAssetId: null, endAssetId: null });
  });
  it("gates models and qualities by plan", () => {
    expect(error({ modelId: "kling-4.5-preview" }, "creator")?.requiredTier).toBe("pro");
    expect(error({ modelId: "muse-video-2" }, "free")?.requiredTier).toBe("creator");
    expect(error({ modelId: "minimax-h3-max-turbo", quality: "1080p" }, "creator")?.requiredTier).toBe("pro");
  });
  it("refuses what a model can't do", () => {
    for (const raw of [{ seconds: 16 }, { seconds: 0 }, { seconds: 5.5 }, { seconds: "x" }, { quality: "4k" }, { aspect: "7:3" }, { prompt: "  " }, { prompt: "a".repeat(2001) }, { startAssetId: "a", endAssetId: "b" }, { modelId: "happy-wan", endAssetId: "b" }, { modelId: "gemini-omni-flash-1.2", aspect: "1:1" }])
      expect(error(raw), JSON.stringify(raw).slice(0, 60)).not.toBeNull();
    expect(error({ modelId: "gemini-omni-flash-1.2", seconds: 12, startAssetId: "a", endAssetId: "b" })?.error).toContain("3 to 10 seconds with an end image");
  });
});

describe("provider request", () => {
  const build = (raw: object, images = {}) => { const r = checkClipSettings({ ...base, ...raw }, "studio"); if (!r.ok) throw new Error(r.error); return buildProviderRequest(r.settings, images); };
  it("always sends length, quality and the safety checker", () => {
    for (const m of VIDEO_MODELS) {
      const { endpoint, input } = build({ modelId: m.id });
      expect(endpoint).toBe(m.textEndpoint);
      expect(input.duration).toBe(5);
      expect(input.resolution).toBe(m.qualities.find((q) => q.id === m.defaultQuality)!.providerValue);
      expect(input.enable_safety_checker).toBe(m.safetyChecker ? true : undefined);
      expect(input.aspect_ratio).toBe("9:16");
    }
  });
  it("uses each model's own image and sound fields", () => {
    const urls = { startUrl: "https://s", endUrl: "https://e" };
    const images = { startAssetId: "a", endAssetId: "b" };
    expect(build({ modelId: "kling-4.5-preview", ...images }, urls).input).toEqual({ prompt: base.prompt, duration: 5, resolution: "480p", enable_safety_checker: true, start_image_url: "https://s", end_image_url: "https://e" });
    expect(build({ modelId: "happy-wan", ...images, sound: false, aspect: "1:1" }, urls).input).toMatchObject({ audio: false, start_image_url: "https://s", end_image_url: "https://e", aspect_ratio: "1:1" });
    const grok = build({ startAssetId: "a", sound: false }, { startUrl: "https://s" });
    expect(grok.endpoint).toBe(getVideoModel(base.modelId)!.imageEndpoint);
    expect(grok.input).toEqual({ prompt: base.prompt, duration: 5, resolution: "720p", enable_safety_checker: true, generate_audio: false, image_url: "https://s" });
  });
});

describe("prompt policy", () => {
  it("refuses the plain cases and leaves ordinary prompts alone", () => {
    for (const p of ["a nude woman dancing", "a fake passport on a desk", "a man being beheaded", "teenager seduced at a party"]) expect(screenVideoPrompt(p).allowed, p).toBe(false);
    for (const p of ["kids playing cricket at sunset", "a chef slicing tomatoes", "a couple kissing at their wedding", "a street market in Jaipur"]) expect(screenVideoPrompt(p).allowed, p).toBe(true);
  });
});
