import { describe, expect, it, vi } from "vitest";

// plan.ts reaches lib/env through the Gemini helper; no real key is needed.
vi.mock("@/lib/env", () => ({ env: {} }));
import type { WordTiming } from "@/utils/elevenlabs";
import { validateDoc, FILTER_PRESETS, FONT_WHITELIST } from "@/lib/editor/types";
import { isKnownTemplateId } from "@clipiro/shared/caption-templates";
import { AUTO_EDIT_TEMPLATES, resolveAutoEditTemplate } from "./templates";
import {
  autoEditPlanResponseSchema,
  buildAutoEditPrompt,
  fallbackAutoEditPlan,
  fillerCuts,
  pauseCuts,
  resolveAutoEditPlan,
  type AutoEditAction,
} from "./plan";
import { assembleAutoEditDoc, buildSegments, fitTitle, keepRanges, sourceRangeToTimeline, sourceToTimeline } from "./assemble";

/** Words of `dur` seconds each, `gap` seconds apart, starting at `t0`. */
function speech(text: string, t0 = 0.5, dur = 0.3, gap = 0.1): WordTiming[] {
  let t = t0;
  return text.split(" ").map((word) => {
    const w = { word, start: Math.round(t * 1000), end: Math.round((t + dur) * 1000) };
    t += dur + gap;
    return w;
  });
}

let n = 0;
const newId = () => `id-${++n}`;
const bold = resolveAutoEditTemplate("bold-talker");

describe("templates", () => {
  it("offers 10 trend recipes and keeps the 15 legacy ones resolvable, all unique and valid", async () => {
    const { EFFECT_PRESETS } = await import("@/lib/editor/types");
    const { AUTO_EDIT_MUSIC } = await import("./music");
    const { LEGACY_AUTO_EDIT_TEMPLATES, ALL_AUTO_EDIT_TEMPLATES, HOOK_STYLES, TRANSITION_STYLES } = await import("./templates");
    const { findSfx } = await import("./sfx");
    expect(AUTO_EDIT_TEMPLATES).toHaveLength(10);
    expect(LEGACY_AUTO_EDIT_TEMPLATES).toHaveLength(15);
    expect(new Set(ALL_AUTO_EDIT_TEMPLATES.map((t) => t.id)).size).toBe(25);
    for (const t of AUTO_EDIT_TEMPLATES) {
      // Every trend recipe says which trend it copies, how its hook lands and what the preview labels.
      expect(t.trend, t.id).toBeTruthy();
      expect(HOOK_STYLES, t.id).toContain(t.hookStyle);
      if (t.transitions) expect(TRANSITION_STYLES, t.id).toContain(t.transitions.style);
      expect(t.moments?.length, t.id).toBeGreaterThan(0);
      for (const k of ["whoosh", "pop", "hit", "riser"] as const) if (t.sfx[k]) expect(findSfx(t.sfx[k]), `${t.id} ${k}`).not.toBeNull();
    }
    for (const t of ALL_AUTO_EDIT_TEMPLATES) {
      expect(isKnownTemplateId(t.captionTemplateId), t.id).toBe(true);
      expect(FONT_WHITELIST).toContain(t.hookTitle.fontFamily);
      expect(t.look.filter in FILTER_PRESETS, t.id).toBe(true);
      if (t.look.effect) expect(t.look.effect in EFFECT_PRESETS, t.id).toBe(true);
      if (t.zoom.effect) expect(t.zoom.effect in EFFECT_PRESETS, t.id).toBe(true);
      // Raw Single Take and Faceless Voiceover don't punch in at all.
      if (t.zoom.perMinute > 0) {
        expect(t.zoom.scale, t.id).toBeGreaterThan(1);
        expect(t.zoom.scale, t.id).toBeLessThanOrEqual(1.4);
      }
      // Every music mood a recipe asks for has tracks.
      if (t.music.mood !== "none") expect(AUTO_EDIT_MUSIC.some((m) => m.mood === t.music.mood), t.id).toBe(true);
      expect(t.best.length, t.id).toBeGreaterThan(3);
      expect(t.chooseHint.length, t.id).toBeGreaterThan(10);
    }
  });

  it("falls back to Premium Talker for an unknown id, and still resolves a legacy one", () => {
    expect(resolveAutoEditTemplate("nope").id).toBe("premium-talker");
    expect(resolveAutoEditTemplate("bold-talker").id).toBe("bold-talker");
  });
});

describe("deterministic cuts", () => {
  it("cuts long pauses and dead air, keeping padding", () => {
    const words: WordTiming[] = [
      { word: "hello", start: 2000, end: 2400 },
      { word: "there", start: 2500, end: 2900 },
      { word: "friend", start: 4900, end: 5300 },
    ];
    const cuts = pauseCuts(words, 8, 0.35, 0.08);
    expect(cuts[0]).toEqual({ start: 0, end: 1.9 });
    expect(cuts[1]!.start).toBeCloseTo(2.98);
    expect(cuts[1]!.end).toBeCloseTo(4.82);
    expect(cuts[2]!.start).toBeCloseTo(5.4);
    expect(cuts[2]!.end).toBe(8);
    // The short 0.1 s gap between "hello" and "there" stays.
    expect(cuts).toHaveLength(3);
  });

  it("cuts um/uh but not real words like 'like'", () => {
    const cuts = fillerCuts(speech("so um I like this uh a lot"));
    expect(cuts).toHaveLength(2);
  });
});

