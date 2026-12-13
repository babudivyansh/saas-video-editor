import { isSmallChange } from "../list";

const ids = (s: string) => s.split("");

describe("when a list's cards slide to new places (MOTION-006)", () => {
  it.each([
    ["one deleted", "abcdef", "abdef", true],
    ["a copy put in front", "abcdef", "xabcdef", true],
    ["several deleted", "abcdef", "acdf", true],
    ["the next page added to the end", "abcdef", "abcdefghijkl", false],
    ["another sort", "abcdef", "fedcba", false],
    ["another filter", "abcdef", "xyz", false],
    ["most of it gone", "abcdef", "ab", false],
    ["first load", "", "abc", false],
    ["nothing left", "a", "", false],
    ["no change", "abc", "abc", false],
  ])("%s", (_name, before, after, expected) => {
    expect(isSmallChange(ids(before), ids(after))).toBe(expected);
  });
});
