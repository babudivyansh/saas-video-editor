import { describe, expect, it, vi } from "vitest";

// plan.ts reaches lib/env through the Gemini helper; no real key is needed.
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import type { WordTiming } from "@/utils/elevenlabs";
import { validateDoc, type TimelineDoc, type VideoClip } from "@/lib/editor/types";
import { DEFAULT_DOC } from "@/lib/editor/types";
import { AUTO_EDIT_TEMPLATES, applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS, resolveAutoEditTemplate, templateExtraCredits } from "./templates";
import { fallbackAutoEditPlan, type AutoEditPlan } from "./plan";
import {
  addBehindCutout, applyTransitionPack, assembleAutoEditDoc, behindCutoutRange, dropBehind, FREEZE_SEC, isRealCut,
  MAX_RAMPS, rampHeldBeats, RAMP_SPEED, TRANSITION_RECIPE,
} from "./assemble";
import { momentAt, templatePreview } from "./previews";

/** n words of `dur` s with `gap` s between them; every 6th gap is a held beat of `beat` s. Times in ms. */
function speech(n: number, dur = 0.3, gap = 0.1, beat = 0.42): WordTiming[] {
  let t = 0.4;
  return Array.from({ length: n }, (_, i) => {
    const w = { word: `w${i}`, start: Math.round(t * 1000), end: Math.round((t + dur) * 1000) };
    t += dur + (i % 6 === 5 ? beat : gap);
    return w;
  });
}
let id = 0;
const newId = () => `tr-${++id}`;
const words = speech(90);
const dur = words[words.length - 1]!.end / 1000 + 0.5;

/** A planner-like plan: a hook title, punch-ins and point starts. */
function richPlan(t = resolveAutoEditTemplate("velocity")): AutoEditPlan {
  const plan = fallbackAutoEditPlan(words, dur, t);
  plan.hook.title = "ONE TRICK CHANGED EVERYTHING";
  plan.zooms = [{ start: 5, end: 7 }, { start: 12, end: 14 }, { start: 20, end: 22 }];
  plan.graphics.points = [{ sec: 5, number: 1, label: "First" }, { sec: 12, number: 2, label: "Second" }];
  return plan;
}

function clip(over: Partial<VideoClip>): VideoClip {
  return { type: "video", id: newId(), assetId: "a", srcIn: 0, timelineStart: 0, duration: 2, volume: 1, muted: false, ...over };
}
function docOf(video: VideoClip[]): TimelineDoc {
  const d = structuredClone(DEFAULT_DOC);
  d.tracks.video = video;
  return d;
}

describe("every trend template", () => {
  it("assembles into a valid editor doc with its hook pack and moments", () => {
    for (const base of AUTO_EDIT_TEMPLATES) {
      const t = applyAutoEditOptions(base, DEFAULT_AUTO_EDIT_OPTIONS);
      const r = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: richPlan(t), template: t, newId, toggleAssets: { off: "toff", on: "ton" } });
      expect(validateDoc(r.doc), base.id).toBeNull();
      // Hook styles other than plain announce themselves first.
      if (t.hookStyle && t.hookStyle !== "plain") expect(r.moments[0]?.at, base.id).toBe(0);
      // Moments are in output seconds, inside the edit.
      for (const m of r.moments) expect(m.at, base.id).toBeLessThanOrEqual(r.durationSec);
    }
  });

  it("only Behind the Head costs extra (its cut-out)", () => {
    expect(AUTO_EDIT_TEMPLATES.filter((t) => templateExtraCredits(t.id) > 0).map((t) => t.id)).toEqual(["behind-the-head"]);
    expect(templateExtraCredits("auto")).toBe(0);
  });

  it("the hook switch turns the hook pack off, the graphics switch the transitions, the cuts switch the ramps", () => {
    const off = applyAutoEditOptions(resolveAutoEditTemplate("velocity"), { ...DEFAULT_AUTO_EDIT_OPTIONS, layers: { ...DEFAULT_AUTO_EDIT_OPTIONS.layers, hook: false, graphics: false, cuts: false } });
    expect(off.hookStyle).toBe("plain");
    expect(off.transitions).toBeUndefined();
    expect(off.velocity).toBe(false);
  });
});