describe("resolveAutoEditPlan", () => {
  const words = speech("this is the one trick that saved me ten thousand dollars last year and I will show you exactly how it works step by step today");
  const dur = words[words.length - 1]!.end / 1000 + 0.3;

  it("parses mixed actions and drops unknown ones", () => {
    const parsed = autoEditPlanResponseSchema.parse({ actions: [{ type: "punch_in", fromWord: 1, toWord: 2 }, { type: "explode" }, { nope: 1 }] });
    expect(parsed.actions).toHaveLength(1);
    // A bare array (no {"actions": ...} wrapper) is accepted too.
    expect(autoEditPlanResponseSchema.parse([{ type: "punch_in", fromWord: 1, toWord: 2 }]).actions).toHaveLength(1);
  });

  it("caps zooms by template rate and spacing, and skips zooms inside cuts", () => {
    const actions: AutoEditAction[] = [0, 2, 4, 8, 12, 16, 20, 24].map((w) => ({ type: "punch_in", fromWord: w, toWord: w + 1 }));
    const plan = resolveAutoEditPlan(actions, words, dur, bold);
    for (let i = 1; i < plan.zooms.length; i++) {
      expect(plan.zooms[i]!.start - plan.zooms[i - 1]!.start).toBeGreaterThanOrEqual(bold.zoom.minSpacingSec);
      expect(plan.zooms[i]!.start).toBeGreaterThanOrEqual(plan.zooms[i - 1]!.end);
    }
    expect(plan.zooms.length).toBeLessThanOrEqual(Math.max(1, Math.round((bold.zoom.perMinute * dur) / 60)));
  });

  it("applies a retake cut but refuses one that eats most of the take", () => {
    const ok = resolveAutoEditPlan([{ type: "cut", fromWord: 3, toWord: 5, reason: "retake" }], words, dur, bold);
    expect(ok.cuts.some((c) => c.start <= words[3]!.start / 1000 && c.end >= words[5]!.end / 1000)).toBe(true);
    const greedy = resolveAutoEditPlan([{ type: "cut", fromWord: 0, toWord: 20, reason: "tangent" }], words, dur, bold);
    expect(greedy.cuts.some((c) => c.end - c.start > 5)).toBe(false);
  });

  it("moves a one-line hook only when the template allows it", () => {
    const hook: AutoEditAction = { type: "hook", title: "  Saved $10k   with one trick ", fromWord: 5, toWord: 9 };
    const moved = resolveAutoEditPlan([hook], words, dur, bold);
    expect(moved.hook.title).toBe("Saved $10k with one trick");
    expect(moved.hook.range).not.toBeNull();
    const kept = resolveAutoEditPlan([hook], words, dur, resolveAutoEditTemplate("clean-minimal"));
    expect(kept.hook.range).toBeNull();
    expect(kept.hook.title).toBeNull(); // Clean Minimal has no hook title
  });

  it("keeps B-roll out of the opening and spaced apart", () => {
    const plan = resolveAutoEditPlan(
      [
        { type: "broll", fromWord: 0, toWord: 2, prompt: "a man at a desk" },
        { type: "broll", fromWord: 10, toWord: 12, prompt: "stack of dollar bills on a table" },
        { type: "broll", fromWord: 11, toWord: 13, prompt: "calendar page turning" },
        { type: "broll", fromWord: 22, toWord: 24, prompt: "laptop screen with a checklist" },
      ],
      words,
      dur,
      bold,
    );
    // #0 is in the opening; #2 and #3 sit closer than 6 s to #1 (Bold Talker spacing).
    expect(plan.broll.map((b) => b.prompt)).toEqual(["stack of dollar bills on a table"]);
  });

  it("falls back to pauses + fillers with no model", () => {
    const plan = fallbackAutoEditPlan(words, dur, bold);
    expect(plan.zooms).toEqual([]);
    expect(plan.broll).toEqual([]);
    expect(plan.hook).toEqual({ title: null, range: null, text: null });
  });

  it("writes the template's rules into the prompt", () => {
    const p = buildAutoEditPrompt({ words, durationSec: dur, template: bold, instructions: "keep it about money" });
    expect(p).toContain("Bold Talker");
    expect(p).toContain("keep it about money");
    expect(p).toContain("(0)this");
  });
});

describe("segments", () => {
  it("keeps the complement of the cuts and drops slivers", () => {
    expect(keepRanges([{ start: 1, end: 2 }, { start: 2.05, end: 3 }], 5)).toEqual([{ start: 0, end: 1 }, { start: 3, end: 5 }]);
  });

  it("plays a moved hook first, then the rest in order", () => {
    const segs = buildSegments({ cuts: [], hook: { title: "x", range: { start: 4, end: 6 } } }, 10);
    expect(segs.map((s) => [s.srcStart, s.srcEnd, s.tlStart])).toEqual([[4, 6, 0], [0, 4, 2], [6, 10, 6]]);
    expect(sourceToTimeline(segs, 5)!.tl).toBe(1);
    expect(sourceToTimeline(segs, 1)!.tl).toBe(3);
  });
});

