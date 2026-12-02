import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const chargeCredits = vi.fn();
const refundCredits = vi.fn(async (..._a: unknown[]) => {});
const markGenerationStatus = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/credits", () => ({
  chargeCredits: (...a: unknown[]) => chargeCredits(...a),
  refundCredits: (...a: unknown[]) => refundCredits(...a),
  markGenerationStatus: (...a: unknown[]) => markGenerationStatus(...a),
  updateGenerationProgress: vi.fn(async () => {}),
}));
const generationUpdate = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    generation: { findUnique: vi.fn(async () => ({ result: { url: "s3://x" } })), update: (...a: unknown[]) => generationUpdate(...a) },
    asset: { findFirst: vi.fn() },
  },
}));
vi.mock("@/utils/s3-upload", () => ({ getAssetReadUrl: vi.fn(), uploadFileToS3: vi.fn(), getPresignedUrl: vi.fn(), deleteS3Object: vi.fn() }));
vi.mock("@/utils/ffmpeg-render", () => ({ runFFmpegArgs: vi.fn(), getMediaDimensions: vi.fn(), getMediaFps: vi.fn() }));
vi.mock("@/utils/download", () => ({ downloadFile: vi.fn() }));
const saveToolResult = vi.fn();
vi.mock("@/lib/tool-results", () => ({ saveToolResult: (...a: unknown[]) => saveToolResult(...a) }));

const { startEditorJob, parseClipRange, saveResultAsset, EditorAiError } = await import("./ai-jobs");

const base = { userId: "u1", toolSlug: "video-upscale", amount: 5, label: "Upscale", log: { generationType: "video" as const } };

describe("startEditorJob", () => {
  beforeEach(() => {
    chargeCredits.mockReset();
    refundCredits.mockClear();
    markGenerationStatus.mockClear();
    generationUpdate.mockClear();
  });

  it("402s without enough credits and never runs the work", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: false, reason: "insufficient_credits", balance: 1 });
    const run = vi.fn();
    const res = await startEditorJob({ ...base, run });
    expect(res.status).toBe(402);
    expect(run).not.toHaveBeenCalled();
  });

  it("503s when an admin switched the tool off", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: false, reason: "tool_disabled" });
    expect((await startEditorJob({ ...base, run: vi.fn() })).status).toBe(503);
  });

  it("409s on a replayed idempotency key: no second run, no refund", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, balance: 10, generationId: "g1", replay: true });
    const run = vi.fn();
    const res = await startEditorJob({ ...base, idempotencyKey: "k1", run });
    expect(res.status).toBe(409);
    expect((await res.json()).jobId).toBe("g1");
    expect(run).not.toHaveBeenCalled();
    expect(refundCredits).not.toHaveBeenCalled();
  });

  it("answers 202 at once, then records the new asset and extra result", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, balance: 10, generationId: "g1" });
    const res = await startEditorJob({ ...base, run: async () => ({ assetId: "a2", result: { srcInOffset: 3 } }) });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: "g1", creditsCharged: 5 });
    await vi.waitFor(() => expect(markGenerationStatus).toHaveBeenCalledWith("g1", "completed"));
    expect(generationUpdate).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: { progress: 100, resultAssetId: "a2", result: { url: "s3://x", srcInOffset: 3 } },
    });
    expect(refundCredits).not.toHaveBeenCalled();
  });

  it("refunds and records the reason when the work fails", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, balance: 10, generationId: "g1" });
    await startEditorJob({ ...base, run: async () => { throw new EditorAiError("No faces found."); } });
    await vi.waitFor(() => expect(markGenerationStatus).toHaveBeenCalledWith("g1", "failed", "No faces found."));
    expect(refundCredits).toHaveBeenCalledWith({ userId: "u1", amount: 5, generationId: "g1" });
  });

  it("gives the charge back when there is no Generation row to track", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, balance: 10 });
    const run = vi.fn();
    expect((await startEditorJob({ ...base, run })).status).toBe(503);
    expect(refundCredits).toHaveBeenCalledWith({ userId: "u1", amount: 5 });
    expect(run).not.toHaveBeenCalled();
  });
});

describe("parseClipRange", () => {
  it("turns the timeline length into a source span", () => {
    expect(parseClipRange({ srcIn: 2, duration: 4, speed: 2 }, 60)).toEqual({ srcIn: 2, durationSec: 8, speed: 2 });
  });
  it("refuses bad numbers and too-long ranges", () => {
    expect(typeof parseClipRange({ srcIn: -1, duration: 4 }, 60)).toBe("string");
    expect(typeof parseClipRange({ duration: 0 }, 60)).toBe("string");
    expect(typeof parseClipRange({ duration: 4, speed: 9 }, 60)).toBe("string");
    expect(parseClipRange({ duration: 31 }, 30)).toMatch(/up to 30 seconds/);
  });
});

describe("saveResultAsset", () => {
  it("fails (so the job refunds) when the result couldn't join the library", async () => {
    saveToolResult.mockResolvedValueOnce({ url: "s3://x", assetId: null });
    await expect(saveResultAsset({ userId: "u1", toolSlug: "video-upscale", source: { buffer: Buffer.from("") }, mimeType: "video/mp4", name: "x.mp4" }))
      .rejects.toThrow(/storage is full/);
  });
});