describe("transition packs", () => {
  it("a real cut is a jump in the source (or a ramp snapping back), not a punch-in split", () => {
    expect(isRealCut(clip({ srcIn: 0, duration: 2 }), clip({ srcIn: 2 }))).toBe(false);
    expect(isRealCut(clip({ srcIn: 0, duration: 2 }), clip({ srcIn: 3 }))).toBe(true);
    // A half-speed piece shows 1 s of a 2 s silence; the next piece starts at the silence's end.
    expect(isRealCut(clip({ srcIn: 0, duration: 2, speed: 0.5 }), clip({ srcIn: 2 }))).toBe(true);
  });

  it("flash: white dip on real cuts, a shake over the start of the next shot, spaced and never in the hook", () => {
    const v = [
      clip({ srcIn: 0, timelineStart: 0, duration: 2 }),
      clip({ srcIn: 3, timelineStart: 2, duration: 2 }), // cut, but inside the hook (notBefore 2.5)
      clip({ srcIn: 6, timelineStart: 4, duration: 2 }), // cut at 4
      clip({ srcIn: 8, timelineStart: 6, duration: 2 }), // continuous: no transition
      clip({ srcIn: 11, timelineStart: 8, duration: 0.4 }), // cut at 8, but too short
      clip({ srcIn: 13, timelineStart: 8.4, duration: 2 }), // cut at 8.4 but within 3 s of the last
      clip({ srcIn: 20, timelineStart: 10.4, duration: 2 }), // cut at 10.4
    ];
    const d = docOf(v);
    const out = applyTransitionPack(d, { style: "flash", at: "cuts", minSpacingSec: 3 }, [], 2.5);
    expect(out.map((o) => o.at)).toEqual([4, 10.4]);
    expect(out.every((o) => o.sfx === "hit")).toBe(true);
    expect(d.tracks.video[1]!.transitionOut).toBe("dipToWhite");
    expect(d.tracks.video[1]!.transitionDurationSec).toBe(TRANSITION_RECIPE.flash.sec);
    expect(d.tracks.video[2]).toMatchObject({ effect: "shake", effectStart: 0, effectEnd: 0.3 });
    expect(validateDoc(d)).toBeNull();
  });

  it("whip: a smooth slide with a blur over both sides; an existing effect is kept", () => {
    const d = docOf([
      clip({ srcIn: 0, timelineStart: 0, duration: 3 }),
      clip({ srcIn: 5, timelineStart: 3, duration: 3, effect: "shake" }),
    ]);
    applyTransitionPack(d, { style: "whip", at: "cuts", minSpacingSec: 3 }, [], 1);
    expect(d.tracks.video[0]).toMatchObject({ transitionOut: "smoothLeft", effect: "whipBlur", effectStart: 2.86, effectEnd: 3 });
    expect(d.tracks.video[1]!.effect).toBe("shake");
    expect(d.tracks.video[1]!.effectStart).toBeUndefined();
  });

  it("points: only where a punch-in or a new point starts", () => {
    const d = docOf([
      clip({ srcIn: 0, timelineStart: 0, duration: 3 }),
      clip({ srcIn: 4, timelineStart: 3, duration: 3 }), // a real cut, but not a point
      clip({ srcIn: 7, timelineStart: 6, duration: 3, scale: 1.2 }), // punch-in at 6
      clip({ srcIn: 10, timelineStart: 9, duration: 3 }),
      clip({ srcIn: 13, timelineStart: 12, duration: 3 }), // point card at 12.3
    ]);
    const out = applyTransitionPack(d, { style: "zoom", at: "points", minSpacingSec: 2 }, [12.3], 1);
    expect(out.map((o) => o.at)).toEqual([6, 12]);
  });
});