describe("assembleAutoEditDoc", () => {
  const words = speech("um so this is the one trick that saved me ten thousand dollars last year and I will show you exactly how it works step by step");
  const dur = words[words.length - 1]!.end / 1000 + 2;

  it("builds a valid editor doc with every layer", () => {
    const plan = resolveAutoEditPlan(
      [
        { type: "hook", title: "One trick saved me $10k", fromWord: 6, toWord: 11 },
        { type: "punch_in", fromWord: 13, toWord: 14 },
        { type: "broll", fromWord: 16, toWord: 18, prompt: "calendar on a wall" },
      ],
      words,
      dur,
      bold,
    );
    const { doc, durationSec } = assembleAutoEditDoc({
      assetId: "asset-1",
      sourceDurationSec: dur,
      words,
      plan,
      template: bold,
      broll: plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: "broll-1" })),
      music: { assetId: "music-1", durationSec: 120 },
      newId,
    });
    expect(validateDoc(doc)).toBeNull();
    expect(doc.aspect).toBe("9:16");
    expect(doc.normalizeAudio).toBe(true);
    expect(durationSec).toBeLessThan(dur);
    // Video lane fills the timeline end to end.
    const v = doc.tracks.video;
    expect(v[0]!.timelineStart).toBe(0);
    for (let i = 1; i < v.length; i++) expect(v[i]!.timelineStart).toBeCloseTo(v[i - 1]!.timelineStart + v[i - 1]!.duration, 2);
    expect(v[v.length - 1]!.timelineStart + v[v.length - 1]!.duration).toBeCloseTo(durationSec, 2);
    // The hook plays first, a punch-in exists, B-roll + title + music landed.
    expect(v[0]!.srcIn).toBeGreaterThan(1);
    expect(v.some((c) => c.scale === bold.zoom.scale)).toBe(true);
    expect(doc.tracks.overlay).toHaveLength(1);
    expect(doc.tracks.text.map((x) => x.text).join(" ")).toBe("One trick saved me $10k");
    expect(doc.tracks.audio[0]!.duck).toBe(true);
    expect(doc.tracks.audio[0]!.duration).toBeCloseTo(durationSec, 2);
    // Captions: template look, no "um", cover the speech.
    expect(doc.tracks.caption.length).toBeGreaterThan(3);
    expect(doc.tracks.caption.every((c) => c.templateId === bold.captionTemplateId)).toBe(true);
    expect(doc.tracks.caption.map((c) => c.text).join(" ")).not.toMatch(/\bum\b/);
  });

  it("uses the vision pass: follows the face in a landscape take, never punches in on a screen recording, corrects bad light harder", () => {
    const plan = resolveAutoEditPlan([{ type: "punch_in", fromWord: 13, toWord: 14 }], words, dur, bold);
    const z = plan.zooms[0]!;
    const shots = (type: "talking_head" | "screen") => [{ startSec: 0, endSec: dur, type, lighting: "dark" as const, faces: [{ x: 0.6, y: 0.2, w: 0.2, h: 0.3 }] }];
    const face = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId, analysis: { vision: { shots: shots("talking_head"), speakerFace: {}, pointers: [] } } }).doc;
    expect(face.tracks.video[0]!.focusX).toBe(0.7);
    expect(face.tracks.video.some((c) => (c.scale ?? 1) > 1)).toBe(true);
    const screen = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId, analysis: { vision: { shots: shots("screen"), speakerFace: {}, pointers: [] } } }).doc;
    expect(screen.tracks.video.some((c) => (c.scale ?? 1) > 1 && c.srcIn < z.end && c.srcIn + c.duration > z.start)).toBe(false);
    const portrait = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId, sourcePortrait: true, analysis: { vision: { shots: shots("talking_head"), speakerFace: {}, pointers: [] } } }).doc;
    expect(portrait.tracks.video[0]!.focusX).toBeUndefined();
  });

  it("with only the fallback plan still yields a valid, tighter edit", () => {
    const plan = fallbackAutoEditPlan(words, dur, bold);
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId });
    expect(validateDoc(doc)).toBeNull();
    expect(durationSec).toBeLessThan(dur - 1.5);
    expect(doc.tracks.text).toEqual([]);
    expect(doc.tracks.audio).toEqual([]);
  });

  it("valid for every template", () => {
    for (const t of AUTO_EDIT_TEMPLATES) {
      const plan = resolveAutoEditPlan(
        [{ type: "hook", title: "Hook", fromWord: 6, toWord: 11 }, { type: "punch_in", fromWord: 20, toWord: 21 }],
        words,
        dur,
        t,
      );
      const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, music: { assetId: "m", durationSec: 60 }, focusX: 0.4, newId });
      expect(validateDoc(doc), t.id).toBeNull();
    }
  });
});

describe("music + billing", async () => {
  const { pickMusicTrack } = await import("./music");
  const { autoEditLengthRefusal, autoEditMinutes, isAutoEditProject } = await import("./billing");
  const lib = [
    { id: "a", mood: "calm", title: "A", s3Key: "k/a", durationSec: 120, licence: "x" },
    { id: "b", mood: "calm", title: "B", s3Key: "k/b", durationSec: 120, licence: "x" },
    { id: "c", mood: "energetic", title: "C", s3Key: "k/c", durationSec: 120, licence: "x" },
  ] as const;

  it("picks a stable track of the right mood, none for an empty mood", () => {
    const t = pickMusicTrack("calm", "project-1", lib);
    expect(t?.mood).toBe("calm");
    expect(pickMusicTrack("calm", "project-1", lib)).toBe(t);
    expect(pickMusicTrack("warm", "project-1", lib)).toBeNull();
    expect(pickMusicTrack("none", "project-1", lib)).toBeNull();
    // The shipped (generated) library has two beds for every mood a recipe uses.
    for (const t of AUTO_EDIT_TEMPLATES) {
      if (t.music.mood !== "none") expect(pickMusicTrack(t.music.mood, "project-1")?.mood).toBe(t.music.mood);
    }
  });

  it("limits length by plan and bills whole minutes", () => {
    expect(autoEditLengthRefusal(180.4, "pro")).toBeNull();
    expect(autoEditLengthRefusal(200, "pro")).toMatch(/3 minutes/);
    expect(autoEditLengthRefusal(61, "free")).toBeNull();
    expect(autoEditLengthRefusal(90, "free")).toMatch(/1 minute/);
    expect(autoEditLengthRefusal(2, "pro")).toMatch(/too short/);
    expect(autoEditLengthRefusal(0, "pro")).toMatch(/length/);
    expect(autoEditMinutes(61)).toBe(2);
  });

  it("recognises Auto Edit projects by their marker", () => {
    expect(isAutoEditProject({ autoEdit: { templateId: "x" } })).toBe(true);
    expect(isAutoEditProject({})).toBe(false);
    expect(isAutoEditProject(null)).toBe(false);
  });
});

