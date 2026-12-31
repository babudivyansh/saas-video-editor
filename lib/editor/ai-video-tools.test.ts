// Editor Phase 7 AI video tools: the pure pieces — prices, the reframe path
// as focus keyframes, the moving focus in preview and export, auto-enhance,
// and alpha WebM inputs.

import { describe, expect, it } from "vitest";
import { buildFilterGraph, fillFilters, focusExpr, parseProbe, type ClipInput } from "./filtergraph";
import { focusAt, validateDoc, MAX_FOCUS_KEYFRAMES, type TimelineDoc, type VideoClip } from "./types";
import { splitVideoClip, trimAtPlayhead, focusKeyframesWindow } from "./doc-utils";
import { cropToFocusKeyframes } from "./reframe-focus";
import { autoEnhanceAdjust, autoEnhanceTarget } from "./color-match";
import {
  bgRemovalCredits, upscaleCredits, upscaleOutputSize, UPSCALE_USD_PER_MP, upscaleCostUsd, USD_PER_CREDIT_FLOOR,
} from "./ai-video-pricing";

const clip = (o: Partial<VideoClip> = {}): VideoClip => ({
  type: "video", id: "c1", assetId: "a1", timelineStart: 0, duration: 4, srcIn: 0, volume: 1, muted: false, ...o,
});
const doc = (video: VideoClip[]): TimelineDoc => ({
  version: 1, aspect: "9:16", fps: 30, tracks: { video, text: [], audio: [], image: [], caption: [], overlay: [] },
});
const path3 = [{ t: 0, x: 0.2, y: 0.5 }, { t: 2, x: 0.8, y: 0.5 }, { t: 4, x: 0.5, y: 0.5 }];

