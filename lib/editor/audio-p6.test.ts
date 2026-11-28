// Editor Phase 6: beat detection and loudness normalising.

import { describe, expect, it } from "vitest";
import { detectOnsets } from "./doc-utils";
import { validateDoc, type TimelineDoc } from "./types";
import { buildFilterGraph } from "./filtergraph";

/** A 50 peaks/s envelope with a hit every `every` seconds over quiet noise. */
function beatEnvelope(seconds: number, every: number): Float32Array {
  const pps = 50;
  const out = new Float32Array(seconds * pps);
  for (let i = 0; i < out.length; i++) out[i] = 0.05 + 0.01 * Math.sin(i * 1.7);
  for (let t = every; t < seconds; t += every) {
    const i = Math.round(t * pps);
    out[i] = 0.9;
    out[i + 1] = 0.6;
    out[i + 2] = 0.3;
  }
  return out;
}

describe("detectOnsets", () => {
  it("finds each hit of a steady beat", () => {
    const onsets = detectOnsets(beatEnvelope(8, 0.5), 50);
    expect(onsets.length).toBeGreaterThanOrEqual(14);
    expect(onsets[0]).toBeCloseTo(0.5, 1);
    for (let i = 1; i < onsets.length; i++) expect(onsets[i]! - onsets[i - 1]!).toBeCloseTo(0.5, 1);
  });

  it("finds nothing in steady sound and respects the window", () => {
    expect(detectOnsets(new Float32Array(400).fill(0.3), 50)).toEqual([]);
    expect(detectOnsets(beatEnvelope(8, 0.5), 50, { from: 2, to: 4 }).every((t) => t >= 2 && t <= 4)).toBe(true);
  });
});

describe("loudness normalising", () => {
  const doc = (normalizeAudio?: boolean): TimelineDoc => ({
    version: 1, aspect: "9:16", fps: 30, ...(normalizeAudio ? { normalizeAudio } : {}),
    tracks: { video: [{ type: "video", id: "v", assetId: "a", timelineStart: 0, duration: 2, srcIn: 0, volume: 1, muted: false }], text: [], audio: [], image: [], caption: [], overlay: [] },
  });
  const graph = (d: TimelineDoc) => {
    const { args } = buildFilterGraph({ doc: d, assets: new Map([["a", { filePath: "/tmp/a.mp4", hasAudio: true }]]), textFiles: new Map(), outputPath: "/tmp/o.mp4" });
    return { g: args[args.indexOf("-filter_complex") + 1]!, map: args[args.lastIndexOf("-map") + 1] };
  };

  it("adds one loudnorm pass at the end of the mix when asked", () => {
    expect(graph(doc()).g).not.toContain("loudnorm");
    const on = graph(doc(true));
    expect(on.g).toContain("loudnorm=I=-14:TP=-1.5:LRA=11[anorm]");
    expect(on.map).toBe("[anorm]");
    expect(validateDoc(doc(true))).toBeNull();
  });
});