describe("A+ options, tweaks and the edit map", async () => {
  const { applyAutoEditOptions, parseAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS } = await import("./templates");
  const { applyTweak } = await import("./tweaks");
  const { buildEditMap } = await import("./edit-map");
  const words = speech("so this is the one trick that saved me ten thousand dollars last year and I will show you exactly how it works step by step today");
  const dur = words[words.length - 1]!.end / 1000 + 1;
  const off = (layer: string) => parseAutoEditOptions({ layers: { [layer]: false } });

  it("parses untrusted options, clamping and dropping junk", () => {
    expect(parseAutoEditOptions(null)).toEqual(DEFAULT_AUTO_EDIT_OPTIONS);
    const o = parseAutoEditOptions({ pace: "warp", layers: { zooms: false, nope: true }, captionScale: 9, musicSeed: -3 });
    expect(o.pace).toBe("balanced");
    expect(o.layers.zooms).toBe(false);
    expect(o.layers.captions).toBe(true);
    expect(o.captionScale).toBe(1.6);
    expect(o.musicSeed).toBe(0);
  });

  it("pace scales the recipe both ways", () => {
    const calm = applyAutoEditOptions(bold, parseAutoEditOptions({ pace: "calm" }));
    const fast = applyAutoEditOptions(bold, parseAutoEditOptions({ pace: "fast" }));
    expect(calm.cut.maxPauseSec).toBeGreaterThan(bold.cut.maxPauseSec);
    expect(fast.cut.maxPauseSec).toBeLessThan(bold.cut.maxPauseSec);
    expect(fast.zoom.perMinute).toBeGreaterThan(calm.zoom.perMinute);
    expect(bold.cut.maxPauseSec).toBe(0.35); // the shared recipe is never mutated
  });

  it("switched-off layers are really left out of the plan and the doc", () => {
    const actions: AutoEditAction[] = [
      { type: "hook", title: "Hook", fromWord: 5, toWord: 10 },
      { type: "punch_in", fromWord: 14, toWord: 15 },
      { type: "broll", fromWord: 16, toWord: 18, prompt: "a calendar on a wall" },
    ];
    const noZoom = resolveAutoEditPlan(actions, words, dur, applyAutoEditOptions(bold, off("zooms")));
    expect(noZoom.zooms).toEqual([]);
    const noBroll = resolveAutoEditPlan(actions, words, dur, applyAutoEditOptions(bold, off("broll")));
    expect(noBroll.broll).toEqual([]);
    const noHook = resolveAutoEditPlan(actions, words, dur, applyAutoEditOptions(bold, off("hook")));
    expect(noHook.hook.range).toBeNull();
    expect(noHook.hook.title).toBeNull();
    const noCaps = applyAutoEditOptions(bold, off("captions"));
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: fallbackAutoEditPlan(words, dur, noCaps), template: noCaps, newId });
    expect(doc.tracks.caption).toEqual([]);
    const noColour = applyAutoEditOptions(bold, off("colour"));
    const plain = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: fallbackAutoEditPlan(words, dur, noColour), template: noColour, newId }).doc;
    expect(plain.tracks.video[0]!.filter).toBeUndefined();
  });

  it("counts the trims for the live feed and keeps the hook line's words", () => {
    const plan = resolveAutoEditPlan([{ type: "hook", title: "T", fromWord: 3, toWord: 6 }, { type: "cut", fromWord: 1, toWord: 2, reason: "retake" }], words, dur, bold);
    expect(plan.stats.retakes).toBe(1);
    expect(plan.hook.text).toBe("the one trick that");
  });

  it("bigger captions land as the project's caption size", () => {
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: fallbackAutoEditPlan(words, dur, bold), template: bold, captionScale: 1.25, newId });
    expect(doc.captionStyle).toEqual({ size: 1.25 });
    expect(validateDoc(doc)).toBeNull();
  });

  it("maps each quick tweak to the next run's options", () => {
    const base = DEFAULT_AUTO_EDIT_OPTIONS;
    expect(applyTweak("more_zooms", { ...base, pace: "calm" }, "bold-talker")!.options.pace).toBe("balanced");
    expect(applyTweak("calmer", base, "bold-talker")!.options.pace).toBe("calm");
    expect(applyTweak("bigger_captions", base, "bold-talker")!.options.captionScale).toBe(1.25);
    expect(applyTweak("different_music", base, "bold-talker")!.options.musicSeed).toBe(1);
    expect(applyTweak("new_broll", base, "bold-talker")!.newBroll).toBe(true);
    expect(applyTweak("keep_order", base, "bold-talker")!.options.layers.hook).toBe(false);
    expect(applyTweak("style", base, "bold-talker", "cinematic-story")!.templateId).toBe("cinematic-story");
    expect(applyTweak("style", base, "bold-talker", "nope")).toBeNull();
    expect(applyTweak("explode", base, "bold-talker")).toBeNull();
    expect(base.pace).toBe("balanced"); // input untouched
  });

  it("the edit map finds the hook, B-roll, zooms and real cuts (not zoom splits)", () => {
    const plan = resolveAutoEditPlan(
      [{ type: "hook", title: "T", fromWord: 8, toWord: 12 }, { type: "punch_in", fromWord: 18, toWord: 19 }, { type: "broll", fromWord: 20, toWord: 22, prompt: "a calendar" }],
      words, dur, bold,
    );
    const { doc, hookSec } = assembleAutoEditDoc({
      assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId,
      broll: plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: "b" })),
    });
    const map = buildEditMap(doc, hookSec);
    expect(map.hook).toEqual({ start: 0, end: expect.any(Number) });
    expect(map.hook!.end).toBeGreaterThan(1);
    expect(map.zooms).toHaveLength(plan.zooms.length);
    expect(map.broll).toHaveLength(plan.broll.length);
    // The moved hook makes at least one jump; zoom splits make none.
    expect(map.cuts.length).toBeGreaterThanOrEqual(1);
    const zoomEdges = map.zooms.flatMap((z) => [z.start, z.end]);
    expect(map.cuts.some((c) => zoomEdges.includes(c) && !map.hook)).toBe(false);
  });
});

