import { beforeEach, describe, expect, it, vi } from "vitest";

// The job's money rule: refund Minutes + credits only when the run is really
// over (last attempt, or a failure a retry can't fix) — never on an attempt
// BullMQ will retry, or the user is refunded and then served for free.

const s = vi.hoisted(() => ({
  words: [] as { word: string; start: number; end: number }[],
  renderFails: false,
  updates: [] as Record<string, unknown>[],
  style: {} as Record<string, unknown>,
  sttError: null as string | null,
}));
const transcribeCalls = vi.fn();
const refundAutoEdit = vi.fn(async (..._a: unknown[]) => {});
const notify = vi.fn(async (_i: { type: string }) => {});
const uploadFileToS3 = vi.fn(async () => "https://bucket.s3.amazonaws.com/renders/p1.mp4");

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: {
      findFirst: vi.fn(async () => ({ s3Key: "uploads/u1/t.mp4", url: "https://b/uploads/u1/t.mp4", duration: 12 })),
      findMany: vi.fn(async (a: { where: { id: { in: string[] } } }) => a.where.id.in.map((id) => ({ id, s3Key: `k/${id}` }))),
      findUnique: vi.fn(async () => ({ width: 1080, height: 1920 })),
    },
    brandKit: { findFirst: vi.fn(async () => null) },
    project: {
      update: vi.fn(async (a: { data: Record<string, unknown> }) => {
        s.updates.push(a.data);
        if (a.data.subtitlesStyle) s.style = a.data.subtitlesStyle as Record<string, unknown>;
        return {};
      }),
      findUnique: vi.fn(async () => ({ subtitlesStyle: s.style })),
    },
  },
}));
vi.mock("@/lib/render-queue", () => {
  class NonRetryableError extends Error {}
  return { NonRetryableError, setRenderProgress: vi.fn(async () => {}) };
});
vi.mock("@/utils/download", () => ({ downloadFile: vi.fn(async () => {}) }));
vi.mock("@/utils/ffmpeg-render", () => ({ extractAudio: vi.fn(async () => {}), runFFmpegArgs: vi.fn(async () => {}), probeMediaDuration: vi.fn(async () => ({ durationSec: 12, reason: "" })), measureAudioLevels: vi.fn(async () => ({ noiseFloorDb: -70, peakDb: -3, rmsDb: -20, peakCount: 1, samples: 1000 })), measureColorStats: vi.fn(async () => []) }));
vi.mock("@/utils/s3-upload", () => ({ getAssetReadUrl: vi.fn(async (k: string) => `https://signed/${k}`), uploadFileToS3 }));
vi.mock("@/lib/transcription", () => ({
  transcribe: vi.fn(async () => {
    transcribeCalls();
    if (s.sttError) throw new Error(s.sttError);
    return s.words;
  }),
}));
vi.mock("@/lib/tool-results", () => ({ saveToolResult: vi.fn(async () => ({ url: null, assetId: null })) }));
vi.mock("@/lib/notify", () => ({ notify: (i: { type: string }) => notify(i) }));
vi.mock("@/lib/autoclip-ai/config", () => ({ getAutoClipAiConfig: vi.fn() }));
vi.mock("@/lib/autoclip-ai/broll-generate", () => ({ falConfigured: () => false, generateImageBroll: vi.fn() }));
vi.mock("@/lib/autoclip-ai/gemini", () => ({ geminiJson: vi.fn(async () => null) }));
vi.mock("@/lib/editor/render-job", () => ({
  renderTimeline: vi.fn(async () => { if (s.renderFails) throw new Error("ffmpeg exited 1"); }),
}));
const takeCache = vi.hoisted(() => ({ value: null as null | { words: unknown[]; durationSec: number }, writes: 0 }));
vi.mock("./suggest", () => ({
  getCachedTake: vi.fn(async () => takeCache.value),
  setCachedTake: vi.fn(async () => { takeCache.writes++; }),
}));
const graphics = vi.hoisted(() => ({ on: false, calls: [] as { made: Record<string, string>; hookStyle: string }[] }));
vi.mock("./graphics/render", () => ({
  animatedGraphicsConfigured: () => graphics.on,
  animateGraphics: vi.fn(async (a: { made: Record<string, string>; hookStyle: string }) => { graphics.calls.push(a); return { k1: "clip-1" }; }),
}));
vi.mock("./billing", () => ({
  refundAutoEdit: (...a: unknown[]) => refundAutoEdit(...a),
  autoEditRefId: (id: string) => `auto-edit:${id}`,
}));
vi.mock("fs", async (orig) => {
  const actual = await orig<typeof import("fs")>();
  const fake = { ...actual, readFileSync: vi.fn(() => Buffer.from("x")), rmSync: vi.fn(), mkdtempSync: vi.fn((p: string) => `${p}x`) };
  return { ...fake, default: fake };
});

