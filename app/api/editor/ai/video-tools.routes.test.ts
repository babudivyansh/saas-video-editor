// Editor Phase 7 AI video tools — every route, through the real job helper
// (lib/editor/ai-jobs.ts) with providers, storage, ffmpeg and billing mocked.

import fs from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let authUser: { userId: string } | null = { userId: "u1" };
let tier = "pro";
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => authUser), getUserTier: vi.fn(async () => tier) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/env", () => ({ env: { FAL_KEY: "k", ELEVENLABS_API_KEY: "k", PIAPI_API_KEY: "k", GEMINI_API_KEY: "k" } }));

const chargeCredits = vi.fn();
const refundCredits = vi.fn(async (..._a: unknown[]) => {});
const markGenerationStatus = vi.fn(async (..._a: unknown[]) => {});
let allowed = true;
vi.mock("@/lib/credits", () => ({
  chargeCredits: (...a: unknown[]) => chargeCredits(...a),
  refundCredits: (...a: unknown[]) => refundCredits(...a),
  markGenerationStatus: (...a: unknown[]) => markGenerationStatus(...a),
  updateGenerationProgress: vi.fn(async () => {}),
  checkModelAccess: vi.fn(async () => (allowed ? { allowed: true } : { allowed: false, requiredTier: "pro" })),
}));

let ownedAsset: Record<string, unknown> | null = null;
const generationUpdate = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: { findFirst: vi.fn(async () => ownedAsset) },
    generation: { findUnique: vi.fn(async () => ({ result: null })), update: (...a: unknown[]) => generationUpdate(...a) },
  },
}));
vi.mock("@/utils/s3-upload", () => ({
  getAssetReadUrl: vi.fn(async () => "https://bucket/presigned"),
  uploadFileToS3: vi.fn(async () => "https://bucket/staged"),
  getPresignedUrl: vi.fn(async () => "https://bucket/staged?sig"),
  deleteS3Object: vi.fn(async () => {}),
}));
const runFFmpegArgs = vi.fn(async (..._a: unknown[]) => {});
let dims = { w: 1280, h: 720 };
vi.mock("@/utils/ffmpeg-render", () => ({
  runFFmpegArgs: (...a: unknown[]) => runFFmpegArgs(...a),
  getMediaDimensions: vi.fn(async () => dims),
  getMediaFps: vi.fn(async () => 30),
  measureColorStats: vi.fn(async () => [{ y: 80, spread: 110, sat: 15, u: 128, v: 128 }]),
}));
vi.mock("@/utils/download", () => ({ downloadFile: vi.fn(async () => {}) }));
const falSubmit = vi.fn(async (..._a: unknown[]) => ({ endpoint: "e" }));
vi.mock("@/lib/fal", () => ({
  falSubmit: (...a: unknown[]) => falSubmit(...a),
  falPollUntilDone: vi.fn(async () => ({ video: { url: "https://v3.fal.media/out" } })),
  falCancel: vi.fn(async () => {}),
  extractResultUrl: vi.fn(() => "https://v3.fal.media/out"),
}));
const saveToolResult = vi.fn(async (..._a: unknown[]) => ({ url: "s3://out", assetId: "new-asset" }));
vi.mock("@/lib/tool-results", () => ({ saveToolResult: (...a: unknown[]) => saveToolResult(...a) }));

// Reframe
const detectFacesLocal = vi.fn();
const detectFacesWithGemini = vi.fn();
vi.mock("@/lib/face-detect-local", () => ({ detectFacesLocal: (...a: unknown[]) => detectFacesLocal(...a) }));
vi.mock("@/lib/face-detect-gemini", () => ({ detectFacesWithGemini: (...a: unknown[]) => detectFacesWithGemini(...a) }));
vi.mock("@/lib/reframe", () => ({
  REFRAME_ASPECTS: ["9:16", "16:9", "1:1", "4:5"],
  cropSizeFrac: vi.fn(() => ({ w: 0.316, h: 1 })),
  computeCropKeyframesForClip: vi.fn(() => [{ tSec: 0, x: 0, y: 0, w: 0.316, h: 1 }, { tSec: 2, x: 0.684, y: 0, w: 0.316, h: 1 }]),
  simplifyKeyframes: vi.fn((k: unknown) => k),
}));
vi.mock("@/lib/autoclip-ai/camera-path", () => ({ smoothKeyframePath: vi.fn((k: unknown) => k), CAMERA_PATH_DEFAULTS: {} }));

