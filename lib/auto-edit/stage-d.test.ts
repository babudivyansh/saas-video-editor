import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import type { WordTiming } from "@/utils/elevenlabs";
import { DEFAULT_DOC, validateDoc } from "@/lib/editor/types";
import { cropFilter } from "@/lib/editor/filtergraph";
import { resolveAutoEditTemplate } from "./templates";
import { resolveAutoEditPlan, buildAutoEditPrompt } from "./plan";
import { assembleAutoEditDoc, readableInk, speakerFaceX, speakerTurnPoints } from "./assemble";
import { timedTranscript, type TakeVision } from "./vision";
import { peaksFromSamples } from "./beats";

let n = 0;
const newId = () => `d-${++n}`;
function talk(lines: [string, string][], gap = 0.1): WordTiming[] {
  const out: WordTiming[] = [];
  let t = 0.5;
  for (const [speaker, text] of lines) {
    for (const word of text.split(" ")) {
      out.push({ word, start: Math.round(t * 1000), end: Math.round((t + 0.3) * 1000), speaker });
      t += 0.3 + gap;
    }
    t += 0.4;
  }
  return out;
}
const words = talk([
  ["speaker_0", "welcome back Raj thanks for coming on the show today it means a lot to us"],
  ["speaker_1", "thanks Anita it is great to be here and talk about building a brand from zero"],
  ["speaker_0", "so what was the very first thing you did when you started out"],
  ["speaker_1", "honestly I just posted every day for a year and learned what people wanted"],
]);
const dur = words[words.length - 1]!.end / 1000 + 1;
const twoFaces = { x: 0.15, y: 0.2, w: 0.15, h: 0.3 };
const rightFace = { x: 0.7, y: 0.2, w: 0.15, h: 0.3 };

describe("podcast: speaker follow + split screen", () => {
  it("finds the turns and the talker's face", () => {
    const turns = speakerTurnPoints(words);
    expect(turns).toHaveLength(3);
    const vision: TakeVision = { shots: [{ startSec: 0, endSec: dur, type: "talking_head", lighting: "ok", faces: [twoFaces, rightFace] }], speakerFace: { speaker_0: 0, speaker_1: 1 }, pointers: [] };
    expect(speakerFaceX(words, vision, 0, turns[0]!)).toBeCloseTo(0.225, 3);
    expect(speakerFaceX(words, vision, turns[0]!, turns[1]!)).toBeCloseTo(0.775, 3);
  });

  it("each piece of a landscape podcast centres on its speaker", () => {
    const t = resolveAutoEditTemplate("podcast-clip");
    const plan = resolveAutoEditPlan([], words, dur, t);
    const vision: TakeVision = { shots: [{ startSec: 0, endSec: dur, type: "talking_head", lighting: "ok", faces: [twoFaces, rightFace] }], speakerFace: { speaker_0: 0, speaker_1: 1 }, pointers: [] };
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, sourceAspect: 16 / 9, analysis: { vision } });
    const xs = new Set(doc.tracks.video.map((c) => c.focusX));
    expect(xs.has(0.225)).toBe(true);
    expect(xs.has(0.775)).toBe(true);
    expect(validateDoc(doc)).toBeNull();
  });

  it("two people in frame: a cropped half each, with names when heard", () => {
    const t = resolveAutoEditTemplate("podcast-clip");
    const plan = resolveAutoEditPlan([{ type: "speaker", speaker: "speaker_1", name: "Raj" }, { type: "speaker", speaker: "speaker_0", name: "Anita" }, { type: "speaker", speaker: "speaker_9", name: "Ghost" }], words, dur, t);
    expect(plan.graphics.speakers).toEqual({ speaker_1: "Raj", speaker_0: "Anita" });
    const vision: TakeVision = { shots: [{ startSec: 0, endSec: dur, type: "two_people", lighting: "ok", faces: [twoFaces, rightFace] }], speakerFace: { speaker_0: 0, speaker_1: 1 }, pointers: [] };
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, sourceAspect: 16 / 9, analysis: { vision } });
    const halves = doc.tracks.overlay.filter((o) => o.crop);
    expect(halves.length).toBe(doc.tracks.video.length * 2);
    expect(halves[0]!.crop!.w).toBeCloseTo(0.633, 2);
    expect(new Set(halves.map((o) => o.y))).toEqual(new Set([0.25, 0.75]));
    expect(doc.tracks.text.filter((x) => x.name === "Speaker label").map((x) => x.text)).toContain("Raj");
    expect(validateDoc(doc)).toBeNull();
  });

  it("the planner hears the turns only for the podcast style", () => {
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: resolveAutoEditTemplate("podcast-clip") })).toContain(`"type":"speaker"`);
    expect(buildAutoEditPrompt({ words, durationSec: dur, template: resolveAutoEditTemplate("bold-talker") })).not.toContain(`"type":"speaker"`);
  });
});

