// Editor Phase 7: the AI copilot's plan is validated and applied here.

import { describe, expect, it } from "vitest";
import { applyCopilotPlan, buildCopilotPrompt, describeAction, parseCopilotPlan, summarizeDoc } from "./copilot";
import { applyTranslatedWords, captionTrackWords } from "./caption-generation";
import { validateDoc, type CaptionClip, type TimelineDoc, type VideoClip } from "./types";

const v = (id: string, start: number, dur: number): VideoClip => ({ type: "video", id, assetId: "a", timelineStart: start, duration: dur, srcIn: 0, volume: 1, muted: false });
const doc = (): TimelineDoc => ({ version: 1, aspect: "9:16", fps: 30, tracks: { video: [v("a", 0, 3), v("b", 3, 3)], text: [], audio: [], image: [], caption: [], overlay: [] } });

describe("parseCopilotPlan", () => {
  it("keeps known actions, clamps values and drops everything else", () => {
    const plan = parseCopilotPlan(`Sure! [
      {"action":"setFilterAll","filter":"cinematic"},
      {"action":"setTransitionAll","transition":"dissolve","duration":9},
      {"action":"setAdjustAll","brightness":2},
      {"action":"runShell","cmd":"rm -rf /"},
      {"action":"setFilterAll","filter":"nope"},
      {"action":"addTitle","text":"  Big news  "}
    ]`);
    expect(plan).toEqual([
      { action: "setFilterAll", filter: "cinematic" },
      { action: "setTransitionAll", transition: "dissolve", duration: 2 },
      { action: "setAdjustAll", brightness: 0.3 },
      { action: "addTitle", text: "Big news" },
    ]);
  });

  it("returns nothing for prose or broken JSON", () => {
    expect(parseCopilotPlan("I can't help with that")).toEqual([]);
    expect(parseCopilotPlan("[{oops")).toEqual([]);
  });

  it("caps the plan length", () => {
    const many = JSON.stringify(Array.from({ length: 20 }, () => ({ action: "setFps", fps: 60 })));
    expect(parseCopilotPlan(many)).toHaveLength(8);
  });
});

describe("applyCopilotPlan", () => {
  it("applies a look, transitions, fades and a title as a valid document", () => {
    const out = applyCopilotPlan(doc(), parseCopilotPlan(JSON.stringify([
      { action: "setFilterAll", filter: "golden" },
      { action: "setTransitionAll", transition: "fade", duration: 0.8 },
      { action: "fadeInOut", seconds: 1 },
      { action: "addTitle", text: "Hello", at: 0.5 },
      { action: "setNormalizeAudio", on: true },
    ])), () => "t1");
    expect(out.tracks.video.map((c) => c.filter)).toEqual(["golden", "golden"]);
    expect(out.tracks.video[0]).toMatchObject({ transitionOut: "fade", transitionDurationSec: 0.8, fadeIn: 1 });
    expect(out.tracks.video[1]!.transitionOut).toBeUndefined();
    expect(out.tracks.video[1]!.fadeOut).toBe(1);
    expect(out.tracks.text[0]).toMatchObject({ id: "t1", text: "Hello", timelineStart: 0.5 });
    expect(out.normalizeAudio).toBe(true);
    expect(validateDoc(out)).toBeNull();
  });

  it("describes every step in plain words, and the prompt lists only real presets", () => {
    expect(describeAction({ action: "setSpeedAll", speed: 2 })).toBe("Play every clip at 2×");
    const prompt = buildCopilotPrompt("make it pop", summarizeDoc(doc()));
    expect(prompt).toContain("cinematic");
    expect(prompt).not.toContain("zoomOut"); // no ffmpeg transition behind it
  });
});

describe("translate all captions", () => {
  const cue = (id: string, start: number, words: [string, number, number][]): CaptionClip => ({
    type: "caption", id, timelineStart: start, duration: 2, text: words.map((w) => w[0]).join(" "), highlightMode: "none",
    fontFamily: "Arial", fontSizePct: 0.04, color: "#ffffff", bold: true, x: 0.5, y: 0.8, bgColor: null,
    words: words.map(([word, s, e]) => ({ word, startMs: s, endMs: e })),
  } as CaptionClip);

  it("sends timeline times and puts translated words back on their cues", () => {
    const cues = [cue("a", 1, [["hello", 0, 500], ["world", 600, 1200]]), cue("b", 4, [["bye", 0, 700]])];
    expect(captionTrackWords(cues)).toEqual([
      { word: "hello", start: 1000, end: 1500 }, { word: "world", start: 1600, end: 2200 }, { word: "bye", start: 4000, end: 4700 },
    ]);
    const out = applyTranslatedWords(cues, [
      { word: "hola", start: 1000, end: 1400 }, { word: "mundo", start: 1500, end: 2200 }, { word: "adiós", start: 4000, end: 4700 },
    ]);
    expect(out.map((c) => c.text)).toEqual(["hola mundo", "adiós"]);
    expect(out[0]!.words![1]).toEqual({ word: "mundo", startMs: 500, endMs: 1200 });
  });

  it("keeps a cue's text when no translated word lands in it", () => {
    const cues = [cue("a", 0, [["hi", 0, 300]])];
    expect(applyTranslatedWords(cues, [])[0]!.text).toBe("hi");
  });
});
