import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { buildScorePrompt, keptIndexes, BROLL_MIN_SCORE } from "./broll-score";
import { arrowSvg, ringSvg, lowerBarSvg } from "./shapes";

describe("B-roll scoring", () => {
  it("drops inserts below the threshold and keeps unscored ones", () => {
    expect(keptIndexes(4, [{ index: 0, score: 90 }, { index: 1, score: BROLL_MIN_SCORE - 1 }, { index: 3, score: BROLL_MIN_SCORE }])).toEqual([0, 2, 3]);
  });
  it("a failed scoring call keeps everything", () => {
    expect(keptIndexes(3, null)).toEqual([0, 1, 2]);
  });
  it("lists every line in order", () => {
    const p = buildScorePrompt([{ sentence: "we doubled sales" }, { sentence: "then the server died" }]);
    expect(p).toContain(`0: "we doubled sales"`);
    expect(p).toContain(`1: "then the server died"`);
  });
});

describe("shapes", () => {
  it("only take a #rrggbb colour (anything else falls back to yellow)", () => {
    expect(ringSvg("#20D68A")).toContain(`stroke="#20D68A"`);
    expect(arrowSvg("red\" onload=\"x")).toContain(`#FFD400`);
    expect(lowerBarSvg("#abcdef")).toContain(`fill="#abcdef"`);
  });
});
