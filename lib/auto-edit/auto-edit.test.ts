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
  it("has five unique, valid recipes", () => {
    expect(AUTO_EDIT_TEMPLATES).toHaveLength(5);
    expect(new Set(AUTO_EDIT_TEMPLATES.map((t) => t.id)).size).toBe(5);
    for (const t of AUTO_EDIT_TEMPLATES) {
      expect(isKnownTemplateId(t.captionTemplateId), t.id).toBe(true);
      expect(FONT_WHITELIST).toContain(t.hookTitle.fontFamily);
      expect(t.look.filter in FILTER_PRESETS).toBe(true);
      expect(t.zoom.scale).toBeGreaterThan(1);
      expect(t.zoom.scale).toBeLessThanOrEqual(1.3);
    }
  });

  it("falls back to Bold Talker for an unknown id", () => {
    expect(resolveAutoEditTemplate("nope").id).toBe("bold-talker");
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
    expect(applyTweak("style", base, "bold-talker", "story-time")!.templateId).toBe("story-time");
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