describe("cinematic, before/after, aesthetic", () => {
  const solo = talk([["speaker_0", "we drove up the coast at sunrise and the light over the water was unreal so we stopped for coffee and watched the waves for an hour"]]);
  const sdur = solo[solo.length - 1]!.end / 1000 + 1;
  const at = (w: string) => solo.findIndex((x) => x.word === w);

  it("B-roll ramps into slow motion and lands on a beat", () => {
    const t = resolveAutoEditTemplate("cinematic-vlog");
    const plan = resolveAutoEditPlan([{ type: "broll", fromWord: at("light"), toWord: at("unreal"), prompt: "sunrise over the sea" }], solo, sdur, t);
    const broll = plan.broll.map((b) => ({ startSec: b.startSec, endSec: b.endSec, assetId: "b1" }));
    const plain = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: sdur, words: solo, plan, template: { ...t, beatSync: false, speedRamps: false }, newId, broll }).doc;
    const start = plain.tracks.overlay[0]!.timelineStart;
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: sdur, words: solo, plan, template: t, newId, broll, music: { assetId: "m", durationSec: 60 }, musicBeats: [start + 0.2] });
    const parts = doc.tracks.overlay;
    expect(parts).toHaveLength(2);
    expect(parts[0]!.timelineStart).toBeCloseTo(start + 0.2, 2);
    expect(parts[1]!.speed).toBe(0.5);
    expect(parts[1]!.srcIn).toBeCloseTo(parts[0]!.duration, 3);
    expect(validateDoc(doc)).toBeNull();
  });

  it("Before/After wipes into the reveal", () => {
    const t = resolveAutoEditTemplate("before-after");
    const plan = resolveAutoEditPlan([{ type: "reveal", word: at("coffee") }], solo, sdur, t);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: sdur, words: solo, plan, template: t, newId });
    expect(doc.tracks.video.filter((c) => c.transitionOut === "wipe")).toHaveLength(1);
    expect(validateDoc(doc)).toBeNull();
  });

  it("Aesthetic gets a few soft light leaks", () => {
    const t = resolveAutoEditTemplate("aesthetic-soft");
    const plan = resolveAutoEditPlan([], solo, sdur, t);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: sdur, words: solo, plan, template: t, newId, leakAssetId: "leak" });
    const leaks = doc.tracks.image.filter((i) => i.assetId === "leak");
    expect(leaks.length).toBeGreaterThan(0);
    expect(leaks.length).toBeLessThanOrEqual(5);
    expect(Math.max(...leaks[0]!.keyframes!.map((k) => k.opacity))).toBeCloseTo(0.55);
    expect(validateDoc(doc)).toBeNull();
  });
});

describe("helpers", () => {
  it("dark accents read as white; others keep their colour", () => {
    expect(readableInk("#1e3a8a")).toBe("#ffffff");
    expect(readableInk("#facc15")).toBe("#facc15");
  });
  it("overlay crop validates and renders", () => {
    const o = { type: "overlay", id: "o", assetId: "a", srcIn: 0, timelineStart: 0, duration: 1, volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane: 0 } as const;
    const doc = (crop: unknown) => ({ ...structuredClone(DEFAULT_DOC), tracks: { ...DEFAULT_DOC.tracks, overlay: [{ ...o, crop } as never] } });
    expect(validateDoc(doc({ x: 0.2, y: 0, w: 0.6, h: 1 }))).toBeNull();
    expect(validateDoc(doc({ x: 0.6, y: 0, w: 0.6, h: 1 }))).toBe("overlay clip invalid crop");
    expect(cropFilter({ x: 0.2, y: 0, w: 0.633, h: 1 })).toBe("crop=w=trunc(iw*0.633/2)*2:h=trunc(ih*1/2)*2:x=iw*0.2:y=ih*0");
  });
  it("timed transcript lines for the vision prompt", () => {
    expect(timedTranscript(words).split("\n")[0]).toMatch(/^0\.5s: welcome back Raj/);
  });
  it("peak envelope from samples", () => {
    const s = new Float32Array(800).fill(0.1);
    s[500] = -0.9;
    const p = peaksFromSamples(s, 8000, 50);
    expect(p.length).toBe(5);
    expect(p[3]).toBeCloseTo(0.9);
  });
});
