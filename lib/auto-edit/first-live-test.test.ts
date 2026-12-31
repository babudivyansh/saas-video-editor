// What the first real edit on production got wrong (2026-12-25): the picture
// drifted ~6 s behind the captions, a spoken countdown was cut as a "retake",
// a cut word still flashed as a caption, the sky was blown out and "fifteen"
// never became a counter.
import { describe, expect, it } from "vitest";
import type { WordTiming } from "@/utils/elevenlabs";
import { DEFAULT_DOC, type TimelineDoc } from "@/lib/editor/types";
import { buildFilterGraph } from "@/lib/editor/filtergraph";
import { assembleAutoEditDoc } from "./assemble";
import { correctionAdjust } from "./analyze";
import { counterFrames, digitsForCounter, parseCounterNumber } from "./counter";
import { graphicHtml } from "./graphics/page";
import { readNumberWords, spokenTokens } from "./numbers";
import { fallbackAutoEditPlan, isSafeModelCut, joinWordlessGaps, resolveAutoEditPlan } from "./plan";
import { findAutoEditTemplate } from "./templates";

const at = (list: [string, number, number][]): WordTiming[] => list.map(([word, start, end]) => ({ word, start, end }));
const say = (text: string): WordTiming[] => text.split(" ").map((word, i) => ({ word, start: i * 400, end: i * 400 + 300 }));
const template = findAutoEditTemplate("premium-talker")!;

// Words 20-31 of the real take, on its own clock.
const COUNTDOWN = at([
  ["Watch", 8480, 8680], ["its", 8720, 8860], ["altitude.", 8940, 9480], ["Sixty", 10160, 10460], ["kilometers.", 10520, 11160],
  ["Fifty-nine.", 11680, 12340], ["Fifty-eight.", 13000, 13660], ["Fifty-nine.", 15080, 15680], ["Sixty.", 16460, 16900],
  ["It", 17620, 17720], ["came", 17800, 17960], ["in", 18020, 18100], ["so", 18300, 18460], ["fast", 18620, 19020],
  ["that", 19160, 19280], ["Earth", 19340, 19600], ["curved", 19680, 20000], ["away", 20080, 20360],
]);

describe("model cuts", () => {
  it("never cuts a countdown, whatever the model calls it", () => {
    for (const reason of ["retake", "false_start", "tangent"] as const) {
      expect(isSafeModelCut(COUNTDOWN, 3, 8, reason)).toBe(false);
      expect(isSafeModelCut(COUNTDOWN, 5, 6, reason)).toBe(false);
    }
    const plan = resolveAutoEditPlan([{ type: "cut", fromWord: 3, toWord: 8, reason: "retake" }], COUNTDOWN, 21, template);
    expect(plan.stats.retakes).toBe(0);
    for (const w of COUNTDOWN) expect(plan.cuts.some((c) => c.start * 1000 <= w.start && c.end * 1000 >= w.end)).toBe(false);
  });

  it("still cuts a line that is said again, figures included", () => {
    expect(isSafeModelCut(say("today I will show you how today I will show you how it works"), 0, 5, "retake")).toBe(true);
    expect(isSafeModelCut(say("we made ten thousand we made ten thousand dollars last year"), 0, 3, "retake")).toBe(true);
    expect(isSafeModelCut(say("आज मैं आपको दिखाऊंगा कि आज मैं आपको दिखाऊंगा कैसे"), 0, 4, "retake")).toBe(true);
  });

  it("keeps a long line the model calls a retake when it is never repeated", () => {
    expect(isSafeModelCut(say("this asteroid blazed over mountains while nobody watched below"), 0, 5, "retake")).toBe(false);
  });

  it("joins cuts that only leave silence between them", () => {
    const joined = joinWordlessGaps([{ start: 9.56, end: 10.04 }, { start: 10.16, end: 16.9 }, { start: 17.02, end: 17.5 }, { start: 18.1, end: 18.3 }], COUNTDOWN);
    expect(joined).toEqual([{ start: 9.56, end: 17.5 }, { start: 18.1, end: 18.3 }]);
  });
});