// B-roll
const generateImageBroll = vi.fn();
vi.mock("@/lib/autoclip-ai/broll-generate", () => ({ falConfigured: () => true, generateImageBroll: (...a: unknown[]) => generateImageBroll(...a) }));
vi.mock("@/lib/autoclip-ai/config", () => ({ getAutoClipAiConfig: vi.fn(async () => ({ unitCostUsd: { falImage: 0.005 } })) }));

// Subtitles
const encodePatched = vi.fn(async (_c: unknown, _i: string, out: string) => { fs.writeFileSync(out, "x"); });
const findCaptionBands = vi.fn(async () => [{ x: 0, y: 0, w: 10, h: 10 }]);
vi.mock("@/lib/subtitle-remover/process", () => ({
  displayFrameSize: vi.fn(async () => ({ w: 1280, h: 720 })),
  findCaptionBands: () => findCaptionBands(),
  encodePatched: (c: unknown, i: string, o: string) => encodePatched(c, i, o),
  runAiErase: vi.fn(async (_c: unknown, _i: string, out: string) => { fs.writeFileSync(out, "x"); return true; }),
}));
vi.mock("@/lib/subtitle-remover/piapi", () => ({ PIAPI_MAX_SEC: 600 }));

// Dub
vi.mock("@/lib/autoclip-pipeline", () => ({ getAutoClipPricing: vi.fn(async () => ({ dubPerMinute: 20 })) }));
vi.mock("@/lib/autoclip-dub", () => ({ computeDubCost: (sec: number, per: number) => Math.max(1, Math.ceil(sec / 60) * per) }));
const getDubbingStatus = vi.fn(async () => "dubbed");
vi.mock("@/utils/elevenlabs", () => ({
  startDubbing: vi.fn(async () => ({ dubbingId: "d1" })),
  getDubbingStatus: () => getDubbingStatus(),
  getDubbedAudio: vi.fn(async () => Buffer.from("mp3")),
}));

// Generate image
const postGeminiImage = vi.fn();
vi.mock("@/lib/gemini-image", () => ({
  postGeminiImage: (...a: unknown[]) => postGeminiImage(...a),
  geminiImageDirectAvailable: () => true,
  GeminiImageQuotaError: class extends Error {},
  GEMINI_IMAGE_FAL_ENDPOINT: "fal-ai/nano-banana",
}));
vi.mock("@/lib/model-overrides", () => ({ getModelOverrides: vi.fn(async () => ({})) }));

vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 50 });

const routes = {
  upscale: (await import("./upscale/route")).POST,
  removeBackground: (await import("./remove-background/route")).POST,
  removeSubtitles: (await import("./remove-subtitles/route")).POST,
  reframe: (await import("./reframe/route")).POST,
  broll: (await import("./broll/route")).POST,
  dub: (await import("./dub/route")).POST,
  generateImage: (await import("./generate-image/route")).POST,
  enhanceColour: (await import("./enhance-colour/route")).POST,
};

