import { describe, expect, it } from "vitest";
import { counterFrames, formatCounterNumber, parseCounterNumber } from "./counter";

describe("number counters", () => {
  it("parses prefixes, suffixes, decimals and grouping", () => {
    expect(parseCounterNumber("$10K")).toEqual({ prefix: "$", value: 10, suffix: "K", decimals: 0, grouping: "none" });
    expect(parseCounterNumber("3.5X")).toMatchObject({ value: 3.5, suffix: "X", decimals: 1 });
    expect(parseCounterNumber("90%")).toMatchObject({ value: 90, suffix: "%" });
    expect(parseCounterNumber("₹2,50,000")).toMatchObject({ prefix: "₹", value: 250000, grouping: "indian" });
    expect(parseCounterNumber("1,000,000 views")).toBeNull();
    expect(parseCounterNumber("1,000,000")).toMatchObject({ value: 1_000_000, grouping: "intl" });
  });

  it("leaves words, ranges and tiny numbers alone", () => {
    for (const t of ["NEVER", "3X FASTER", "1", "24/7", "2-3", "v2"]) expect(parseCounterNumber(t)).toBeNull();
  });

  it("formats in the original grouping", () => {
    const n = parseCounterNumber("₹2,50,000")!;
    expect(formatCounterNumber(n, 125000)).toBe("₹1,25,000");
  });

  it("climbs from 0 with an ease-out and ends on the exact original text", () => {
    const f = counterFrames("$10K")!;
    expect(f[0]).toBe("$0K");
    expect(f[f.length - 1]).toBe("$10K");
    expect(new Set(f).size).toBe(f.length);
    const vals = f.map((s) => Number(s.replace(/[^\d.]/g, "")));
    expect(vals).toEqual([...vals].sort((a, b) => a - b));
    expect(counterFrames("3.5X")!.at(-2)).toMatch(/^3\.\dX$/);
    expect(counterFrames("NEVER")).toBeNull();
  });
});
