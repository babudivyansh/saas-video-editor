import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import type { WordTiming } from "@/utils/elevenlabs";
import { validateDoc } from "@/lib/editor/types";
import { parseAutoEditOptions, resolveAutoEditTemplate, applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS } from "./templates";
import { buildAutoEditPrompt, resolveAutoEditPlan } from "./plan";
import { assembleAutoEditDoc } from "./assemble";
import { fixFits, wordsWithFixes } from "./line-fix-core";
import { fillCrop } from "./own-broll";

function speech(text: string, t0 = 0.5, dur = 0.3, gap = 0.1): WordTiming[] {
  let t = t0;
  return text.split(" ").map((word) => {
    const w = { word, start: Math.round(t * 1000), end: Math.round((t + dur) * 1000) };
    t += dur + gap;
    return w;
  });
}
let n = 0;
const newId = () => `e-${++n}`;
const words = speech("so last month we tested the new oven and the bread came out perfect every single time and we sold out by noon on Saturday which never happens to us honestly");
const dur = words[words.length - 1]!.end / 1000 + 1;
const at = (w: string) => words.findIndex((x) => x.word === w);

describe("options", () => {
  it("own B-roll ids are cleaned, deduped and capped; line fixes are opt-in", () => {
    const o = parseAutoEditOptions({ ownBroll: ["abcdef12", "abcdef12", "x", 7, "../etc", "zzzzzz01", "a1b2c3d4", "q1w2e3r4", "p0o9i8u7", "m1n2b3v4"], fixLines: "yes" });
    expect(o.ownBroll).toEqual(["abcdef12", "zzzzzz01", "a1b2c3d4", "q1w2e3r4", "p0o9i8u7"]);
    expect(o.fixLines).toBe(false);
    expect(parseAutoEditOptions({ fixLines: true }).fixLines).toBe(true);
  });
});

describe("own B-roll", () => {
  const t = resolveAutoEditTemplate("bold-talker");
  const ownClips = [{ assetId: "own-oven", description: "bread coming out of an oven" }];

  it("the planner is offered the user's clips", () => {
    const p = buildAutoEditPrompt({ words, durationSec: dur, template: t, ownClips });
    expect(p).toContain(`"type":"own_broll"`);
    expect(p).toContain("0: bread coming out of an oven");
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: t })).not.toContain("own_broll");
  });

  it("an own clip becomes a B-roll window with its asset, once, and unknown clip numbers are dropped", () => {
    const plan = resolveAutoEditPlan([
      { type: "own_broll", clip: 0, fromWord: at("oven"), toWord: at("perfect") },
      { type: "own_broll", clip: 0, fromWord: at("sold"), toWord: at("noon") },
      { type: "own_broll", clip: 3, fromWord: at("Saturday"), toWord: at("happens") },
    ], words, dur, t, { ownClips });
    expect(plan.broll.filter((b) => b.assetId === "own-oven")).toHaveLength(1);
    expect(plan.broll.every((b) => b.assetId === "own-oven")).toBe(true);
  });

  it("a landscape own clip is cropped to fill a 9:16 frame", () => {
    expect(fillCrop(16 / 9, 9 / 16)).toEqual({ x: 0.342, y: 0, w: 0.316, h: 1 });
    expect(fillCrop(9 / 16, 9 / 16)).toBeNull();
    const plan = resolveAutoEditPlan([{ type: "own_broll", clip: 0, fromWord: at("oven"), toWord: at("perfect") }], words, dur, t, { ownClips });
    const crop = fillCrop(16 / 9, 9 / 16)!;
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, broll: plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: b.assetId!, crop })) });
    expect(doc.tracks.overlay[0]!.crop).toEqual(crop);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("line fixes", () => {
  const t = resolveAutoEditTemplate("clean-minimal");
  const fixA = { type: "fix" as const, fromWord: at("Saturday"), toWord: at("Saturday"), text: "Sunday" };

  it("only when opted in, short, and inside kept speech", () => {
    expect(resolveAutoEditPlan([fixA], words, dur, t).fixes).toBeUndefined();
    const plan = resolveAutoEditPlan([fixA, { type: "fix", fromWord: 0, toWord: words.length - 1, text: "everything" }], words, dur, t, { fixLines: true });
    expect(plan.fixes).toHaveLength(1);
    expect(plan.fixes![0]!.text).toBe("Sunday");
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: t, fixLines: true })).toContain(`"type":"fix"`);
  });

  it("a fix must fit its slip", () => {
    expect(fixFits(0.6, 0.7)).toBe(true);
    expect(fixFits(0.6, 1.4)).toBe(false);
    expect(fixFits(0.6, 0.1)).toBe(false);
  });

  it("captions read the corrected words; the slip is muted and the fix plays over it", () => {
    const plan = resolveAutoEditPlan([fixA], words, dur, t, { fixLines: true });
    const f = plan.fixes![0]!;
    const fixed = wordsWithFixes(words, [f]);
    expect(fixed.map((w) => w.word)).toContain("Sunday");
    expect(fixed.map((w) => w.word)).not.toContain("Saturday");
    const lineFixes = [{ ...f, assetId: "fix-audio", durationSec: 0.5 }];
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, lineFixes });
    expect(doc.tracks.audio.find((c) => c.assetId === "fix-audio")).toBeDefined();
    const muted = doc.tracks.video.filter((c) => c.volume === 0);
    expect(muted).toHaveLength(1);
    expect(muted[0]!.srcIn).toBeCloseTo(f.startSec, 2);
    expect(doc.tracks.caption.map((c) => c.text).join(" ")).toContain("Sunday");
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("long-form intro", () => {
  it("opens with the title big and centred over a dimmed frame", () => {
    const t = applyAutoEditOptions(resolveAutoEditTemplate("bold-talker"), { ...DEFAULT_AUTO_EDIT_OPTIONS, format: "long" });
    const plan = resolveAutoEditPlan([{ type: "hook", title: "We sold out by noon", fromWord: at("sold"), toWord: at("noon") }], words, dur, t);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, format: "long", dimAssetId: "dim" });
    expect(doc.tracks.image.find((i) => i.assetId === "dim")?.timelineStart).toBe(0);
    const title = doc.tracks.text.filter((x) => x.timelineStart === 0);
    expect(title.length).toBeGreaterThan(0);
    expect(Math.abs(title.reduce((a, x) => a + x.y, 0) / title.length - 0.5)).toBeLessThan(0.05);
    expect(validateDoc(doc)).toBeNull();
  });
});