describe("captions at a cut", () => {
  it("shows no caption for a word that was cut away", () => {
    const plan = { ...fallbackAutoEditPlan(COUNTDOWN, 21, template), cuts: [{ start: 0, end: 8.4 }, { start: 9.56, end: 10.04 }, { start: 10.1601, end: 16.9 }] };
    let n = 0;
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: 21, words: COUNTDOWN, plan, template, newId: () => `id${n++}` });
    const text = doc.tracks.caption.map((c) => c.text).join(" ");
    expect(text).toContain("altitude.");
    expect(text).toContain("It came in");
    expect(text).not.toMatch(/sixty/i);
  });
});

describe("export: each cut keeps its own length", () => {
  it("bounds every clip and overlay after the frame-rate step", () => {
    const base = { type: "video" as const, assetId: "a", volume: 1, muted: false };
    const doc: TimelineDoc = {
      ...structuredClone(DEFAULT_DOC),
      tracks: {
        ...structuredClone(DEFAULT_DOC.tracks),
        video: [{ ...base, id: "1", srcIn: 0.2, duration: 4.38, timelineStart: 0 }, { ...base, id: "2", srcIn: 5.04, duration: 2.94, timelineStart: 4.38, speed: 2 }],
        overlay: [{ id: "o", type: "overlay", assetId: "a", srcIn: 1, duration: 1.5, timelineStart: 2, volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane: 0 }],
      },
    };
    const { filterComplex } = buildFilterGraph({
      doc, assets: new Map([["a", { filePath: "/tmp/a.mp4", hasAudio: true, isImage: false }]]), textFiles: new Map(),
      captionTemplateTracks: [], watermark: false, outputPath: "/tmp/o.mp4",
    });
    expect(filterComplex).toContain("fps=30,trim=duration=4.38,");
    // A sped-up clip is held to its length on the timeline, not in the source.
    expect(filterComplex).toContain("setpts=PTS/2,fps=30,trim=duration=2.94,");
    expect(filterComplex).toContain("fps=30,trim=duration=1.5,");
  });
});

describe("colour correction limits", () => {
  // The test take: average exposure a little low, with a glowing sky and fireball.
  const take = { y: 97, spread: 104, sat: 12.7, u: 136, v: 122.6 };
  it("only nudges a take shot in decent light", () => {
    const fix = correctionAdjust(take)!;
    expect(fix.contrast).toBeLessThanOrEqual(1.12);
    expect(fix.brightness).toBeGreaterThan(0);
    expect(fix.brightness).toBeLessThanOrEqual(0.08);
  });
  it("allows more when the light was bad", () => {
    expect(correctionAdjust(take, 0.8)!.contrast).toBe(1.25);
  });
});

describe("numbers said in words", () => {
  it("reads them", () => {
    const read = (s: string) => readNumberWords(spokenTokens(s))?.value ?? null;
    expect(read("fifteen")).toBe(15);
    expect(read("Fifty-nine.")).toBe(59);
    expect(read("two hundred and fifty")).toBe(250);
    expect(read("ten thousand")).toBe(10_000);
    expect(read("three million two hundred thousand")).toBe(3_200_000);
    expect(read("five six")).toBeNull();
    expect(read("never")).toBeNull();
    expect(read("constructor")).toBeNull();
  });

  it("counts them on screen, with their unit", () => {
    expect(digitsForCounter("FIFTEEN KM/S")).toBe("15 KM/S");
    expect(digitsForCounter("fifteen kilometers a second")).toBe("15 KM/S");
    expect(digitsForCounter("ninety percent")).toBe("90%");
    expect(digitsForCounter("ten thousand")).toBe("10,000");
    for (const t of ["TEN TIPS", "ONE THING", "NEVER", "3X FASTER", "$10K"]) expect(digitsForCounter(t)).toBe(t);
    expect(parseCounterNumber("15 KM/S")).toMatchObject({ value: 15, suffix: " KM/S" });
    expect(parseCounterNumber("1,000 VIEWS")).toBeNull();
    expect(counterFrames("15 KM/S")!.at(-1)).toBe("15 KM/S");
    expect(graphicHtml({ kind: "counter", text: "15 KM/S", width: 800, height: 300, fontPx: 120, durationSec: 2.2, color: "#ffffff", accent: "#c6f432" }, { main: "AAAA" })).toContain("&nbsp;");
  });
});