describe("Velocity", () => {
  it("ramps held beats into slow motion without moving any timing", () => {
    const d = docOf([clip({ srcIn: 0, timelineStart: 0, duration: 30 })]);
    const w = speech(60, 0.3, 0.1, 0.5);
    const at = rampHeldBeats(d, w, newId);
    expect(at.length).toBeGreaterThan(0);
    expect(at.length).toBeLessThanOrEqual(MAX_RAMPS);
    const v = d.tracks.video;
    // Back to back, same total length.
    for (let i = 1; i < v.length; i++) expect(v[i]!.timelineStart).toBeCloseTo(v[i - 1]!.timelineStart + v[i - 1]!.duration, 3);
    expect(v[v.length - 1]!.timelineStart + v[v.length - 1]!.duration).toBeCloseTo(30, 3);
    const slow = v.filter((c) => c.speed === RAMP_SPEED);
    expect(slow).toHaveLength(at.length);
    // The slow pieces are silences (muted) and no word falls inside one.
    for (const s of slow) {
      expect(s.volume).toBe(0);
      expect(w.some((x) => x.start / 1000 < s.srcIn + s.duration && x.end / 1000 > s.srcIn)).toBe(false);
    }
    expect(validateDoc(d)).toBeNull();
  });

  it("holds the opening frame under the title, then flashes into the edit", () => {
    const t = applyAutoEditOptions(resolveAutoEditTemplate("velocity"), DEFAULT_AUTO_EDIT_OPTIONS);
    const r = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: richPlan(t), template: t, newId });
    const [held, next] = r.doc.tracks.video;
    expect(held).toMatchObject({ timelineStart: 0, duration: FREEZE_SEC, freeze: true, muted: true, transitionOut: "dipToWhite" });
    expect(next!.timelineStart).toBeCloseTo(FREEZE_SEC, 3);
    const title = r.doc.tracks.text.find((c) => !c.name)!;
    expect(title.timelineStart).toBe(0);
    expect(r.moments[0]).toEqual({ at: 0, label: "Freeze, then snap" });
    // Everything after the hold moved by its length.
    const plain = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: richPlan(t), template: { ...t, hookStyle: "plain" }, newId });
    expect(r.durationSec).toBeCloseTo(plain.durationSec + FREEZE_SEC, 3);
    expect(r.doc.tracks.caption[0]!.timelineStart).toBeCloseTo(plain.doc.tracks.caption[0]!.timelineStart + FREEZE_SEC, 3);
    expect(validateDoc(r.doc)).toBeNull();
  });
});

describe("hook packs", () => {
  const assemble = (id: string) => {
    const t = applyAutoEditOptions(resolveAutoEditTemplate(id), DEFAULT_AUTO_EDIT_OPTIONS);
    return assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: richPlan(t), template: t, newId, toggleAssets: { off: "toff", on: "ton" } });
  };

  it("Behind the Head: the title goes under a cut-out of the speaker (or back in front without one)", () => {
    const r = assemble("behind-the-head");
    const titles = r.doc.tracks.text.filter((c) => c.behind);
    expect(titles.length).toBeGreaterThan(0);
    const range = behindCutoutRange(r.doc)!;
    expect(range.clip).toBe(r.doc.tracks.video[0]);
    addBehindCutout(r.doc, { assetId: "cut", durationSec: 1.5 }, newId);
    const cut = r.doc.tracks.overlay.find((o) => o.assetId === "cut")!;
    expect(cut).toMatchObject({ timelineStart: 0, duration: 1.5, scalePct: 1, x: 0.5, y: 0.5, muted: true });
    expect(titles.every((c) => c.duration <= 1.5)).toBe(true);
    expect(validateDoc(r.doc)).toBeNull();
    const again = assemble("behind-the-head");
    dropBehind(again.doc);
    expect(again.doc.tracks.text.some((c) => c.behind)).toBe(false);
  });

  it("Small Text Zoom: tiny text grows past full size on the drop, with a hit", () => {
    const r = assemble("small-text-zoom");
    const kf = r.doc.tracks.text.find((c) => !c.name)!.keyframes!;
    expect(kf[0]!.scale).toBe(0.2);
    expect(Math.max(...kf.map((k) => k.scale))).toBeGreaterThan(1);
    expect(r.moments[0]!.label).toBe("Small text zoom");
  });

  it("Toggle Reveal: the switch flips on, then the topic slides out of it", () => {
    const r = assemble("toggle-reveal");
    const off = r.doc.tracks.image.find((c) => c.name === "Toggle off")!;
    const on = r.doc.tracks.image.find((c) => c.name === "Toggle on")!;
    expect(off.timelineStart).toBe(0);
    expect(on.timelineStart).toBeCloseTo(off.duration, 3);
    const title = r.doc.tracks.text.find((c) => !c.name)!;
    expect(title.keyframes![0]!.t).toBeGreaterThan(off.duration);
  });

  it("Glitch Gamer: red and cyan ghosts of the title and a glitch on the opening shot", () => {
    const r = assemble("glitch-gamer");
    expect(r.doc.tracks.text.filter((c) => c.name === "Glitch ghost").map((c) => c.color).sort()).toContain("#ff2d55");
    expect(r.doc.tracks.video[0]).toMatchObject({ effectStart: 0 });
  });
});

describe("previews", () => {
  it("labels the latest moment for 1.6 s, and has no preview until the builder has run", () => {
    const m = [{ at: 0, label: "Hook" }, { at: 3, label: "Flash cut" }];
    expect(momentAt(m, 0.5)).toBe("Hook");
    expect(momentAt(m, 2)).toBeNull();
    expect(momentAt(m, 3.2)).toBe("Flash cut");
    expect(templatePreview("nope")).toBeNull();
  });
});