describe("B-roll across cuts (first live run regression)", () => {
  it("maps a phrase through several short kept pieces as one span", () => {
    // Kept: 0-1, 1.3-2.0, 2.4-3.2 (two pauses cut).
    const segs = buildSegments({ cuts: [{ start: 1, end: 1.3 }, { start: 2, end: 2.4 }], hook: { title: null, range: null, text: null } }, 3.2);
    const span = sourceRangeToTimeline(segs, 0.8, 3.0)!;
    expect(span.tlStart).toBeCloseTo(0.8, 5);
    expect(span.tlEnd).toBeCloseTo(2.3, 5); // 0.2 + 0.7 + 0.6 s of kept speech
    expect(sourceRangeToTimeline(segs, 1.05, 1.25)).toBeNull(); // all of it was cut
  });

  it("a fast style with a pause right after the trigger word still gets its cutaway", () => {
    // Words with long pauses between them: every piece is short.
    let t = 0.3;
    const words = "first this second that third thing and here is the reason it all works so well".split(" ").map((w) => {
      const x = { word: w, start: Math.round(t * 1000), end: Math.round((t + 0.3) * 1000) };
      t += 0.3 + 0.6; // 0.6 s pause after every word
      return x;
    });
    const dur = t + 0.5;
    const plan = resolveAutoEditPlan([{ type: "broll", fromWord: 4, toWord: 7, prompt: "a notebook on a desk" }], words, dur, bold);
    expect(plan.broll).toHaveLength(1);
    const { doc } = assembleAutoEditDoc({
      assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId,
      broll: plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: "broll" })),
    });
    expect(doc.tracks.overlay).toHaveLength(1);
    expect(doc.tracks.overlay[0]!.duration).toBeGreaterThanOrEqual(1);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("music bed", () => {
  it("loops a short bed back to back across a longer edit, fading only the ends", () => {
    let t = 0.3;
    const words = Array.from({ length: 120 }, (_, i) => {
      const w = { word: `w${i}`, start: Math.round(t * 1000), end: Math.round((t + 0.4) * 1000) };
      t += 0.5;
      return w;
    });
    const dur = t + 0.3;
    const plan = fallbackAutoEditPlan(words, dur, bold);
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, music: { assetId: "m", durationSec: 25 }, newId });
    const beds = doc.tracks.audio;
    expect(beds.length).toBe(Math.ceil(durationSec / 25));
    expect(beds[1]!.timelineStart).toBeCloseTo(25, 2);
    expect(beds.at(-1)!.timelineStart + beds.at(-1)!.duration).toBeCloseTo(durationSec, 2);
    expect(beds[0]!.fadeIn).toBeGreaterThan(0);
    expect(beds[0]!.fadeOut).toBeUndefined();
    expect(beds.at(-1)!.fadeOut).toBeGreaterThan(0);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("hook title fits the frame (first Hinglish test regression)", () => {
  const widthFrac = (line: string, font: string, size: number) => {
    const glyph: Record<string, number> = { Anton: 0.42, Montserrat: 0.62, "Playfair Display": 0.52 };
    return (line.length * size * (glyph[font] ?? 0.58)) / (1080 / 1920);
  };

  it("keeps a short title on one line at full size", () => {
    expect(fitTitle("Stop posting daily", "Anton", 0.055)).toEqual({ lines: ["Stop posting daily"], fontSizePct: 0.055 });
  });

  it("wraps a long title so every line fits, without losing words", () => {
    for (const [title, font, size] of [
      ["Stop checking your phone in the morning!", "Anton", 0.055],
      ["I almost quit my job on a Tuesday", "Playfair Display", 0.045],
      ["3 apps that save 2 hours daily", "Montserrat", 0.05],
      ["Supercalifragilistic expialidocious words keep going and going forever more", "Montserrat", 0.05],
    ] as const) {
      const { lines, fontSizePct } = fitTitle(title, font, size);
      expect(lines.join(" "), title).toBe(title);
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const l of lines.slice(0, 2)) expect(widthFrac(l, font, fontSizePct), l).toBeLessThanOrEqual(0.86 + 1e-9);
    }
  });

  it("stacks wrapped lines as centred, grouped clips around the recipe's y", () => {
    const words = speech("stop checking your phone in the morning it ruins your focus for the whole day so do this instead");
    const dur = words[words.length - 1]!.end / 1000 + 1;
    const plan = resolveAutoEditPlan([{ type: "hook", title: "Stop checking your phone in the morning!", fromWord: 0, toWord: 6 }], words, dur, bold);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId });
    const t = doc.tracks.text;
    expect(t.length).toBeGreaterThan(1);
    expect(t.map((x) => x.text).join(" ")).toBe("Stop checking your phone in the morning!");
    expect(new Set(t.map((x) => x.groupId)).size).toBe(1);
    expect(t[0]!.groupId).toBeTruthy();
    for (let i = 1; i < t.length; i++) expect(t[i - 1]!.y).toBeLessThan(t[i]!.y);
    expect((t[0]!.y + t[t.length - 1]!.y) / 2).toBeCloseTo(bold.hookTitle.y, 3);
    expect(t.every((x) => x.align === "center" && x.x === 0.5)).toBe(true);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("motion graphics (Phase 2)", async () => {
  const { applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS } = await import("./templates");
  const { GRAPHIC_Y, popKeyframes } = await import("./assemble");
  const { cleanGraphicText } = await import("./plan");
  const listicle = resolveAutoEditTemplate("listicle");
  const clean = resolveAutoEditTemplate("clean-minimal");
  // 60 words, 0.4 s apart: word i starts at 0.5 + 0.4 i.
  const words = speech(Array.from({ length: 60 }, (_, i) => `w${i}`).join(" "));
  const dur = words[words.length - 1]!.end / 1000 + 0.5;
  const at = (i: number) => words[i]!.start / 1000;

  it("every recipe's graphics use a whitelisted font and valid colours", () => {
    for (const t of AUTO_EDIT_TEMPLATES) {
      expect(FONT_WHITELIST, t.id).toContain(t.graphics.fontFamily);
      expect(t.graphics.accent, t.id).toMatch(/^#[0-9a-f]{6}$/i);
      expect(t.graphics.onAccent, t.id).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("keywords: capped per minute, spaced, kept out of the hook's opening, moved off cut pauses", () => {
    const actions: AutoEditAction[] = [
      { type: "keyword", word: 2, text: "TOO EARLY" },
      { type: "keyword", word: 10, text: "$10K" },
      { type: "keyword", word: 12, text: "TOO CLOSE" },
      { type: "keyword", word: 30, text: "3X" },
      { type: "keyword", word: 45, text: "NEVER" },
      { type: "keyword", word: 999, text: "OUT OF RANGE" },
    ];
    const plan = resolveAutoEditPlan(actions, words, dur, bold);
    // bold = 4/min over ~24.4 s → 2.
    expect(plan.graphics.keywords.map((k) => k.text)).toEqual(["$10K", "3X"]);
    expect(plan.graphics.keywords[0]!.sec).toBeCloseTo(at(10), 3);
  });

  it("points count up in order; topic and CTA only when the style uses them", () => {
    const actions: AutoEditAction[] = [
      { type: "point", fromWord: 10, number: 1, label: "Wake up early" },
      { type: "point", fromWord: 20, number: 3, label: "Skip a number is fine" },
      { type: "point", fromWord: 25, number: 2, label: "Out of order" },
      { type: "point", fromWord: 40, number: 4, label: "Drink water" },
      { type: "topic", text: "Morning routine" },
      { type: "cta", text: "Follow for part 2" },
    ];
    const l = resolveAutoEditPlan(actions, words, dur, listicle).graphics;
    expect(l.points.map((p) => p.number)).toEqual([1, 3, 4]);
    expect(l.topic).toBeNull(); // listicle has no topic tag
    expect(l.cta).toBe("Follow for part 2");
    const c = resolveAutoEditPlan(actions, words, dur, clean).graphics;
    expect(c.points).toEqual([]);
    expect(c.topic).toBe("Morning routine");
    expect(c.cta).toBeNull();
  });

  it("the Motion graphics switch turns all of it off", () => {
    const off = applyAutoEditOptions(listicle, { ...DEFAULT_AUTO_EDIT_OPTIONS, layers: { ...DEFAULT_AUTO_EDIT_OPTIONS.layers, graphics: false } });
    const g = resolveAutoEditPlan([{ type: "keyword", word: 10, text: "X" }, { type: "cta", text: "Follow" }, { type: "point", fromWord: 10, number: 1, label: "a" }], words, dur, off).graphics;
    expect(g).toEqual({ keywords: [], points: [], topic: null, cta: null, reveal: null });
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: off })).not.toContain('"type":"keyword"');
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: listicle })).toContain('"type":"point"');
  });

  it("strips control characters and newlines from on-screen text", () => {
    expect(cleanGraphicText("  Big\nwin\u0007 ", 24)).toBe("Big win");
  });

  it("assembles animated, grouped graphics that validate and never share a zone", () => {
    const plan = resolveAutoEditPlan([
      { type: "hook", title: "Five habits that changed my life" },
      { type: "point", fromWord: 12, number: 1, label: "Wake up early" },
      { type: "keyword", word: 14, text: "lands on point 1" },
      { type: "point", fromWord: 30, number: 2, label: "Walk every day" },
      { type: "keyword", word: 42, text: "10K steps" },
      { type: "cta", text: "Save this for later" },
    ], words, dur, listicle);
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: listicle, progressBarAssetId: "bar", newId });
    expect(validateDoc(doc)).toBeNull();
    const texts = doc.tracks.text;
    // Every graphic animates with exported keyframes, none with a preview-only entrance.
    expect(texts.every((t) => (t.keyframes?.length ?? 0) >= 4 && !t.entrance)).toBe(true);
    // Point cards: number + label in one group.
    const p1 = texts.filter((t) => t.name === "Point 1");
    expect(p1.map((t) => t.text)).toEqual(["1", "Wake up early"]);
    expect(new Set(p1.map((t) => t.groupId)).size).toBe(1);
    // Listicle allows 1 keyword in 24 s; it would land on point 1's card, so it is dropped.
    expect(plan.graphics.keywords).toHaveLength(1);
    expect(texts.filter((t) => t.name === "Keyword")).toHaveLength(0);
    // CTA over the closing seconds, on the accent fill.
    const cta = texts.find((t) => t.name === "Call to action")!;
    expect(cta.timelineStart + cta.duration).toBeCloseTo(durationSec, 2);
    expect(cta.bgColor).toBe(listicle.graphics.accent);
    // Progress bar: full length, its edge sliding from 0 to 1.
    const bar = doc.tracks.image[0]!;
    expect(bar.duration).toBeCloseTo(durationSec, 3);
    expect(bar.keyframes!.map((k) => k.x)).toEqual([0, 1]);
    expect(bar.y).toBe(GRAPHIC_Y.bar);
  });

  it("a keyword in a free stretch pops, upper-cased, in the accent colour", () => {
    const plan = resolveAutoEditPlan([{ type: "keyword", word: 20, text: "10k steps" }], words, dur, bold);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: bold, newId });
    const kw = doc.tracks.text.find((t) => t.name === "Keyword")!;
    expect(kw.text).toBe("10K STEPS");
    expect(kw.color).toBe(bold.graphics.accent);
    expect(kw.timelineStart).toBeGreaterThan(0);
    expect(validateDoc(doc)).toBeNull();
  });

  it("no progress bar without its image, and plans from before Phase 2 still assemble", () => {
    const plan = resolveAutoEditPlan([], words, dur, listicle);
    const legacy = { ...plan, graphics: undefined } as unknown as typeof plan;
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: legacy, template: listicle, newId });
    expect(doc.tracks.image).toHaveLength(0);
    expect(validateDoc(doc)).toBeNull();
  });

  it("pop keyframes: in from 60% and transparent, overshoot, settle, fade out by the end", () => {
    const k = popKeyframes(0.5, 0.3, 1.2);
    expect(k[0]).toMatchObject({ t: 0, scale: 0.6, opacity: 0 });
    expect(Math.max(...k.map((x) => x.scale))).toBeGreaterThan(1);
    expect(k[k.length - 1]).toMatchObject({ t: 1.2, opacity: 0 });
    for (let i = 1; i < k.length; i++) expect(k[i]!.t).toBeGreaterThan(k[i - 1]!.t);
  });
});

