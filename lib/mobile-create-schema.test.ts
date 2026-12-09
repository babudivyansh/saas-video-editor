import { describe, expect, it } from "vitest";
import {
  AUTOCLIP_LIMITS,
  IMAGE_MODEL_CATALOG as MOBILE_MODELS,
  DEFAULT_IMAGE_MODEL_ID,
  FILE_TOOLS,
  audioToolCredits,
  fileToolCredits,
  autoClipMinutes,
  isAllowedSourceUrl,
  voiceoverCredits,
  type PlanTier,
} from "@clipiro/shared";
import { voiceFxCredits, vocalRemoverCredits, voiceoverCredits as webVoiceoverCredits } from "./audio-pricing";
import { billableSourceMinutes } from "./autoclip-pricing";
import { DEFAULT_IMAGE_MODEL_ID as WEB_DEFAULT_MODEL, IMAGE_MODELS } from "./models/imageModels";
import { MAX_UPLOAD_BYTES_BY_TIER, TIER_MAX_AUTOCLIP_SOURCE_SECONDS } from "./plans/tiers";
import { subtitleRemoverCredits } from "./subtitle-remover-pricing";
import { TOOL_COSTS } from "./tool-costs";
import { DUB_LANGUAGES as WEB_DUB_LANGUAGES } from "./languages";
import { DUB_LANGUAGES as APP_DUB_LANGUAGES, dubCredits } from "@clipiro/shared";
import { computeDubCost } from "./autoclip-dub";
import { PHOTO_EDIT_CREDITS, PHOTO_EXPAND_RATIOS } from "@clipiro/shared";
import { quote } from "./photo-edit/pricing";
import { EXPAND_RATIOS } from "./photo-edit/ratios";
import { EXPORT_4K_CREDITS, EXPORT_4K_MAX_SEC, EXPORT_4K_MIN_PLAN, CLIP_LAYOUTS } from "@clipiro/shared";
import { EXPORT_4K_MAX_SECONDS, EXPORT_4K_MIN_TIER } from "./editor/export-quality";
import { EXPORT_4K_CREDIT_COST } from "./render-pricing";
import { SPEAKER_MODES } from "./speaker-modes";
import { FEATURE_TECHNICAL_MAX_BYTES } from "./upload-policy";
import { isAllowedSourceUrl as webIsAllowedSourceUrl } from "./url-import";

// The phone app copies these rules into @clipiro/shared so it can check input and show prices offline. If the web
// changes one, this fails until the copy is updated.

const TIERS: PlanTier[] = ["free", "creator", "pro", "studio"];

