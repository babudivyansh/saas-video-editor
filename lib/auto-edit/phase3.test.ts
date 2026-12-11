import { describe, expect, it, vi } from "vitest";

// plan.ts reaches lib/env through the Gemini helper; no real key is needed.
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import type { WordTiming } from "@/utils/elevenlabs";
import { validateDoc } from "@/lib/editor/types";
import { applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS, parseAutoEditOptions, resolveAutoEditTemplate } from "./templates";
import { buildAutoEditPrompt, LONG_FORM_OUTRO, resolveAutoEditPlan } from "./plan";
import { assembleAutoEditDoc, fitTitle, FRAME_ASPECT } from "./assemble";
import { autoEditIncludedShots, autoEditPaidShots, autoEditShotsAllowed } from "./billing";
import { appendInstruction, applyRevision, MAX_INSTRUCTIONS_CHARS, type Revision } from "./revise";
import { applyBrandKit, assToHex, inkOn, logoPlacement } from "./brand";

function speech(n: number, t0 = 0.5, dur = 0.3, gap = 0.1): WordTiming[] {
  let t = t0;
  return Array.from({ length: n }, (_, i) => {
    const w = { word: `w${i}`, start: Math.round(t * 1000), end: Math.round((t + dur) * 1000) };
    t += dur + gap;
    return w;
  });
}
let id = 0;
const newId = () => `p3-${++id}`;
const words = speech(200); // ~80 s
const dur = words[words.length - 1]!.end / 1000 + 0.5;
const long = { ...DEFAULT_AUTO_EDIT_OPTIONS, format: "long" as const };

describe("options (Phase 3)", () => {
  it("parses format, video shots and the brand-kit switch, defaulting safely", () => {
    expect(parseAutoEditOptions({})).toMatchObject({ format: "short", videoShots: 0, brandKit: true });
    expect(parseAutoEditOptions({ format: "long", videoShots: 9, brandKit: false })).toMatchObject({ format: "long", videoShots: 4, brandKit: false });
    expect(parseAutoEditOptions({ format: "wide", videoShots: -2 })).toMatchObject({ format: "short", videoShots: 0 });
    expect(parseAutoEditOptions({ videoShots: 1.5 }).videoShots).toBe(0);
  });
});

