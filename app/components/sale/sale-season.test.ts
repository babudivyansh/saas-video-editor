import { describe, expect, it } from "vitest";
import { getSaleSeason } from "./sale-season";

const at = (ist: string) => getSaleSeason(Date.parse(`${ist}+05:30`));

describe("getSaleSeason (IST)", () => {
  it.each([
    ["2026-12-24T12:00:00", "christmas"],
    ["2026-12-26T23:59:59", "christmas"],
    ["2026-12-26T23:59:59.999", "christmas"],
    ["2026-12-27T00:00:00", "newyear"],
    ["2027-01-05T23:59:59", "newyear"],
    ["2027-01-05T23:59:59.999", "newyear"],
    ["2027-01-06T00:00:00", null],
  ])("%s is %s", (time, season) => {
    expect(at(time)).toBe(season);
  });
});