describe("sound effects (Phase 2)", async () => {
  const { AUTO_EDIT_SFX, SFX_LIMITS } = await import("./sfx");
  const { applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS } = await import("./templates");
  const words = speech(Array.from({ length: 80 }, (_, i) => `w${i}`).join(" "));
  const dur = words[words.length - 1]!.end / 1000 + 0.5;
  const fx = { whoosh: { assetId: "fx-w", durationSec: 0.8 }, pop: { assetId: "fx-p", durationSec: 0.5 }, hit: { assetId: "fx-h", durationSec: 0.8 }, riser: { assetId: "fx-r", durationSec: 2.5 } };
  const sfxOf = (doc: { tracks: { audio: { name?: string; timelineStart: number; assetId: string }[] } }) => doc.tracks.audio.filter((a) => a.name?.startsWith("SFX"));

  it("every recipe names effects that exist in the pack", () => {
    const ids = new Set<string>(AUTO_EDIT_SFX.map((s) => s.id));
    for (const t of AUTO_EDIT_TEMPLATES) for (const k of ["whoosh", "pop", "hit", "riser"] as const) {
      const id = t.sfx[k];
      if (id) expect(ids.has(id), `${t.id}.${k}`).toBe(true);
      if (id) expect(AUTO_EDIT_SFX.find((s) => s.id === id)!.kind, `${t.id}.${k}`).toBe(k);
    }
  });

  it("whoosh as B-roll comes in, pop on graphics (not the hook), hit on punch-ins — capped per 10 s", () => {
    const showcase = resolveAutoEditTemplate("product-showcase");
    const plan = resolveAutoEditPlan([
      { type: "hook", title: "This serum changed my skin" },
      { type: "punch_in", fromWord: 10, toWord: 12 },
      { type: "punch_in", fromWord: 22, toWord: 24 },
      { type: "punch_in", fromWord: 40, toWord: 42 },
      { type: "broll", fromWord: 15, toWord: 19, prompt: "close-up of a serum bottle on marble" },
      { type: "keyword", word: 30, text: "48 HOURS" },
      { type: "cta", text: "Link in bio" },
    ], words, dur, showcase);
    const broll = plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: "b1" }));
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: showcase, broll, sfx: fx, newId });
    expect(validateDoc(doc)).toBeNull();
    const placed = sfxOf(doc);
    expect(placed.length).toBeGreaterThan(0);
    // The whoosh leads its cutaway by a beat.
    const o = doc.tracks.overlay[0]!;
    expect(placed.some((p) => p.assetId === "fx-w" && Math.abs(p.timelineStart - (o.timelineStart - 0.15)) < 0.01)).toBe(true);
    // No pop over the opening hook title.
    expect(placed.some((p) => p.assetId === "fx-p" && p.timelineStart < 0.5)).toBe(false);
    // Caps.
    const ts = placed.map((p) => p.timelineStart).sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) expect(ts[i]! - ts[i - 1]!).toBeGreaterThanOrEqual(SFX_LIMITS.minGapSec - 1e-6);
    for (const t of ts) expect(ts.filter((u) => Math.abs(u - t) < 10).length).toBeLessThanOrEqual(SFX_LIMITS.per10Sec);
    // Effects aren't ducked under speech (they'd vanish) — only the music is.
    expect(doc.tracks.audio.filter((a) => a.name?.startsWith("SFX")).every((a) => !(a as { duck?: boolean }).duck)).toBe(true);
  });

  it("the riser ends exactly on the last big punch-in", () => {
    const story = resolveAutoEditTemplate("story-time");
    const plan = resolveAutoEditPlan([{ type: "punch_in", fromWord: 60, toWord: 62 }], words, dur, story);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: story, sfx: fx, newId });
    const zoomAt = doc.tracks.video.find((c) => (c.scale ?? 1) > 1)!.timelineStart;
    const riser = sfxOf(doc).find((p) => p.assetId === "fx-r")!;
    expect(riser.timelineStart + 2.5).toBeCloseTo(zoomAt, 2);
  });

  it("the Sound effects switch leaves them all out", () => {
    const off = applyAutoEditOptions(resolveAutoEditTemplate("bold-talker"), { ...DEFAULT_AUTO_EDIT_OPTIONS, layers: { ...DEFAULT_AUTO_EDIT_OPTIONS.layers, sfx: false } });
    expect(off.sfx).toMatchObject({ whoosh: null, pop: null, hit: null, riser: null });
  });
});