describe("mobile Create rules match the web", () => {
  it("accepts and rejects the same source links", () => {
    const samples = [
      "https://www.youtube.com/watch?v=abc",
      "https://youtu.be/abc",
      "https://m.youtube.com/watch?v=abc",
      "https://music.youtube.com/watch?v=abc",
      "https://vimeo.com/123",
      "https://player.vimeo.com/video/123",
      "https://www.loom.com/share/abc",
      "https://drive.google.com/file/d/abc/view",
      "https://docs.google.com/file/d/abc",
      "https://www.dropbox.com/s/abc/v.mp4",
      "http://youtube.com/watch?v=abc",
      "https://evil.com/youtube.com",
      "https://youtube.com.evil.com/x",
      "https://tiktok.com/@a/video/1",
      "not a url",
      "",
    ];
    for (const url of samples) expect({ url, ok: isAllowedSourceUrl(url) }).toEqual({ url, ok: webIsAllowedSourceUrl(url) });
  });

  it("has the same per-plan AutoClip limits", () => {
    for (const t of TIERS) {
      expect(AUTOCLIP_LIMITS[t].maxBytes).toBe(MAX_UPLOAD_BYTES_BY_TIER[t]);
      expect(AUTOCLIP_LIMITS[t].maxSourceSec).toBe(TIER_MAX_AUTOCLIP_SOURCE_SECONDS[t]);
    }
  });

  it("prices AutoClip and the audio tools the same", () => {
    for (const sec of [1, 59, 60, 61, 3599, 3600, 3540, 21600]) expect(autoClipMinutes(sec)).toBe(billableSourceMinutes(sec));
    for (const chars of [1, 299, 300, 301, 2000, 10000]) {
      expect(voiceoverCredits(chars)).toBe(webVoiceoverCredits(chars));
      expect(voiceoverCredits(chars, "studio", 2)).toBe(webVoiceoverCredits(chars, "studio", 2));
    }
    for (const sec of [1, 29, 30, 31, 89, 90, 300]) {
      expect(audioToolCredits("enhance", sec)).toBe(voiceFxCredits(sec));
      expect(audioToolCredits("vocal", sec)).toBe(vocalRemoverCredits(sec));
    }
  });

  it("prices, limits and gates the file tools as their web routes do", () => {
    for (const sec of [1, 9, 10, 11, 59, 90, 200, 600]) {
      expect(fileToolCredits("voice-changer", sec)).toBe(voiceFxCredits(sec));
      expect(fileToolCredits("subtitle-remover", sec)).toBe(subtitleRemoverCredits(sec));
    }
    expect(fileToolCredits("background-remover", 0)).toBe(TOOL_COSTS["background-remover"]!.creditCost);
    expect(fileToolCredits("face-swap", 0)).toBe(TOOL_COSTS["face-swap"]!.creditCost);
    for (const id of Object.keys(FILE_TOOLS) as (keyof typeof FILE_TOOLS)[]) {
      // The phone never sends more than the server reads into memory (100 MB).
      expect(FILE_TOOLS[id].maxBytes).toBe(Math.min(FEATURE_TECHNICAL_MAX_BYTES[id], 100 * 1024 * 1024));
      expect(FILE_TOOLS[id].minPlan).toBe(TOOL_COSTS[id]!.requiredTier ?? "free");
    }
  });

  it("lists the same image models, prices, plans and sizes", () => {
    const order: PlanTier[] = TIERS;
    const web = IMAGE_MODELS.map((m) => ({
      id: m.id,
      name: m.displayName,
      credits: m.creditCost,
      minPlan: order.find((t) => (m.allowedTiers as readonly string[]).includes(t)),
      ratios: m.aspectRatios,
    }));
    expect(MOBILE_MODELS).toEqual(web);
    expect(DEFAULT_IMAGE_MODEL_ID).toBe(WEB_DEFAULT_MODEL);
  });
});

describe("dubbing (TOOL-T1, EDIT-T2)", () => {
  it("offers the server's languages", () => {
    expect(APP_DUB_LANGUAGES).toEqual(WEB_DUB_LANGUAGES);
  });
  it("prices a dub as the server does at the default rate", () => {
    for (const sec of [4, 59, 60, 61, 300]) expect(dubCredits(sec)).toBe(computeDubCost(sec, 20));
  });
});

describe("photo edit (TOOL-T2)", () => {
  it("prices each action as the server does", () => {
    expect(PHOTO_EDIT_CREDITS).toEqual({
      edit: quote({ action: "edit", model: "auto" })!.credits,
      expand: quote({ action: "expand" })!.credits,
      upscale2: quote({ action: "upscale", upscaleFactor: 2 })!.credits,
      upscale4: quote({ action: "upscale", upscaleFactor: 4 })!.credits,
      "remove-bg": quote({ action: "remove-bg" })!.credits,
    });
  });
  it("offers the server's expand shapes", () => {
    expect([...PHOTO_EXPAND_RATIOS]).toEqual([...EXPAND_RATIOS]);
  });
});

describe("4K export and clip layouts (EDIT-T3, AUTO-T5)", () => {
  it("uses the server's 4K rules", () => {
    expect([EXPORT_4K_MIN_PLAN, EXPORT_4K_MAX_SEC, EXPORT_4K_CREDITS]).toEqual([EXPORT_4K_MIN_TIER, EXPORT_4K_MAX_SECONDS, EXPORT_4K_CREDIT_COST]);
  });
  it("offers every speaker layout the re-render takes", () => {
    expect(CLIP_LAYOUTS.map((l) => l.value)).toEqual([...SPEAKER_MODES]);
  });
});
