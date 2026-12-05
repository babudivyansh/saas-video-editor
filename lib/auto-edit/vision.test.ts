import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { buildVisionPrompt, mainFaceX, parseVision, shotAt, speakerCount, speakerTurns, visionSummary } from "./vision";
import type { WordTiming } from "@/utils/elevenlabs";

const w = (word: string, start: number, speaker?: string): WordTiming => ({ word, start, end: start + 400, ...(speaker ? { speaker } : {}) });

describe("speakers", () => {
  it("counts only speakers with a real share of the words", () => {
    const words = [...Array.from({ length: 20 }, (_, i) => w("a", i * 500, "speaker_0")), ...Array.from({ length: 10 }, (_, i) => w("b", 20_000 + i * 500, "speaker_1")), w("c", 40_000, "speaker_2")];
    expect(speakerCount(words)).toBe(2);
    expect(speakerCount([w("hi", 0)])).toBe(1);
  });

  it("turns group a speaker's run and skip short interjections", () => {
    const words = [...Array.from({ length: 6 }, (_, i) => w(`a${i}`, i * 500, "speaker_0")), w("yeah", 3000, "speaker_1"), ...Array.from({ length: 6 }, (_, i) => w(`b${i}`, 4000 + i * 500, "speaker_1"))];
    const turns = speakerTurns(words);
    expect(turns[0]).toMatch(/^speaker_0 0\.0-2\.9s: a0 a1/);
    expect(turns).toHaveLength(2);
  });

  it("the prompt asks for a speaker map only when several people talk", () => {
    const solo = Array.from({ length: 20 }, (_, i) => w("x", i * 500, "speaker_0"));
    expect(buildVisionPrompt(10, solo)).toContain(`"speaker_face": {}`);
    const duo = [...solo, ...Array.from({ length: 20 }, (_, i) => w("y", 12_000 + i * 500, "speaker_1"))];
    expect(buildVisionPrompt(30, duo)).toContain("diarized speaker turns");
  });
});

describe("parseVision", () => {
  const raw = {
    shots: [
      { start: 8, end: 40, type: "screen" as const, lighting: "ok" as const, faces: [], screen_box: [100, 0, 900, 1000] },
      { start: 0, end: 8.4, type: "two_people" as const, lighting: "dark" as const, faces: [[200, 600, 500, 800], [200, 100, 500, 300]] },
      { start: 30, end: 30.2, type: "other" as const, lighting: "ok" as const, faces: [] },
    ],
    speaker_face: { speaker_0: 1, speaker_9: 0 },
    pointers: [{ t: 12, box: [400, 400, 500, 600], label: " Save " }, { t: 99, box: [0, 0, 100, 100], label: "late" }],
  };
  const v = parseVision(raw, 30, ["speaker_0", "speaker_1"]);

  it("clamps, sorts and closes overlaps; drops slivers", () => {
    expect(v.shots.map((s) => [s.startSec, s.endSec, s.type])).toEqual([[0, 8.4, "two_people"], [8.4, 30, "screen"]]);
  });
  it("orders faces left to right and converts boxes", () => {
    expect(v.shots[0].faces[0].x).toBe(0.1);
    expect(v.shots[1].screen).toEqual({ x: 0, y: 0.1, w: 1, h: 0.8 });
  });
  it("keeps only real speakers and on-time pointers", () => {
    expect(v.speakerFace).toEqual({ speaker_0: 1 });
    expect(v.pointers).toEqual([{ t: 12, box: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, label: "Save" }]);
  });
  it("helpers read it", () => {
    expect(shotAt(v, 9)?.type).toBe("screen");
    expect(visionSummary(v)).toBe("0.0-8.4s two people (dark); 8.4-30.0s screen");
    expect(mainFaceX(v)).toBeUndefined();
    expect(mainFaceX({ shots: [{ startSec: 0, endSec: 10, type: "talking_head", lighting: "ok", faces: [{ x: 0.6, y: 0.2, w: 0.2, h: 0.3 }] }], speakerFace: {}, pointers: [] })).toBe(0.7);
  });
});
