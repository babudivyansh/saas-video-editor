import { describe, expect, it } from "vitest";
import { prefersMarkdown } from "./accept";

describe("prefersMarkdown", () => {
  it.each(["text/markdown", "text/markdown, text/plain;q=0.5", "text/markdown, text/html;q=0.9, */*;q=0.1", "TEXT/MARKDOWN; q=0.8"])("yes: %s", (a) => {
    expect(prefersMarkdown(a)).toBe(true);
  });
  it.each([null, "", "*/*", "text/html,application/xhtml+xml,*/*;q=0.8", "text/html, text/markdown;q=0.5", "text/markdown;q=0", "text/markdown;q=x"])("no: %s", (a) => {
    expect(prefersMarkdown(a)).toBe(false);
  });
});
