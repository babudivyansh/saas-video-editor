import { describe, expect, it } from "vitest";
import { APP_SOURCE_HOSTS, SOURCE_HOSTS, appLinkProblem, isYouTubeUrl } from "../sources";
import {
  DEFAULT_AUTOCLIP_SETTINGS,
  autoClipSettingsSchema,
  facecamBoxSchema,
  formatBytes,
  formatHours,
  imageGenerateRequest,
  planAtLeast,
  sourceLinkSchema,
  uploadProblem,
  voiceoverRequest,
} from "./create";

const GB = 1024 ** 3;

describe("create schemas", () => {
  it("defaults AutoClip settings like the web page", () => {
    expect(DEFAULT_AUTOCLIP_SETTINGS).toMatchObject({
      clipLength: "standard",
      clipCount: 8,
      aspectRatio: "9:16",
      captionTemplateId: "clean",
      smartAutoReframe: true,
      reframingPreset: "balanced",
      zoomStrength: "medium",
      speakerMode: "auto",
      removeSilence: false,
      silenceThresholdMs: 400,
      zoomStyle: "jump",
      aiVideoBroll: false,
      facecamBox: null,
    });
  });

  it("bounds clip count and instructions", () => {
    expect(autoClipSettingsSchema.safeParse({ clipCount: 0 }).success).toBe(false);
    expect(autoClipSettingsSchema.safeParse({ clipCount: 21 }).success).toBe(false);
    expect(autoClipSettingsSchema.safeParse({ instructions: "x".repeat(501) }).success).toBe(false);
    expect(autoClipSettingsSchema.safeParse({ aspectRatio: "4:5" }).success).toBe(true);
    expect(autoClipSettingsSchema.safeParse({ aspectRatio: "3:4" }).success).toBe(false);
    expect(autoClipSettingsSchema.safeParse({ zoomStyle: "bounce" }).success).toBe(false);
  });

  it("keeps the facecam box inside the frame, like sanitizeFacecamBox", () => {
    const ok = { x: 0.7, y: 0.7, w: 0.3, h: 0.3 };
    expect(facecamBoxSchema.safeParse(ok).success).toBe(true);
    expect(facecamBoxSchema.safeParse({ ...ok, x: 0.8 }).success).toBe(false);
    expect(facecamBoxSchema.safeParse({ ...ok, w: 0.02 }).success).toBe(false);
    expect(autoClipSettingsSchema.parse({}).facecamBox).toBeNull();
  });

  it("explains unsupported links", () => {
    const r = sourceLinkSchema.safeParse("https://tiktok.com/@a/video/1");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/YouTube, Twitch, Vimeo, Loom/);
    expect(sourceLinkSchema.parse("  https://youtu.be/abc  ")).toBe("https://youtu.be/abc");
  });

  it("checks a picked file against the plan", () => {
    expect(uploadProblem({ sizeBytes: 1.2 * GB, mimeType: "video/mp4" }, "free")).toMatch(/Starter plan's 1 GB/);
    expect(uploadProblem({ sizeBytes: 1.2 * GB, mimeType: "video/mp4" }, "creator")).toBeNull();
    expect(uploadProblem({ sizeBytes: 1024, mimeType: "video/mp4", durationSec: 31 * 60 }, "free")).toMatch(/Starter plan.s 30 min limit/);
    expect(uploadProblem({ sizeBytes: 1024, mimeType: "video/mp4", durationSec: 31 * 60 }, "creator")).toBeNull();
    expect(uploadProblem({ sizeBytes: 6 * GB, mimeType: "video/quicktime" }, "studio")).toMatch(/5 GB/);
    expect(uploadProblem({ sizeBytes: 1000, mimeType: "video/x-matroska" }, "studio")).toMatch(/MP4, MOV or WebM/);
  });

  it("ranks plans", () => {
    expect(planAtLeast("pro", "creator")).toBe(true);
    expect(planAtLeast("creator", "pro")).toBe(false);
  });

  it("formats sizes and lengths", () => {
    expect(formatBytes(5 * GB)).toBe("5 GB");
    expect(formatBytes(250 * 1024 ** 2)).toBe("250 MB");
    expect(formatHours(6 * 3600)).toBe("6 h");
    expect(formatHours(30 * 60)).toBe("30 min");
  });

  it("validates generation requests", () => {
    expect(imageGenerateRequest.safeParse({ prompt: "  ", modelId: "x", ratio: "1:1" }).success).toBe(false);
    expect(imageGenerateRequest.safeParse({ prompt: "a cat", modelId: "x", ratio: "4:5" }).success).toBe(false);
    expect(voiceoverRequest.safeParse({ text: "x".repeat(10_001), voiceId: "brian" }).success).toBe(false);
  });
});

describe("app link hosts (decision D3)", () => {
  it("are every source host but YouTube", () => {
    expect(APP_SOURCE_HOSTS.some((h) => h.includes("youtu"))).toBe(false);
    expect(APP_SOURCE_HOSTS.length + 5).toBe(SOURCE_HOSTS.length);
  });

  it("explain why a link can't be used", () => {
    expect(appLinkProblem("https://vimeo.com/1")).toBeNull();
    expect(appLinkProblem("  ")).toBe("Paste a link");
    expect(appLinkProblem("https://youtu.be/abc")).toBe("YouTube links aren't supported in the app yet. Upload the file instead.");
    expect(appLinkProblem("https://m.youtube.com/watch?v=1")).toMatch(/^YouTube links/);
    expect(appLinkProblem("https://tiktok.com/@a/video/1")).toBe("Use a Twitch, Vimeo, Loom, Google Drive or Dropbox link");
    // http and look-alike hosts still fail the SSRF allowlist.
    expect(appLinkProblem("http://vimeo.com/1")).toMatch(/^Use a/);
    expect(appLinkProblem("https://vimeo.com.evil.example/1")).toMatch(/^Use a/);
  });

  it("follow the server's list when it sends one", () => {
    expect(appLinkProblem("https://youtu.be/abc", [...SOURCE_HOSTS])).toBeNull();
    expect(appLinkProblem("https://evil.example/v", ["evil.example"])).toMatch(/^Use a/);
    expect(isYouTubeUrl("https://music.youtube.com/watch?v=1")).toBe(true);
  });
});
