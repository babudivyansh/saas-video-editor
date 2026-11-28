// Editor Phase 5: every preset is reachable from a category and has a preview.

import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { EFFECT_CATEGORIES, EFFECT_PRESETS, FILTER_CATEGORIES, FILTER_PRESETS, TRANSITION_PRESETS } from "./types";
import { parseGlOps } from "./gl-look";

const css = fs.readFileSync(path.join(__dirname, "../../app/dashboard/editor/editor-theme.css"), "utf8");

describe("Phase 5 presets", () => {
  it("puts every filter in a category, and the GPU preview understands every colour step", () => {
    const listed = new Set(FILTER_CATEGORIES.flatMap((c) => c.keys));
    for (const [key, p] of Object.entries(FILTER_PRESETS)) {
      expect(listed.has(key as keyof typeof FILTER_PRESETS), key).toBe(true);
      if (p.ffmpeg) expect(parseGlOps(p.ffmpeg).length, key).toBe(p.ffmpeg.split(",").length);
    }
  });

  it("puts every effect in a category with a preview class defined in the editor CSS", () => {
    const listed = new Set(EFFECT_CATEGORIES.flatMap((c) => c.keys));
    for (const [key, p] of Object.entries(EFFECT_PRESETS)) {
      if (key === "none") continue;
      expect(listed.has(key as keyof typeof EFFECT_PRESETS), key).toBe(true);
      expect(css, key).toContain(`.${p.previewClass} {`);
    }
  });

  it("gives every exported transition a picker animation", () => {
    for (const [key, p] of Object.entries(TRANSITION_PRESETS)) {
      if (!p.xfade) continue;
      expect(css, key).toMatch(new RegExp(`\.tx-${key}[ ,{]`));
    }
  });
});