describe("focusAt", () => {
  it("falls back to the static focus without keyframes", () => {
    expect(focusAt(clip({ focusX: 0.3 }), 1)).toEqual({ x: 0.3, y: 0.5 });
  });
  it("interpolates linearly and holds the ends", () => {
    const c = clip({ focusKeyframes: path3 });
    expect(focusAt(c, -1)).toEqual({ x: 0.2, y: 0.5 });
    expect(focusAt(c, 1).x).toBeCloseTo(0.5);
    expect(focusAt(c, 3).x).toBeCloseTo(0.65);
    expect(focusAt(c, 10)).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe("validateDoc focusKeyframes", () => {
  it("accepts a sorted path in range", () => {
    expect(validateDoc(doc([clip({ focusKeyframes: path3 })]))).toBeNull();
  });
  it("rejects unsorted, out-of-range or too many keyframes", () => {
    expect(validateDoc(doc([clip({ focusKeyframes: [path3[1]!, path3[0]!] })]))).toBe("video clip invalid focusKeyframes");
    expect(validateDoc(doc([clip({ focusKeyframes: [{ t: 0, x: 1.2, y: 0.5 }] })]))).toBe("video clip invalid focusKeyframes");
    const many = Array.from({ length: MAX_FOCUS_KEYFRAMES + 1 }, (_, i) => ({ t: i / 10, x: 0.5, y: 0.5 }));
    expect(validateDoc(doc([clip({ focusKeyframes: many })]))).toBe("video clip invalid focusKeyframes");
  });
});

describe("splitting and trimming keep the camera path in place", () => {
  it("each half of a split moves exactly as before", () => {
    const whole = clip({ focusKeyframes: path3 });
    const [left, right] = splitVideoClip(whole, 1, "c2")!;
    expect(focusAt(left, 0.5).x).toBeCloseTo(focusAt(whole, 0.5).x);
    expect(right.focusKeyframes![0]!.t).toBe(0);
    expect(focusAt(right, 0).x).toBeCloseTo(0.5); // was t=1
    expect(focusAt(right, 2).x).toBeCloseTo(0.65); // was t=3
  });
  it("a left trim re-bases the path", () => {
    const next = trimAtPlayhead(clip({ focusKeyframes: path3 }), 2, "left")!;
    expect(focusAt(next, 0).x).toBeCloseTo(0.8);
    expect(focusAt(next, 1).x).toBeCloseTo(0.65);
  });
  it("is a no-op without keyframes", () => {
    expect(focusKeyframesWindow(clip(), 0, 1)).toBeUndefined();
  });
});

describe("export: a moving focus becomes a time-varying crop", () => {
  it("builds the same piecewise curve as focusAt", () => {
    expect(focusExpr(path3, "x")).toBe("if(lt(t,0),0.2,if(lt(t,2),0.2+(0.6)*(t-0)/2,if(lt(t,4),0.8+(-0.3)*(t-2)/2,0.5)))");
    expect(fillFilters({ focusKeyframes: path3 }, 1080, 1920)[1]).toMatch(/^crop=1080:1920:x='\(in_w-out_w\)\*\(if\(/);
  });
  it("lands in the clip's chain after the re-timing", () => {
    const assets = new Map<string, ClipInput>([["a1", { filePath: "/tmp/a1.mp4", hasAudio: false }]]);
    const { filterComplex } = buildFilterGraph({ doc: doc([clip({ focusKeyframes: path3 })]), assets, textFiles: new Map(), outputPath: "/tmp/o.mp4" });
    expect(filterComplex).toMatch(/setpts=PTS-STARTPTS,fps=30,trim=duration=4,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:x='/);
  });
  it("decodes an alpha WebM with libvpx", () => {
    const assets = new Map<string, ClipInput>([["a1", { filePath: "/tmp/a1.webm", hasAudio: false, vp9Alpha: true }]]);
    const { args } = buildFilterGraph({ doc: doc([clip()]), assets, textFiles: new Map(), outputPath: "/tmp/o.mp4" });
    const i = args.indexOf("/tmp/a1.webm");
    expect(args.slice(i - 3, i + 1)).toEqual(["-c:v", "libvpx-vp9", "-i", "/tmp/a1.webm"]);
  });
});

describe("parseProbe", () => {
  it("flags VP9 with alpha_mode 1", () => {
    const stderr = [
      "Input #0, matroska,webm, from 'cut.webm':",
      "  Stream #0:0: Video: vp9 (Profile 0), yuv420p(tv), 1080x1920, SAR 1:1 DAR 9:16, 30 fps",
      "    Metadata:",
      "      alpha_mode      : 1",
      "  Stream #0:1: Audio: opus, 48000 Hz, stereo",
    ].join("\n");
    expect(parseProbe(stderr)).toEqual({ hasAudio: true, vp9Alpha: true });
  });
  it("leaves an ordinary MP4, and VP9 without alpha, alone", () => {
    expect(parseProbe("  Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080\n")).toEqual({ hasAudio: false, vp9Alpha: false });
    expect(parseProbe("  Stream #0:0: Video: vp9 (Profile 0), yuv420p, 1080x1920\n")).toEqual({ hasAudio: false, vp9Alpha: false });
  });
});

describe("cropToFocusKeyframes", () => {
  // A 9:16 window out of 16:9 footage: 0.316 of the width, full height.
  const win = { w: 0.316, h: 1 };
  it("maps the crop window's centre to the fill focus", () => {
    const kfs = cropToFocusKeyframes([
      { tSec: 0, x: 0, y: 0, w: 0.316, h: 1 },
      { tSec: 1, x: 0.342, y: 0, w: 0.316, h: 1 },
      { tSec: 2, x: 0.684, y: 0, w: 0.316, h: 1 },
      { tSec: 3, x: 0, y: 0, w: 0.316, h: 1 },
    ], win);
    // The midpoint of the straight 0 → 1 move is implied, so it goes.
    expect(kfs).toEqual([{ t: 0, x: 0, y: 0.5 }, { t: 2, x: 1, y: 0.5 }, { t: 3, x: 0, y: 0.5 }]);
  });
  it("collapses a held frame to its two ends", () => {
    const hold = [0, 2.7, 3.5, 3.8, 8].map((tSec) => ({ tSec, x: 0.452, y: 0, w: 0.316, h: 1 }));
    expect(cropToFocusKeyframes(hold, win).map((k) => k.t)).toEqual([0, 8]);
  });
  it("divides source time by the clip's speed and drops repeats", () => {
    const kfs = cropToFocusKeyframes([
      { tSec: 0, x: 0.1, y: 0, w: 0.316, h: 1 },
      { tSec: 0, x: 0.2, y: 0, w: 0.316, h: 1 },
      { tSec: 4, x: 0.2, y: 0, w: 0.316, h: 1 },
    ], win, 2);
    expect(kfs.map((k) => k.t)).toEqual([0, 2]);
  });
});

describe("auto-enhance colour", () => {
  it("lifts a dark, flat, washed-out clip and leaves a good one alone", () => {
    const dull = autoEnhanceAdjust({ y: 80, spread: 110, sat: 15, u: 128, v: 128 });
    expect(dull.brightness).toBeGreaterThan(0);
    expect(dull.contrast).toBeGreaterThan(1);
    expect(dull.saturation).toBeGreaterThan(1);
    const good = autoEnhanceAdjust({ y: 118, spread: 180, sat: 45, u: 128, v: 128 });
    expect(good).toEqual({ brightness: 0, contrast: 1, saturation: 1, warmth: 0 });
  });
  it("nudges, never grades: a bright, near-grey screen recording keeps its colour", () => {
    // Measured from a real clip in the browser check (2026-12-02): it got saturation 2 and warmth -0.5 before the limits.
    const a = autoEnhanceAdjust({ y: 191.8, spread: 177.5, sat: 7.2, u: 124.9, v: 130.6 });
    expect(a.saturation).toBe(1);
    expect(a.warmth).toBe(0);
    expect(a.brightness).toBe(-0.12);
  });
  it("removes half a colour cast", () => {
    const t = autoEnhanceTarget({ y: 118, spread: 180, sat: 45, u: 120, v: 140 });
    expect(t.u).toBe(124);
    expect(t.v).toBe(134);
  });
});

describe("prices", () => {
  it("upscale scales with output megapixels and stays at ~3x cost", () => {
    expect(upscaleOutputSize(1280, 720, "1080p")).toEqual({ w: 1920, h: 1080 });
    const usd = upscaleCostUsd(1280, 720, 10, 30, "1080p");
    expect(usd).toBeCloseTo(((1920 * 1080) / 1e6) * 300 * UPSCALE_USD_PER_MP);
    expect(upscaleCredits(1280, 720, 10, 30, "1080p") * USD_PER_CREDIT_FLOOR).toBeGreaterThanOrEqual(usd * 3 - 1e-9);
    expect(upscaleCredits(320, 180, 0.1, 30, "1080p")).toBe(2);
  });
  it("background removal is billed per 30 frames", () => {
    expect(bgRemovalCredits(1, 30)).toBe(2);
    expect(bgRemovalCredits(10, 30)).toBe(Math.ceil((10 * 0.0225 * 3) / USD_PER_CREDIT_FLOOR));
  });
});