describe("long-form 16:9", () => {
  const bold = resolveAutoEditTemplate("bold-talker");

  it("tones the style down for YouTube: fewer zooms, chapters, an end card, no progress bar", () => {
    const short = applyAutoEditOptions(resolveAutoEditTemplate("listicle"), DEFAULT_AUTO_EDIT_OPTIONS);
    const l = applyAutoEditOptions(resolveAutoEditTemplate("listicle"), long);
    expect(l.zoom.perMinute).toBeLessThan(short.zoom.perMinute);
    expect(l.zoom.scale).toBeLessThanOrEqual(1.15);
    expect(l.graphics).toMatchObject({ chapters: true, cta: true, progressBar: false, topic: false });
    expect(l.music.volume).toBeLessThan(short.music.volume);
    // The graphics switch also drops chapters and the end card.
    const off = applyAutoEditOptions(bold, { ...long, layers: { ...long.layers, graphics: false } });
    expect(off.graphics).toMatchObject({ chapters: false, cta: false });
    // And other switches still apply in long-form.
    const quiet = applyAutoEditOptions(bold, { ...long, layers: { ...long.layers, music: false, sfx: false } });
    expect(quiet.music.mood).toBe("none");
    expect(quiet.sfx.whoosh).toBeNull();
  });

  it("asks the planner for a horizontal edit with chapters; short-form prompts don't mention them", () => {
    const t = applyAutoEditOptions(bold, long);
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: t })).toMatch(/horizontal 16:9[\s\S]*"type":"chapter"/);
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: applyAutoEditOptions(bold, DEFAULT_AUTO_EDIT_OPTIONS) })).not.toContain('"chapter"');
  });

  it("chapters are spaced, capped and kept out of the opening; the outro defaults to Subscribe", () => {
    const t = applyAutoEditOptions(bold, long);
    const plan = resolveAutoEditPlan([
      { type: "chapter", word: 2, title: "Too early" },
      { type: "chapter", word: 20, title: "The problem" },
      { type: "chapter", word: 25, title: "Too close" },
      { type: "chapter", word: 80, title: "What worked" },
      { type: "chapter", word: 150, title: "The result" },
    ], words, dur, t);
    expect(plan.graphics.chapters!.map((c) => c.title)).toEqual(["The problem", "What worked", "The result"]);
    expect(plan.graphics.cta).toBe(LONG_FORM_OUTRO);
    // Short-form never gets chapters, even when the model sends them.
    expect(resolveAutoEditPlan([{ type: "chapter", word: 20, title: "X" }], words, dur, bold).graphics.chapters).toBeUndefined();
  });

  it("assembles a 16:9 doc with chapter cards top-left and the end card; a portrait take is fitted, not cropped", () => {
    const t = applyAutoEditOptions(bold, long);
    const plan = resolveAutoEditPlan([{ type: "hook", title: "How I grew to 100k" }, { type: "chapter", word: 40, title: "Step one" }], words, dur, t);
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, format: "long", sourcePortrait: true, newId });
    expect(validateDoc(doc)).toBeNull();
    expect(doc.aspect).toBe("16:9");
    expect(doc.tracks.video.every((c) => c.fit === "fit")).toBe(true);
    const ch = doc.tracks.text.find((x) => x.name === "Chapter")!;
    expect(ch).toMatchObject({ text: "Step one", align: "left" });
    const end = doc.tracks.text.find((x) => x.name === "Call to action")!;
    expect(end.text).toBe(LONG_FORM_OUTRO);
    expect(end.timelineStart + end.duration).toBeCloseTo(durationSec, 2);
    // A landscape take fills 16:9.
    const land = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, format: "long", sourcePortrait: false, newId }).doc;
    expect(land.tracks.video.every((c) => c.fit === "fill")).toBe(true);
  });

  it("titles wrap to the wider frame: a line that needs 2 rows in 9:16 fits one in 16:9", () => {
    const title = "Stop checking your phone in the morning";
    expect(fitTitle(title, "Anton", 0.055, FRAME_ASPECT.short).lines.length).toBeGreaterThan(1);
    expect(fitTitle(title, "Anton", 0.055, FRAME_ASPECT.long).lines).toEqual([title]);
  });
});

describe("AI video shots pricing", () => {
  it("Free none; Creator pays every shot; Pro has 2 included; Studio 4", () => {
    expect(autoEditShotsAllowed("free", 3)).toBe(0);
    expect(autoEditPaidShots("free", 3)).toBe(0);
    expect(autoEditIncludedShots("creator")).toBe(0);
    expect(autoEditPaidShots("creator", 2)).toBe(2);
    expect(autoEditPaidShots("pro", 2)).toBe(0);
    expect(autoEditPaidShots("pro", 4)).toBe(2);
    expect(autoEditPaidShots("studio", 4)).toBe(0);
  });
});

