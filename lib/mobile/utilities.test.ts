import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// TOOL-T6: the free utilities on an Asset, with the web tools' ffmpeg settings,
// the result saved back to Assets.

const gate = vi.fn(async () => ({ auth: { userId: "u1" } }));
vi.mock("@/lib/free-tool-caps", () => ({ freeToolGate: gate }));
const loadOwnedAsset = vi.fn();
const saveResultAsset = vi.fn(async () => "as9");
let run: ((ctx: { generationId: string; progress: (p: number) => void }) => Promise<unknown>) | null = null;
const startEditorJob = vi.fn(async (o: { run: typeof run }) => ((run = o.run), NextResponse.json({ jobId: "g1" }, { status: 202 })));
vi.mock("@/lib/editor/ai-jobs", () => ({
  loadOwnedAsset,
  saveResultAsset,
  startEditorJob,
  jobTempDir: () => ({ dir: "/tmp/util", done: vi.fn() }),
}));
vi.mock("@/utils/s3-upload", () => ({ getAssetReadUrl: vi.fn(async () => "https://s3/signed/in.mp4") }));
const ffmpeg = vi.fn(async () => {});
vi.mock("@/utils/ffmpeg-render", () => ({ runFFmpegWithProgress: ffmpeg }));
vi.mock("fs", async (orig) => ({ ...(await orig<typeof import("fs")>()), default: { ...(await orig<typeof import("fs")>()), existsSync: () => true }, existsSync: () => true }));

const { startUtility } = await import("./utilities");
const req = new NextRequest("http://localhost/api/mobile/v1/jobs", { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  run = null;
  loadOwnedAsset.mockResolvedValue({ id: "a1", s3Key: "uploads/u1/talk.mp4", kind: "video", name: "Talk.mp4", mimeType: "video/mp4", duration: 60 });
});

describe("startUtility", () => {
  it("compresses an owned video with the web's settings and saves the result", async () => {
    const res = await startUtility(req, "u1", { tool: "video-compressor", assetId: "a1", quality: "high", resolution: "720p" });
    expect(res.status).toBe(202);
    expect(gate).toHaveBeenCalledWith(req, "video-compressor");
    expect(startEditorJob).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", toolSlug: "video-compressor", amount: 0 }));
    await run!({ generationId: "g1", progress: vi.fn() });
    expect(ffmpeg.mock.calls[0]![0]).toEqual(["-y", "-i", "https://s3/signed/in.mp4", "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-crf", "32", "-preset", "fast", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", expect.stringMatching(/out\.mp4$/)]);
    expect(saveResultAsset).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", generationId: "g1", toolSlug: "video-compressor", mimeType: "video/mp4", name: "Talk-compressed.mp4" }));
  });

  it("converts to MP3 and balances audio as MP3s", async () => {
    await startUtility(req, "u1", { tool: "mp3-converter", assetId: "a1", quality: "maximum" });
    await run!({ generationId: "g2", progress: vi.fn() });
    expect(ffmpeg.mock.calls[0]![0]).toEqual(expect.arrayContaining(["-vn", "libmp3lame", "-b:a", "320k"]));
    expect(saveResultAsset).toHaveBeenLastCalledWith(expect.objectContaining({ mimeType: "audio/mpeg", name: "Talk.mp3" }));
    await startUtility(req, "u1", { tool: "audio-balancer", assetId: "a1", mode: "left-only" });
    await run!({ generationId: "g3", progress: vi.fn() });
    expect(ffmpeg.mock.calls[1]![0]).toEqual(expect.arrayContaining(["-af", "pan=stereo|c0=c0|c1=c0"]));
    expect(saveResultAsset).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Talk-balanced.mp3" }));
  });

  it("refuses someone else's file, and the daily cap, before starting", async () => {
    loadOwnedAsset.mockResolvedValue(null);
    expect((await startUtility(req, "u1", { tool: "video-compressor", assetId: "theirs" })).status).toBe(404);
    gate.mockResolvedValueOnce(NextResponse.json({ error: "cap" }, { status: 429 }) as never);
    expect((await startUtility(req, "u1", { tool: "mp3-converter", assetId: "a1" })).status).toBe(429);
    expect(startEditorJob).not.toHaveBeenCalled();
  });
});
