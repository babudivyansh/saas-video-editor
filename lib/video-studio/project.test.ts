import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkLongSettings, checkScenes, chainedFrom, fitSeconds, frameSize, priceScene, type LongSettings, type Scene } from "./project";
import { joinArgs } from "./join-graph";
import { ffmpegBinaryInfo, getMediaDimensions, getMediaDurationSec } from "@/utils/ffmpeg-render";

const settings: LongSettings = { idea: "A bakery", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: true, chain: true };
const scene = (id: string, seconds = 15, o: Partial<Scene> = {}): Scene => ({ id, seconds, prompt: "Bread", assetId: null, ...o });
const list = (n: number) => Array.from({ length: n }, (_, i) => scene(`s${i}`));
const price = (s: LongSettings, scenes: Scene[]) => scenes.reduce((n, _, i) => n + priceScene(s, scenes, i).credits, 0);

describe("long video prices", () => {
  it("matches the PRD", () => {
    expect(price(settings, list(2))).toBe(36);
    expect(price(settings, list(3))).toBe(54);
    const minimax = { ...settings, modelId: "minimax-h3-max-turbo", quality: "768p" as const };
    expect([price(minimax, list(2)), price(minimax, list(3))]).toEqual([46, 69]);
    const shot = (modelId: string, quality: LongSettings["quality"], s: number) => price({ ...settings, way: "continuous", modelId, quality }, [scene("a", s)]);
    expect([shot("kling-4.5-preview", "480p", 30), shot("kling-4.5-preview", "480p", 45), shot("muse-video-2", "720p", 30)]).toEqual([76, 114, 92]);
  });
  it("is free for the user's own media, which also breaks the chain", () => {
    const scenes = [scene("a"), scene("b", 15, { assetId: "photo" }), scene("c")];
    expect(priceScene(settings, scenes, 1)).toEqual({ credits: 0, costUsd: 0 });
    expect([0, 1, 2].map((i) => chainedFrom(scenes, i, true))).toEqual([null, null, null]);
    expect(chainedFrom(list(2), 1, true)?.id).toBe("s0");
  });
});

describe("what a long video may be", () => {
  const raw = { ...settings, targetSeconds: 30 };
  it("needs Creator, and Pro for one shot", () => {
    expect(checkLongSettings(raw, "free")).toMatchObject({ ok: false, requiredTier: "creator" });
    expect(checkLongSettings(raw, "creator").ok).toBe(true);
    const shot = { ...raw, way: "continuous", modelId: "muse-video-2", quality: "720p" };
    expect(checkLongSettings(shot, "creator")).toMatchObject({ ok: false, requiredTier: "pro" });
    expect(checkLongSettings(shot, "pro").ok).toBe(true);
    expect(checkLongSettings({ ...shot, targetSeconds: 45 }, "pro").ok).toBe(false);
  });
  it("refuses other lengths, other models and dearer qualities", () => {
    expect(checkLongSettings({ ...raw, targetSeconds: 60 }, "pro").ok).toBe(false);
    expect(checkLongSettings({ ...raw, modelId: "muse-video-2" }, "pro").ok).toBe(false);
    expect(checkLongSettings({ ...raw, modelId: "minimax-h3-max-turbo", quality: "1080p" }, "creator")).toMatchObject({ ok: false, requiredTier: "pro" });
  });
  it("lets a list be half-finished while editing, but not when making it", () => {
    const half = [scene("a", 5, { prompt: "" })];
    expect(checkScenes(half, settings, 30, false).ok).toBe(true);
    expect(checkScenes(half, settings, 30, true).ok).toBe(false);
    expect(checkScenes([scene("a"), scene("b", 10)], settings, 30, true)).toMatchObject({ error: expect.stringContaining("25 seconds") });
    expect(checkScenes(list(2), settings, 30, true).ok).toBe(true);
  });
  it("refuses damaged lists", () => {
    for (const bad of [null, [], [scene("a"), scene("a")], [scene("a", 7)], Array.from({ length: 7 }, (_, i) => scene(`s${i}`, 5))]) expect(checkScenes(bad, settings, 30, false).ok).toBe(false);
  });
  it("makes any written lengths add up", () => {
    for (const target of [30, 45]) for (const lengths of [[], [30], [15, 15, 15, 15], [4, 4], [7, 8, 9, 10], Array(12).fill(5), [0, 0, 0]]) {
      const out = fitSeconds(lengths, target);
      expect(out.reduce((a, b) => a + b, 0)).toBe(target);
      expect(out.every((n) => [5, 10, 15].includes(n))).toBe(true);
    }
  });
  it("sizes the frame from shape and quality", () => {
    expect(frameSize("9:16", "720p")).toEqual({ w: 720, h: 1280 });
    expect(frameSize("16:9", "1080p")).toEqual({ w: 1920, h: 1080 });
    expect(Object.values(frameSize("21:9", "480p")).every((n) => n % 2 === 0)).toBe(true);
  });
});

describe("joining real files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-join-"));
  const bin = ffmpegBinaryInfo().path;
  const run = (...a: string[]) => execFileSync(bin, ["-y", "-v", "error", ...a], { stdio: "pipe" });
  const f = (n: string) => path.join(dir, n);
  const loudness = (at: number) => Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync(bin, ["-hide_banner", "-ss", String(at), "-t", "1.5", "-i", f("out.mp4"), "-af", "volumedetect", "-f", "null", "-"]).stderr.toString())![1]);
  beforeAll(() => {
    run("-f", "lavfi", "-i", "color=c=red:s=180x320:d=3:r=24", "-f", "lavfi", "-i", "sine=f=440:d=3", "-af", "volume=-30dB", "-pix_fmt", "yuv420p", f("quiet.mp4"));
    // Wider, shorter than its scene, a different rate, and loud.
    run("-f", "lavfi", "-i", "color=c=green:s=320x180:d=2:r=30", "-f", "lavfi", "-i", "sine=f=660:d=2", "-af", "volume=10dB", "-pix_fmt", "yuv420p", f("loud.mp4"));
    run("-f", "lavfi", "-i", "color=c=blue:s=300x300", "-frames:v", "1", f("photo.jpg"));
  }, 60_000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("gives the exact length, one size, and even sound", async () => {
    const args = joinArgs([
      { file: f("quiet.mp4"), kind: "video", seconds: 3, hasAudio: true },
      { file: f("photo.jpg"), kind: "image", seconds: 2, hasAudio: false },
      { file: f("loud.mp4"), kind: "video", seconds: 3, hasAudio: true },
    ], { w: 180, h: 320 }, f("out.mp4"), ["-metadata", "comment=AI-generated"]);
    run(...args.slice(1));
    expect(Math.abs((await getMediaDurationSec(f("out.mp4"))) - 8)).toBeLessThan(0.5);
    expect(await getMediaDimensions(f("out.mp4"))).toEqual({ w: 180, h: 320 });
    // 40 dB apart going in.
    expect(Math.abs(loudness(1) - loudness(5.2))).toBeLessThan(6);
    const colour = (at: number) => [...execFileSync(bin, ["-v", "error", "-ss", String(at), "-i", f("out.mp4"), "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdio: "pipe" })];
    const strongest = (at: number) => { const c = colour(at); return c.indexOf(Math.max(...c)); };
    // Red, blue, then green held to the end of its scene.
    expect([1, 4, 7.7].map(strongest)).toEqual([0, 2, 1]);
  }, 60_000);
});