describe("chat revisions", () => {
  const base = DEFAULT_AUTO_EDIT_OPTIONS;
  const r = (x: Partial<Revision>): Revision => ({ summary: "ok", ...x });

  it("maps a message's changes onto the options", () => {
    const next = applyRevision(r({ pace: "calm", captions: "bigger", music: "different", broll: "new", sfx: "off" }), base, "bold-talker")!;
    expect(next.options).toMatchObject({ pace: "calm", captionScale: 1.25, musicSeed: 1 });
    expect(next.options.layers.sfx).toBe(false);
    expect(next.newBroll).toBe(true);
    expect(next.templateId).toBe("bold-talker");
  });

  it("more / fewer zooms step the pace; a known style switches; an unknown one is ignored", () => {
    expect(applyRevision(r({ zooms: "more" }), base, "bold-talker")!.options.pace).toBe("fast");
    expect(applyRevision(r({ zooms: "fewer" }), base, "bold-talker")!.options.pace).toBe("calm");
    expect(applyRevision(r({ style: "glitch-gamer" }), base, "bold-talker")!.templateId).toBe("glitch-gamer");
    expect(applyRevision(r({ style: "nope" }), base, "bold-talker")).toBeNull();
  });

  it("a content note alone is a change; nothing at all is not", () => {
    expect(applyRevision(r({ instruction: "cut the part about pricing" }), base, "bold-talker")!.instruction).toBe("cut the part about pricing");
    expect(applyRevision(r({}), base, "bold-talker")).toBeNull();
    // Asking for what's already set changes nothing.
    expect(applyRevision(r({ pace: "balanced", captions: "on" }), base, "bold-talker")).toBeNull();
  });

  it("the planner note keeps the newest revisions within its cap", () => {
    expect(appendInstruction(null, null)).toBeNull();
    expect(appendInstruction("keep it calm", "cut the intro")).toBe("keep it calm\nRevision: cut the intro");
    let note: string | null = null;
    for (let i = 0; i < 40; i++) note = appendInstruction(note, `change number ${i} please`);
    expect(note!.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS_CHARS);
    expect(note!).toContain("change number 39");
  });
});

describe("brand kit", () => {
  it("reads ASS colours as hex and picks readable ink", () => {
    expect(assToHex("&H0000D7FF")).toBe("#ffd700");
    expect(assToHex("&H00FF00")).toBe("#00ff00");
    expect(assToHex("red")).toBeNull();
    expect(inkOn("#ffd700")).toBe("#111111");
    expect(inkOn("#1e3a8a")).toBe("#ffffff");
  });

  it("swaps in the kit's caption style and accent; leaves switched-off captions off", () => {
    const t = resolveAutoEditTemplate("listicle");
    const b = applyBrandKit(t, { name: "Acme", captionTemplateId: "pill", accent: "#1e3a8a", logoAssetId: null });
    expect(b.captionTemplateId).toBe("pill");
    expect(b.graphics).toMatchObject({ accent: "#1e3a8a", onAccent: "#ffffff" });
    const noCaps = applyBrandKit({ ...t, captionTemplateId: "" }, { name: "Acme", captionTemplateId: "pill", accent: null, logoAssetId: null });
    expect(noCaps.captionTemplateId).toBe("");
    expect(applyBrandKit(t, null)).toBe(t);
  });

  it("places the logo small in the top-right corner for the whole edit", () => {
    const t = resolveAutoEditTemplate("clean-minimal");
    const plan = resolveAutoEditPlan([], words, dur, t);
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, logoAssetId: "logo1", newId });
    const logo = doc.tracks.image.find((i) => i.name === "Brand logo")!;
    expect(logo).toMatchObject({ assetId: "logo1", ...logoPlacement("short"), timelineStart: 0 });
    expect(logo.duration).toBeCloseTo(durationSec, 3);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("long-form text size (first 16:9 render regression)", async () => {
  const { LONG_FORM_TEXT_SCALE } = await import("./assemble");
  it("titles and graphics are scaled up in 16:9 so they read like a Short's", () => {
    const t = applyAutoEditOptions(resolveAutoEditTemplate("bold-talker"), long);
    const plan = resolveAutoEditPlan([{ type: "hook", title: "Grow on YouTube" }], words, dur, t);
    const sh = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: applyAutoEditOptions(resolveAutoEditTemplate("bold-talker"), DEFAULT_AUTO_EDIT_OPTIONS), newId }).doc;
    const lf = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, format: "long", newId }).doc;
    const hook = (d: typeof sh) => d.tracks.text.find((x) => !x.name)!.fontSizePct;
    expect(hook(lf) / hook(sh)).toBeCloseTo(LONG_FORM_TEXT_SCALE, 2);
    const end = lf.tracks.text.find((x) => x.name === "Call to action")!;
    expect(end.fontSizePct).toBeGreaterThan(0.05);
  });
});