const post = (route: keyof typeof routes, body: unknown) =>
  routes[route](new NextRequest(`http://localhost/api/editor/ai/${route}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

const clipBody = { assetId: "v1", srcIn: 2, duration: 5 };
const done = () => vi.waitFor(() => expect(markGenerationStatus).toHaveBeenCalled(), { timeout: 3000 });

beforeEach(() => {
  authUser = { userId: "u1" };
  tier = "pro";
  allowed = true;
  dims = { w: 1280, h: 720 };
  ownedAsset = { id: "v1", s3Key: "assets/u1/v1.mp4", kind: "video", name: "talk.mp4", mimeType: "video/mp4", duration: 60 };
  chargeCredits.mockReset().mockResolvedValue({ ok: true, balance: 50, generationId: "g1" });
  refundCredits.mockClear();
  markGenerationStatus.mockClear();
  generationUpdate.mockClear();
  saveToolResult.mockClear();
  falSubmit.mockClear();
  runFFmpegArgs.mockClear();
});

// Every paid route, with a body that passes validation.
const paid: [keyof typeof routes, Record<string, unknown>][] = [
  ["upscale", clipBody],
  ["removeBackground", clipBody],
  ["removeSubtitles", clipBody],
  ["reframe", { ...clipBody, aspect: "9:16" }],
  ["broll", { text: "we shipped the app", aspect: "9:16", durationSec: 3 }],
  ["dub", { ...clipBody, targetLang: "es" }],
  ["generateImage", { prompt: "a neon city at night" }],
];

describe.each(paid)("POST %s — the shared rules", (route, body) => {
  it("401s when signed out", async () => {
    authUser = null;
    expect((await post(route, body)).status).toBe(401);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("409s on a replayed idempotency key without doing the work again", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, balance: 50, generationId: "g0", replay: true });
    const res = await post(route, { ...body, idempotencyKey: "same" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "duplicate_request", jobId: "g0" });
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: "same" }));
    expect(refundCredits).not.toHaveBeenCalled();
    expect(falSubmit).not.toHaveBeenCalled();
    expect(runFFmpegArgs).not.toHaveBeenCalled();
  });

  it("402s without enough credits", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: false, reason: "insufficient_credits", balance: 0 });
    expect((await post(route, body)).status).toBe(402);
  });
});

describe.each(["upscale", "removeBackground", "removeSubtitles", "reframe", "dub"] as const)("POST %s — clip sources", (route) => {
  it("404s for a video the caller doesn't own", async () => {
    ownedAsset = null;
    const body = paid.find(([r]) => r === route)![1];
    expect((await post(route, body)).status).toBe(404);
    expect(chargeCredits).not.toHaveBeenCalled();
  });
});

describe("upscale", () => {
  it("charges by output megapixels, sends the clip's range to SeedVR and returns the offset", async () => {
    const res = await post("upscale", { ...clipBody, target: "1080p" });
    expect(res.status).toBe(202);
    await done();
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "video-upscale", amount: expect.any(Number) }));
    // Cut exactly the range on the timeline.
    expect(runFFmpegArgs.mock.calls[0]![0]).toEqual(expect.arrayContaining(["-ss", "2.000", "-t", "5.000"]));
    expect(falSubmit).toHaveBeenCalledWith("fal-ai/seedvr/upscale/video", expect.objectContaining({ upscale_mode: "target", target_resolution: "1080p" }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "video-upscale", generationId: "g1", mimeType: "video/mp4" }));
    expect(generationUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resultAssetId: "new-asset", result: { srcInOffset: 2 } }) }));
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "completed");
  });

  it("is Pro+ while the rate is unconfirmed", async () => {
    allowed = false;
    expect((await post("upscale", clipBody)).status).toBe(403);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("refuses a clip that is already that sharp, before charging", async () => {
    dims = { w: 1920, h: 1080 };
    expect((await post("upscale", { ...clipBody, target: "1080p" })).status).toBe(400);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("refuses more than 30 seconds of source", async () => {
    expect((await post("upscale", { ...clipBody, duration: 20, speed: 2 })).status).toBe(400);
  });

  it("refunds when the provider fails", async () => {
    falSubmit.mockRejectedValueOnce(new Error("fal down"));
    await post("upscale", clipBody);
    await done();
    expect(refundCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", generationId: "g1" }));
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "failed", expect.any(String));
  });
});

describe("remove-background", () => {
  it("asks the matting model for VP9 with alpha and saves a WebM", async () => {
    expect((await post("removeBackground", { ...clipBody, subject: "object" })).status).toBe(202);
    await done();
    expect(falSubmit).toHaveBeenCalledWith("veed/video-background-removal", expect.objectContaining({ output_codec: "vp9", subject_is_person: false }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "video-bg-remover", mimeType: "video/webm" }));
  });
});

describe("remove-subtitles", () => {
  it("charges the Subtitle Remover's price under its own slug", async () => {
    expect((await post("removeSubtitles", clipBody)).status).toBe(202);
    await done();
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "subtitle-remover", amount: 2 }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "subtitle-remover" }));
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "completed");
  });

  it("refunds when no captions were found", async () => {
    findCaptionBands.mockResolvedValueOnce([]);
    await post("removeSubtitles", clipBody);
    await done();
    expect(refundCredits).toHaveBeenCalled();
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "failed", expect.stringMatching(/No captions found/));
  });
});

describe("reframe", () => {
  it("returns focus keyframes and makes no new asset", async () => {
    detectFacesLocal.mockResolvedValueOnce({ boxes: [{ tSec: 0, x: 0.4, y: 0.2, w: 0.1, h: 0.2, confidence: 99 }] });
    expect((await post("reframe", { ...clipBody, aspect: "9:16" })).status).toBe(202);
    await done();
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "smart-reframe", amount: 1 }));
    expect(saveToolResult).not.toHaveBeenCalled();
    expect(generationUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ result: { focusKeyframes: [{ t: 0, x: 0, y: 0.5 }, { t: 2, x: 1, y: 0.5 }], faces: 1 } }),
    }));
  });

  it("falls back to Gemini, and refunds when nobody is in the shot", async () => {
    detectFacesLocal.mockResolvedValueOnce({ boxes: [], failure: "unconfigured" });
    detectFacesWithGemini.mockResolvedValueOnce({ boxes: [] });
    await post("reframe", { ...clipBody, aspect: "9:16" });
    await done();
    expect(detectFacesWithGemini).toHaveBeenCalled();
    expect(refundCredits).toHaveBeenCalled();
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "failed", expect.stringMatching(/No faces/));
  });

  it("needs a fixed project shape", async () => {
    expect((await post("reframe", { ...clipBody, aspect: "original" })).status).toBe(400);
  });
});

describe("broll", () => {
  it("generates an AutoClip-style cutaway for the captions and saves it", async () => {
    generateImageBroll.mockResolvedValueOnce("https://bucket/broll/u1/editor/c0-img.mp4");
    expect((await post("broll", { text: "we shipped the app", aspect: "9:16", durationSec: 3 })).status).toBe(202);
    await done();
    expect(generateImageBroll).toHaveBeenCalledWith(expect.objectContaining({ sentence: "we shipped the app", aspect: "9:16", durationSec: 3, userId: "u1" }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "editor-broll", source: { s3Url: "https://bucket/broll/u1/editor/c0-img.mp4" } }));
  });

  it("refunds when the model gives nothing back", async () => {
    generateImageBroll.mockResolvedValueOnce(null);
    await post("broll", { text: "x", aspect: "9:16", durationSec: 3 });
    await done();
    expect(refundCredits).toHaveBeenCalled();
  });

  it("needs words or a prompt", async () => {
    expect((await post("broll", { aspect: "9:16", durationSec: 3 })).status).toBe(400);
  });
});

describe("dub", () => {
  it("bills AutoClip's per-minute dub price and saves the dubbed voice as audio", async () => {
    expect((await post("dub", { ...clipBody, targetLang: "es" })).status).toBe(202);
    // The status poll waits 10 s between checks.
    await vi.advanceTimersByTimeAsync(11_000);
    await done();
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "clip-dub", amount: 20 }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "editor-dub", mimeType: "audio/mpeg" }));
  });

  it("is Pro+ like clip dubs", async () => {
    tier = "creator";
    expect((await post("dub", { ...clipBody, targetLang: "es" })).status).toBe(403);
  });

  it("refuses an unknown language and a sped-up clip", async () => {
    expect((await post("dub", { ...clipBody, targetLang: "xx" })).status).toBe(400);
    expect((await post("dub", { ...clipBody, speed: 2, targetLang: "es" })).status).toBe(400);
  });
});

describe("generate-image", () => {
  it("charges the Gemini model's price and saves a PNG", async () => {
    postGeminiImage.mockResolvedValueOnce({ json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from("png").toString("base64") } }] } }] }) });
    expect((await post("generateImage", { prompt: "a neon city", ratio: "9:16" })).status).toBe(202);
    await done();
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "image-generator", amount: 2 }));
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "image-generator", mimeType: "image/png" }));
    expect(markGenerationStatus).toHaveBeenCalledWith("g1", "completed");
  });
});

describe("enhance-colour", () => {
  it("is free and answers a fine-tune straight away", async () => {
    const res = await post("enhanceColour", clipBody);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.adjust.brightness).toBeGreaterThan(0);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("404s for someone else's video", async () => {
    ownedAsset = null;
    expect((await post("enhanceColour", clipBody)).status).toBe(404);
  });
});