const { autoEditJob, progressStage } = await import("./run");

const payload = { projectId: "p1", userId: "u1", assetId: "a1", templateId: "bold-talker" };
const speech = (n: number) => Array.from({ length: n }, (_, i) => ({ word: `w${i}`, start: 500 + i * 400, end: 800 + i * 400 }));

beforeEach(() => {
  s.words = speech(20);
  s.renderFails = false;
  s.sttError = null;
  s.updates = [];
  s.style = { autoEdit: { templateId: "bold-talker", options: {} } };
  refundAutoEdit.mockClear();
  transcribeCalls.mockClear();
  takeCache.value = null;
  graphics.on = false;
  graphics.calls = [];
  takeCache.writes = 0;
  notify.mockClear();
});

describe("autoEditJob", () => {
  it("saves an editable doc, renders, and completes without refunding", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: false });
    const docUpdate = s.updates.find((u) => u.editorDoc);
    expect(docUpdate).toBeTruthy();
    expect(docUpdate!.warnings).toEqual(["auto_edit_planner_unavailable"]); // Gemini mocked off → fallback plan
    expect(s.updates.at(-1)).toMatchObject({ status: "completed", progress: 100 });
    expect(refundAutoEdit).not.toHaveBeenCalled();
    expect(notify.mock.calls[0]![0].type).toBe("editor_export_complete");
  });

  it("a retryable failure on a non-final attempt rethrows WITHOUT refunding", async () => {
    s.renderFails = true;
    await expect(autoEditJob(payload, { attempt: 1, isFinal: false })).rejects.toThrow();
    expect(refundAutoEdit).not.toHaveBeenCalled();
    expect(s.updates.some((u) => u.status === "failed")).toBe(false);
  });

  it("the final attempt marks failed and refunds", async () => {
    s.renderFails = true;
    await expect(autoEditJob(payload, { attempt: 3, isFinal: true })).rejects.toThrow();
    expect(refundAutoEdit).toHaveBeenCalledWith("u1", "auto-edit:p1", "failed");
    expect(s.updates.at(-1)).toMatchObject({ status: "failed" });
  });

  it("no speech is final on the first attempt, with a plain reason", async () => {
    s.words = [];
    await expect(autoEditJob(payload, { attempt: 1, isFinal: false })).rejects.toThrow();
    expect(refundAutoEdit).toHaveBeenCalledTimes(1);
    expect(String(s.updates.at(-1)!.failureReason)).toMatch(/speech/);
  });
});

