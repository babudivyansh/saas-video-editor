import { describe, expect, it } from "vitest";
import { graphicHtml } from "./graphics";

const style = { accent: "#20D68A", fontFile: "Anton-400.ttf" };

describe("graphicHtml", () => {
  it("escapes transcript text: it runs in a browser", () => {
    const html = graphicHtml({ kind: "title", text: `<img/src=x/onerror=alert(1)> "hi"`, durationSec: 2, style });
    expect(html).not.toContain("<img");
    expect(html).toContain("&#60;img");
    expect(graphicHtml({ kind: "counter", text: "90%", label: "</div><script>x</script>", durationSec: 2, style })).not.toContain("<script>x");
  });

  it("refuses a bad colour or font path", () => {
    expect(graphicHtml({ kind: "title", text: "a", durationSec: 2, style: { ...style, accent: "red;}</style>" } })).toContain("#FFD400");
    expect(() => graphicHtml({ kind: "title", text: "a", durationSec: 2, style: { ...style, fontFile: "../../.env" } })).toThrow("Bad font file");
  });

  it("stops every counter digit on the real number, and highlights a Hindi word", () => {
    const html = graphicHtml({ kind: "counter", text: "₹2,50,000", durationSec: 2, style });
    const stops = [...html.matchAll(/data-stop="(\d+)"/g)].map((m) => Number(m[1]) % 10);
    expect(stops.join("")).toBe("250000");
    expect(graphicHtml({ kind: "title", text: "ये गलती, मत करना", highlight: "गलती", durationSec: 2, style })).toContain('class="w on"');
    expect(() => graphicHtml({ kind: "counter", text: "hello", durationSec: 2, style })).toThrow("countable");
  });
});
