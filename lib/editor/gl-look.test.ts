// The GPU preview's colour ops come from the export's own ffmpeg chains.

import { describe, expect, it } from "vitest";
import { clipGlOps, parseGlOps } from "./gl-look";
import { FILTER_PRESETS } from "./types";

describe("parseGlOps", () => {
  it("reads eq, colorbalance and greyscale with ffmpeg defaults", () => {
    expect(parseGlOps("eq=saturation=1.5:contrast=1.1,colorbalance=rs=0.1:bm=-0.2,hue=s=0,scale=2:2")).toEqual([
      { kind: "eq", brightness: 0, contrast: 1.1, saturation: 1.5 },
      { kind: "colorbalance", shadows: [0.1, 0, 0], mids: [0, 0, -0.2], highlights: [0, 0, 0] },
      { kind: "gray" },
    ]);
  });

  it("parses every filter preset the export ships without dropping its colour steps", () => {
    for (const [key, p] of Object.entries(FILTER_PRESETS)) {
      if (!p.ffmpeg) continue;
      const steps = p.ffmpeg.split(",").filter((f) => /^(eq|colorbalance|hue=s=0)/.test(f)).length;
      expect(parseGlOps(p.ffmpeg), key).toHaveLength(steps);
    }
  });
});

describe("clipGlOps", () => {
  it("is empty for an untouched clip", () => {
    expect(clipGlOps({})).toEqual([]);
  });

  it("chains the preset, then the fine-tune, in export order", () => {
    const ops = clipGlOps({ filter: "mono", adjust: { brightness: 0.1, contrast: 1, saturation: 1, warmth: 0.5 } });
    expect(ops.map((o) => o.kind)).toEqual(["gray", "eq", "eq", "colorbalance"]);
  });
});

describe("sharpen and vignette", () => {
  it("parses the export's unsharp and vignette into GPU ops", () => {
    const ops = clipGlOps({ adjust: { brightness: 0, contrast: 1, saturation: 1, warmth: 0, sharpen: 0.5, vignette: 1 } });
    expect(ops).toEqual([{ kind: "sharpen", amount: 0.75 }, { kind: "vignette", angle: 1 }]);
  });
});