describe("autoEditJob — live feed and quick tweaks", () => {
  const meta = () => (s.style as { autoEdit: Record<string, unknown> }).autoEdit;

  it("makes animated graphics only where the worker is set up and the option is on", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: true });
    graphics.on = true;
    await autoEditJob({ ...payload, options: { animatedText: false } as never }, { attempt: 1, isFinal: true });
    expect(graphics.calls).toHaveLength(0);
    await autoEditJob({ ...payload, options: {} as never }, { attempt: 1, isFinal: true });
    expect(graphics.calls).toHaveLength(1);
    expect((meta().run as { graphics: unknown }).graphics).toEqual({ k1: "clip-1" });
  });

  it("hands a tweak the clips already made", async () => {
    graphics.on = true;
    await autoEditJob({ ...payload, options: {} as never }, { attempt: 1, isFinal: true });
    await autoEditJob({ ...payload, refId: "auto-edit:p1:tweak-1", tweak: { n: 1, newBroll: false }, options: { pace: "calm" } as never }, { attempt: 1, isFinal: true });
    expect(graphics.calls.map((c) => c.made)).toEqual([{}, { k1: "clip-1" }]);
  });

  it("writes the live feed and caches the transcript for tweaks", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: false });
    const m = meta();
    expect((m.live as { cuts?: unknown }).cuts).toBeTruthy();
    expect((m.run as { words: unknown[] }).words).toHaveLength(20);
    expect(m.outSec).toBeGreaterThan(0);
  });

  it("a tweak re-uses the cached transcript and keeps the old edit if it fails", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: true });
    transcribeCalls.mockClear();
    s.updates = [];
    s.renderFails = true;
    const tweak = { ...payload, refId: "auto-edit:p1:tweak-1", tweak: { n: 1, newBroll: false }, options: { pace: "calm" } as never };
    await expect(autoEditJob(tweak, { attempt: 3, isFinal: true })).rejects.toThrow();
    expect(transcribeCalls).not.toHaveBeenCalled();
    expect(s.updates.some((u) => u.editorDoc)).toBe(false); // the old doc stays
    expect(s.updates.some((u) => u.status === "failed")).toBe(false);
    expect(s.updates.filter((u) => "status" in u).at(-1)).toMatchObject({ status: "completed" });
    expect(String(meta().tweakError)).toMatch(/weren't charged/);
    expect(refundAutoEdit).toHaveBeenCalledWith("u1", "auto-edit:p1:tweak-1", "tweak-failed");
  });

  it("a successful tweak renders to its own key and saves the new doc", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: true });
    s.updates = [];
    uploadFileToS3.mockClear();
    await autoEditJob({ ...payload, refId: "r", tweak: { n: 2, newBroll: false } }, { attempt: 1, isFinal: true });
    expect((uploadFileToS3.mock.calls.at(-1) as unknown[])[1]).toBe("renders/p1-t2.mp4");
    expect(s.updates.filter((u) => "status" in u).at(-1)).toMatchObject({ status: "completed", editorDoc: expect.anything() });
  });
});

describe("autoEditJob — transcription failures", () => {
  it("a speech-to-text outage says so (not 'error while rendering'), retries, then refunds", async () => {
    s.sttError = "Whisper STT error 429: insufficient_quota";
    await expect(autoEditJob(payload, { attempt: 1, isFinal: false })).rejects.toThrow();
    expect(refundAutoEdit).not.toHaveBeenCalled();
    await expect(autoEditJob(payload, { attempt: 3, isFinal: true })).rejects.toThrow();
    expect(String(s.updates.filter((u) => "failureReason" in u).at(-1)!.failureReason)).toMatch(/Speech-to-text is temporarily unavailable/);
    expect(refundAutoEdit).toHaveBeenCalledTimes(1);
  });
});

describe("autoEditJob — transcript cache from the pick screen's suggestion", () => {
  it("uses the cached take instead of transcribing again", async () => {
    takeCache.value = { words: speech(20), durationSec: 12 };
    await autoEditJob(payload, { attempt: 1, isFinal: true });
    expect(transcribeCalls).not.toHaveBeenCalled();
    expect(s.updates.filter((u) => "status" in u).at(-1)).toMatchObject({ status: "completed" });
  });

  it("fills the cache when it transcribes", async () => {
    await autoEditJob(payload, { attempt: 1, isFinal: true });
    expect(transcribeCalls).toHaveBeenCalledTimes(1);
    expect(takeCache.writes).toBe(1);
  });
});

describe("progressStage", () => {
  it("maps progress to the stage the UI shows", () => {
    expect(progressStage(0)).toBe("transcribing");
    expect(progressStage(25)).toBe("planning");
    expect(progressStage(40)).toBe("broll");
    expect(progressStage(70)).toBe("rendering");
    expect(progressStage(100)).toBe("done");
  });
});
