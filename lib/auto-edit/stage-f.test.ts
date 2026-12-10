import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));

import { AUTO_EDIT_TEMPLATES, parseAutoEditOptions, resolveAutoEditTemplate } from "./templates";
import { applyTemplateOverride, sanitizeOverrides, tunableValues, TUNABLE } from "./template-overrides";
import { publicAutoEditMeta } from "./meta";
import { DEFAULT_DOC } from "@/lib/editor/types";
import { applyCopilotPlan, parseCopilotPlan } from "@/lib/editor/copilot";

const ids = AUTO_EDIT_TEMPLATES.map((t) => t.id);

describe("admin template overrides", () => {
  it("keeps only known templates and knobs, clamped to safe ranges", () => {
    const o = sanitizeOverrides({
      "velocity": { zoomPerMinute: 99, zoomScale: 1.234, brollMax: -3, nope: 5, musicVolume: "loud" },
      "made-up": { zoomPerMinute: 2 },
      "premium-talker": {},
      // A legacy recipe isn't offered any more, so it isn't tuned either.
      "bold-talker": { zoomPerMinute: 2 },
    }, ids);
    expect(o).toEqual({ "velocity": { zoomPerMinute: TUNABLE.zoomPerMinute.max, zoomScale: 1.23, brollMax: 0 } });
  });

  it("applies over the built-in recipe without changing it", () => {
    const t = resolveAutoEditTemplate("bold-talker");
    const before = tunableValues(t);
    const tuned = applyTemplateOverride(t, { zoomPerMinute: 3, musicVolume: 0.05, emojiPerMinute: 4 });
    expect(tunableValues(tuned)).toMatchObject({ zoomPerMinute: 3, musicVolume: 0.05, emojiPerMinute: 4 });
    expect(tunableValues(t)).toEqual(before);
    expect(applyTemplateOverride(t, undefined)).toBe(t);
  });
});

describe("options + meta", () => {
  it("4K is an option (the start route downgrades it when the plan can't)", () => {
    expect(parseAutoEditOptions({ quality: "4k" }).quality).toBe("4k");
    expect(parseAutoEditOptions({ quality: "8k" }).quality).toBe("1080p");
  });

  it("the draft's raw URL never leaves the server", () => {
    const pub = publicAutoEditMeta({ templateId: "auto", options: parseAutoEditOptions({}), draftUrl: "https://bucket/renders/x-draft.mp4" });
    expect("draftUrl" in pub).toBe(false);
  });
});

describe("editor copilot: clean voice", () => {
  it("parses and applies", () => {
    const plan = parseCopilotPlan(JSON.stringify([{ action: "setCleanVoice", on: true, strong: true }, { action: "setCleanVoice", on: "yes" }]));
    expect(plan).toEqual([{ action: "setCleanVoice", on: true, strong: true }]);
    const doc = applyCopilotPlan(structuredClone(DEFAULT_DOC), plan, () => "id");
    expect(doc.cleanVoice).toEqual({ denoise: "strong" });
  });
});