describe("Phase 2 templates: looks, letterbox, before/after", () => {
  const words = speech(Array.from({ length: 60 }, (_, i) => `w${i}`).join(" "));
  const dur = words[words.length - 1]!.end / 1000 + 0.5;

  it("Story Time's film grain covers the take; Hype's shake only the punch-ins", () => {
    const story = resolveAutoEditTemplate("story-time");
    const s = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: resolveAutoEditPlan([], words, dur, story), template: story, newId }).doc;
    expect(s.tracks.video.every((c) => c.effect === "filmGrain" && c.effectStrength === 0.5)).toBe(true);
    const hype = resolveAutoEditTemplate("hype-motivation");
    const plan = resolveAutoEditPlan([{ type: "punch_in", fromWord: 20, toWord: 23 }], words, dur, hype);
    const h = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: hype, newId }).doc;
    const zoomed = h.tracks.video.filter((c) => (c.scale ?? 1) > 1);
    expect(zoomed.length).toBeGreaterThan(0);
    expect(zoomed.every((c) => c.effect === "shake")).toBe(true);
    expect(h.tracks.video.filter((c) => (c.scale ?? 1) === 1).every((c) => !c.effect)).toBe(true);
    expect(validateDoc(h)).toBeNull();
  });

  it("Cinematic Vlog lays a full-frame letterbox under everything else on the image track", () => {
    const cine = resolveAutoEditTemplate("cinematic-vlog");
    const { doc, durationSec } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: resolveAutoEditPlan([], words, dur, cine), template: cine, letterboxAssetId: "lb", newId });
    expect(doc.tracks.image[0]).toMatchObject({ name: "Letterbox", assetId: "lb", x: 0.5, y: 0.5, scalePct: 1, timelineStart: 0 });
    expect(doc.tracks.image[0]!.duration).toBeCloseTo(durationSec, 3);
    expect(doc.tracks.video.every((c) => c.filter === "tealOrange")).toBe(true);
  });

  it("Before / After: BEFORE up to the reveal, AFTER from it", () => {
    const ba = resolveAutoEditTemplate("before-after");
    const plan = resolveAutoEditPlan([{ type: "hook", title: "My skin in 30 days" }, { type: "reveal", word: 30 }], words, dur, ba);
    expect(plan.graphics.reveal).toBeCloseTo(words[30]!.start / 1000, 3);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: ba, newId });
    const before = doc.tracks.text.find((t) => t.name === "Before tag")!;
    const after = doc.tracks.text.find((t) => t.name === "After tag")!;
    expect(before.text).toBe("BEFORE");
    expect(after.text).toBe("AFTER");
    expect(before.timelineStart + before.duration).toBeLessThanOrEqual(after.timelineStart);
    expect(after.bgColor).toBe(ba.graphics.accent);
    expect(validateDoc(doc)).toBeNull();
    // No reveal in the first seconds, and only templates that use it get one.
    expect(resolveAutoEditPlan([{ type: "reveal", word: 1 }], words, dur, ba).graphics.reveal).toBeNull();
    expect(resolveAutoEditPlan([{ type: "reveal", word: 30 }], words, dur, bold).graphics.reveal).toBeNull();
  });

  it("Faceless Voiceover may plan up to 10 B-roll shots; others stay at their own cap", async () => {
    const { applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS, MAX_BROLL } = await import("./templates");
    const face = applyAutoEditOptions(resolveAutoEditTemplate("faceless-voiceover"), DEFAULT_AUTO_EDIT_OPTIONS);
    expect(face.broll.max).toBe(MAX_BROLL);
    expect(applyAutoEditOptions(bold, DEFAULT_AUTO_EDIT_OPTIONS).broll.max).toBe(bold.broll.max);
  });

  it("\"Let AI choose\" describes every template to the model", () => {
    for (const t of AUTO_EDIT_TEMPLATES) expect(t.chooseHint).not.toMatch(/\n/);
  });
});
