import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_TOOLS, VIDEO_STUDIO_TOOL } from "@/app/components/featureLinks";
import { HELP_ARTICLES, VIDEO_STUDIO_ARTICLE } from "@/app/help/articles";
import { TOOL_CONTENT } from "@/app/tools/content";
import { featureForApiCall } from "@/lib/feature-maintenance-registry";
import { VIDEO_MODELS } from "@/lib/models/videoModels";
import { VIDEO_STUDIO_LIVE } from "./launch";
import { priceClip } from "./pricing";

describe("Video Studio launch", () => {
  it("is in the public lists only when it is live", () => {
    expect(ALL_TOOLS.includes(VIDEO_STUDIO_TOOL)).toBe(VIDEO_STUDIO_LIVE);
    expect(HELP_ARTICLES.includes(VIDEO_STUDIO_ARTICLE)).toBe(VIDEO_STUDIO_LIVE);
  });
  it("can be put under maintenance either way", () => {
    expect(featureForApiCall("/api/tools/video-studio/projects/x/make", "POST")?.id).toBe("ai-video-generator");
  });
  it("quotes the real starting price", () => {
    const from = Math.min(...VIDEO_MODELS.flatMap((m) => m.qualities.map((q) => priceClip({ modelId: m.id, quality: q.id, seconds: 5 })!.credits)));
    expect(JSON.stringify(TOOL_CONTENT["ai-video-generator"])).toContain(`starts at ${from} credits`);
  });
  it("names every outside service it sends things to in the privacy policy", () => {
    const text = readFileSync("app/privacy/page.tsx", "utf8").split("<h3>Video Studio")[1].split("<h3>")[0];
    for (const name of ["fal.ai", "Gemini", "ElevenLabs", "Rekognition"]) expect(text).toContain(name);
  });
});
