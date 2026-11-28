// Editor Phase 9: colour wheels, scopes and point tracking.

import { describe, expect, it } from "vitest";
import { wheelToRgb, validateDoc, type TimelineDoc } from "./types";
import { adjustFilters } from "./video-look";
import { clipGlOps } from "./gl-look";
import { computeScopes } from "./scopes";
import { keyframeIndexes, trackPoint, type GrayFrame } from "./tracker";
import { buildTimelineEdl, buildTimelineXmeml } from "./interchange";

describe("colour wheels", () => {
  it("pushes the channel the wheel points at and pulls the opposite ones", () => {
    const [r, g, b] = wheelToRgb({ hue: 0, amount: 1 });
    expect(r).toBeCloseTo(0.3);
    expect(g).toBeLessThan(0);
    expect(b).toBeLessThan(0);
    expect(wheelToRgb({ hue: 120, amount: 0.5 })[1]).toBeCloseTo(0.15);
    expect(wheelToRgb(undefined)).toEqual([0, 0, 0]);
  });

  it("exports one colorbalance the GPU preview also understands", () => {
    const adjust = { brightness: 0, contrast: 1, saturation: 1, warmth: 0, grade: { shadows: { hue: 200, amount: 0.5 }, highlights: { hue: 40, amount: 0.4 } } };
    const f = adjustFilters(adjust);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatch(/^colorbalance=rs=.*:rh=.*:bh=/);
    expect(clipGlOps({ adjust })).toEqual([expect.objectContaining({ kind: "colorbalance" })]);
  });

  it("validates wheel values", () => {
    const d = (grade: unknown): TimelineDoc => ({
      version: 1, aspect: "9:16", fps: 30,
      tracks: { video: [{ type: "video", id: "v", assetId: "a", timelineStart: 0, duration: 1, srcIn: 0, volume: 1, muted: false, adjust: { brightness: 0, contrast: 1, saturation: 1, warmth: 0, grade } as never }], text: [], audio: [], image: [], caption: [], overlay: [] },
    });
    expect(validateDoc(d({ mids: { hue: 90, amount: 0.3 } }))).toBeNull();
    expect(validateDoc(d({ mids: { hue: 400, amount: 0.3 } }))).toMatch(/grade/);
  });
});

describe("scopes", () => {
  it("counts brightness, puts a grey frame in the vectorscope centre", () => {
    const w = 4, h = 2;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) px.set([128, 128, 128, 255], i * 4);
    const s = computeScopes(px, w, h, 4);
    expect(s.histogram[32]).toBe(8);
    expect(s.vectorscope[32 * 64 + 32]).toBe(8);
    expect(s.waveform[0 * 64 + 32]).toBe(2);
  });

  it("puts pure red toward the red corner of the vectorscope", () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255]);
    const s = computeScopes(px, 1, 1, 1);
    const idx = s.vectorscope.findIndex((v) => v > 0);
    const x = idx % 64, y = Math.floor(idx / 64);
    expect(x).toBeLessThan(32); // Cb < 0
    expect(y).toBeLessThan(32); // Cr > 0 (up)
  });
});

describe("point tracking", () => {
  /** A dark frame with a bright 6×6 square at (sx, sy). */
  const frame = (sx: number, sy: number): GrayFrame => {
    const width = 80, height = 60;
    const data = new Uint8Array(width * height).fill(20);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) data[(sy + y) * width + sx + x] = 230;
    return { data, width, height };
  };

  it("follows a moving square", () => {
    const frames = Array.from({ length: 12 }, (_, i) => frame(10 + i * 3, 20 + i));
    const pts = trackPoint(frames, 13, 23, { radius: 5, search: 6 });
    expect(pts).toHaveLength(12);
    expect(pts[11]!.x).toBeCloseTo(13 + 33, -0.5);
    expect(pts[11]!.y).toBeCloseTo(23 + 11, -0.5);
  });

  it("spreads keyframes evenly within the cap", () => {
    expect(keyframeIndexes(5, 20)).toEqual([0, 1, 2, 3, 4]);
    const k = keyframeIndexes(100, 20);
    expect(k).toHaveLength(20);
    expect(k[0]).toBe(0);
    expect(k[19]).toBe(99);
  });
});

describe("timeline exchange (XML / EDL)", () => {
  const d: TimelineDoc = {
    version: 1, aspect: "9:16", fps: 25,
    tracks: {
      video: [
        { type: "video", id: "a", assetId: "A", timelineStart: 0, duration: 2, srcIn: 10, volume: 1, muted: false },
        { type: "video", id: "b", assetId: "B", timelineStart: 2, duration: 1, srcIn: 0, volume: 1, muted: false, speed: 2 },
      ],
      overlay: [{ type: "overlay", id: "o", assetId: "A", timelineStart: 0.5, duration: 1, srcIn: 3, volume: 1, muted: false, x: 0.5, y: 0.5, scalePct: 0.3, lane: 0 }],
      audio: [{ type: "audio", id: "m", assetId: "M", timelineStart: 0, duration: 3, srcIn: 0, volume: 1 }],
      text: [], image: [], caption: [],
    },
  };
  const names = (id: string) => `${id}.mp4`;

  it("writes every clip with source in/out on its own track", () => {
    const xml = buildTimelineXmeml(d, "My <cut>", names);
    expect(xml).toContain("<name>My &lt;cut&gt;</name>");
    expect(xml).toContain("<timebase>25</timebase>");
    // video: main + overlay lane; audio: main's sound, overlay's sound, music
    expect(xml.match(/<track>/g)).toHaveLength(5);
    expect(xml.match(/<sourcetrack>/g)).toHaveLength(4); // a, b, o and the music clip
    expect(xml).toContain("<in>250</in>");
    expect(xml).toContain("<out>300</out>");
    expect(xml).toContain("<value>200</value>"); // 2x speed
    expect(xml.match(/<pathurl>/g)).toHaveLength(3); // each file declared once
  });

  it("writes a CMX 3600 EDL of the main lane", () => {
    const edl = buildTimelineEdl(d, "My cut", names);
    expect(edl).toContain("001  AX0001   AA/V  C        00:00:10:00 00:00:12:00 00:00:00:00 00:00:02:00");
    expect(edl).toContain("002  AX0002   AA/V  C        00:00:00:00 00:00:02:00 00:00:02:00 00:00:03:00");
    expect(edl).toContain("* FROM CLIP NAME: B.mp4");
    expect(edl).toContain("M2   AX0002     50.0 00:00:00:00");
  });
});
