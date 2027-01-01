import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const geminiJson = vi.fn();
vi.mock("@/lib/autoclip-ai/gemini", () => ({ geminiJson }));
const send = vi.fn();
vi.mock("@/lib/reframe", () => ({ rekognition: { send } }));
const alertStaff = vi.fn(async () => true);
vi.mock("@/lib/admin/staff-alerts", () => ({ alertStaff }));
const config = { stage: "admins", dailyCapUsd: 25, pausedUntil: null as string | null };
const setVideoStudioConfig = vi.fn(async (p: object) => Object.assign(config, p));
vi.mock("@/lib/video-studio/rollout", () => ({ getVideoStudioConfig: async () => config, setVideoStudioConfig }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { judge, frameTimes, scanVideo } = await import("./scan");
const { pauseEnd } = await import("./misuse");
const { checkPrompt } = await import("./classify");
const { isBalanceOut, pauseForBalance, watchBudget } = await import("./guard");
const { labelVideo, lastFrame, provenanceArgs, provenanceText } = await import("./label");
const { buildReport } = await import("./report");
const { ffmpegBinaryInfo } = await import("@/utils/ffmpeg-render");

beforeEach(() => { vi.clearAllMocks(); config.pausedUntil = null; });

describe("content scan", () => {
  it("flags on confident labels, but not on everyday ones", () => {
    expect(judge([{ name: "Explicit Nudity", confidence: 95 }]).flagged).toBe(true);
    expect(judge([{ name: "Explicit Nudity", confidence: 70 }]).flagged).toBe(false);
    expect(judge([{ name: "Alcohol", confidence: 99 }]).flagged).toBe(false);
  });
  it("looks all through a clip, and more often in a long one", () => {
    expect(frameTimes(5)).toEqual([0.5, 1.5, 2.5, 3.5, 4.5]);
    expect(frameTimes(45, 9).at(-1)).toBeLessThan(45);
  });
});

describe("repeat refusals", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const ago = (...hours: number[]) => hours.map((h) => new Date(now.getTime() - h * 3_600_000));
  it("pauses for 24 hours from the third in a day", () => {
    expect(pauseEnd(ago(1, 2), now)).toBeNull();
    expect(pauseEnd(ago(1, 2, 20), now)).toEqual(new Date(now.getTime() + 23 * 3_600_000));
    expect(pauseEnd(ago(1, 2, 30), now)).toBeNull();
  });
  it("ends on time, however old the earlier ones are", () => {
    expect(pauseEnd(ago(25, 26, 27), now)).toBeNull();
    expect(pauseEnd(ago(20, 21, 43), now)).toEqual(new Date(now.getTime() + 4 * 3_600_000));
  });
});

describe("prompt check", () => {
  it("refuses what the second look finds, with a reason for the user", async () => {
    geminiJson.mockResolvedValue({ problem: "real_person" });
    expect(await checkPrompt("A famous minister dancing at a wedding")).toMatchObject({ allowed: false, reason: expect.stringMatching(/real, named person/) });
  });
  it("doesn't block everyone when the second look is down", async () => {
    geminiJson.mockResolvedValue(null);
    expect(await checkPrompt("A cat surfing")).toEqual({ allowed: true });
  });
  it("needs no second look for an obvious one", async () => {
    expect((await checkPrompt("a nude woman")).allowed).toBe(false);
    expect(geminiJson).not.toHaveBeenCalled();
  });
});

describe("money guards", () => {
  it("tells staff at 80% and at 100%, and not before", async () => {
    await watchBudget(10, 25, false);
    expect(alertStaff).not.toHaveBeenCalled();
    await watchBudget(20, 25, false);
    await watchBudget(24, 25, true);
    expect((alertStaff.mock.calls as unknown as [string][]).map(([k]) => k.split(":").at(-1))).toEqual(["80", "100"]);
  });
  it("pauses once when the provider's balance is empty", async () => {
    expect(isBalanceOut(new Error('fal.ai submit error 403: {"detail":"User is locked. Reason: Exhausted balance."}'))).toBe(true);
    expect(isBalanceOut(new Error("fal.ai submit error 422: bad prompt"))).toBe(false);
    await pauseForBalance();
    await pauseForBalance();
    expect(setVideoStudioConfig).toHaveBeenCalledTimes(1);
    expect(Date.parse(config.pausedUntil!)).toBeGreaterThan(Date.now());
  });
});

describe("report", () => {
  it("counts a failed clip's provider cost against the margin", () => {
    const g = { modelId: "grok-imagine-1.5-lite", reachedProvider: true, credits: 6, costUsd: 0.15 };
    const r = buildReport([{ ...g, status: "done", count: 1 }, { ...g, status: "failed", count: 1 }, { ...g, status: "queued", reachedProvider: false, count: 1 }]).find((m) => m.modelId === g.modelId)!;
    expect(r).toMatchObject({ made: 1, failed: 1, running: 1, creditsKept: 6, creditsRefunded: 6, costUsd: 0.3 });
    expect(r.margin).toBeCloseTo((6 * 0.0784) / 0.3, 1);
  });
});

describe("AI label, in a real file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-label-"));
  const raw = path.join(dir, "raw.mp4"), out = path.join(dir, "out.mp4"), again = path.join(dir, "again.mp4");
  const bin = ffmpegBinaryInfo().path;
  const read = (f: string) => { try { execFileSync(bin, ["-hide_banner", "-i", f], { stdio: "pipe" }); return ""; } catch (e) { return String((e as { stderr: Buffer }).stderr); } };
  beforeAll(() => { execFileSync(bin, ["-y", "-f", "lavfi", "-i", "color=c=blue:s=360x640:d=1:r=10", "-f", "lavfi", "-i", "sine=d=1", "-shortest", "-pix_fmt", "yuv420p", raw], { stdio: "pipe" }); });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const record = { clipIds: ["job1"], models: ["Grok Imagine 1.5 Lite"], date: new Date("2027-01-02T00:00:00Z") };

  it("marks the picture and keeps the sound, with a record in the file", async () => {
    await labelVideo(raw, out, record);
    const info = read(out);
    expect(info).toMatch(/AI-generated with Clipiro; clip=job1; model=Grok Imagine 1\.5 Lite; date=2027-01-02/);
    expect(info).toMatch(/Audio: aac/);
    const corner = (f: string) => execFileSync(bin, ["-v", "error", "-ss", "0.5", "-i", f, "-frames:v", "1", "-vf", "crop=120:40:iw-130:10", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { stdio: "pipe" });
    expect(Math.max(...corner(out)) - Math.max(...corner(raw))).toBeGreaterThan(80);
  }, 30_000);
  it("can be written back after a re-encode drops it", async () => {
    execFileSync(bin, ["-y", "-i", raw, ...provenanceArgs(provenanceText(record)), again], { stdio: "pipe" });
    expect(read(again)).toMatch(/clip=job1/);
  }, 30_000);
  it("saves the last picture, and scans frames from all through the clip", async () => {
    const frame = path.join(dir, "last.jpg");
    await lastFrame(raw, frame);
    expect(fs.statSync(frame).size).toBeGreaterThan(500);
    send.mockResolvedValueOnce({ ModerationLabels: [] }).mockResolvedValueOnce({ ModerationLabels: [{ Name: "Explicit Nudity", Confidence: 97 }] }).mockResolvedValue({ ModerationLabels: [] });
    expect((await scanVideo(raw, 1, dir)).flagged).toBe(true);
    expect(send).toHaveBeenCalledTimes(5);
    send.mockRejectedValue(new Error("scanner down"));
    await expect(scanVideo(raw, 1, dir)).rejects.toThrow("scanner down");
  }, 30_000);
});
