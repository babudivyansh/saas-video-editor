import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { send, env } = vi.hoisted(() => ({ send: vi.fn(), env: { AUTOPILOT_GRAPHICS_FUNCTION: "fn" as string | undefined, AWS_REGION: "ap-south-1" } }));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@aws-sdk/client-lambda", () => ({
  LambdaClient: class { send = send; },
  InvokeCommand: class { constructor(public input: { FunctionName: string; Payload: Buffer }) {} },
}));

import { DEFAULT_DOC, validateDoc, type OverlayClip, type TextClip, type TimelineDoc } from "@/lib/editor/types";
import { graphicHtml, inkOn, type Graphic } from "./page";
import { animatedGraphicsConfigured, animateGraphics, graphicPage } from "./render";
import { graphicJobs, keyWord, MAX_GRAPHICS } from "./swap";

const fonts = { main: "AAAA" };
const base = { width: 1080, height: 400, durationSec: 2.5, fontPx: 120, color: "#ffffff", accent: "#20d68a" };
const title = (over: Partial<Extract<Graphic, { kind: "title" }>> = {}): Graphic => ({ ...base, kind: "title", lines: ["One trick"], highlight: null, pill: null, ...over });
const counter = (text: string): Graphic => ({ ...base, kind: "counter", text });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "graphics-test-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
const newId = () => `n${++n}`;
const text = (over: Partial<TextClip>): TextClip => ({
  type: "text", id: newId(), timelineStart: 0, duration: 2.5, text: "One trick", fontFamily: "Anton", fontSizePct: 0.06,
  color: "#ffffff", bold: true, align: "center", x: 0.5, y: 0.2, bgColor: null, ...over,
});
/** A count-up as the assembler writes it: 9 quick values, then the real one. */
const countUp = (at: number, final = "90%", groupId = newId()): TextClip[] => [
  ...Array.from({ length: 8 }, (_, i) => text({ groupId, name: "Counter", text: `${i}%`, timelineStart: at + i * 0.07, duration: 0.07, y: 0.33 })),
  text({ groupId, name: "Counter", text: final, timelineStart: at + 0.56, duration: 0.64, y: 0.33 }),
];
function edit(texts: TextClip[], over: Partial<TimelineDoc> = {}): TimelineDoc {
  const d = structuredClone(DEFAULT_DOC);
  d.tracks.video = [{ type: "video", id: "v", assetId: "take", srcIn: 0, timelineStart: 0, duration: 20, volume: 1, muted: false }];
  d.tracks.text = texts;
  return { ...d, aspect: "9:16", ...over };
}
const opts = { hookStyle: "plain" as const, accent: "#20d68a", totalSec: 20 };
const overlay = (lane: number, at = 0, duration = 5): OverlayClip => ({ type: "overlay", id: newId(), assetId: "b", srcIn: 0, timelineStart: at, duration, volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane });

describe("graphicHtml", () => {
  it("escapes the transcript's words: the page runs in a browser", () => {
    const html = graphicHtml(title({ lines: ["<img/src=x/onerror=alert(1)>", "\"hi\" & </script>"] }), fonts);
    expect(html).not.toContain("<img");
    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });

  it("drops a bad colour and refuses a bad font", () => {
    const html = graphicHtml(title({ accent: "red;}</style>", color: "url(x)", pill: "javascript:" }), fonts);
    expect(html).not.toMatch(/javascript:|url\(x\)|red;/);
    expect(() => graphicHtml(title(), { main: "x);}</style>" })).toThrow("base64");
  });

  it("stops each digit on the real number and keeps its symbols and commas", () => {
    const html = graphicHtml(counter("₹2,50,000"), fonts);
    expect([...html.matchAll(/data-stop="(\d+)"/g)].map((m) => Number(m[1]) % 10).join("")).toBe("250000");
    expect(html).toContain('<span class="s">₹</span>');
    expect(() => graphicHtml(counter("hello"), fonts)).toThrow("countable");
  });

  it("highlights the key word once, and never on a pill", () => {
    const g = { lines: ["more and more"], highlight: "more" };
    expect(graphicHtml(title(g), fonts).match(/class="w on"/g)).toHaveLength(1);
    expect(graphicHtml(title({ ...g, pill: "#c6f432" }), fonts)).not.toContain('class="w on"');
  });

  it("has every word on screen well before a long title leaves", () => {
    const html = graphicHtml(title({ lines: ["a b c d e f g h i j k l m n"], durationSec: 1.5 }), fonts);
    expect(0.12 + 13 * Number(html.match(/STEP = ([\d.]+)/)![1]) + 0.4).toBeLessThan(1.5 * 0.6);
  });

  it("writes readable ink on light and dark accents", () => {
    expect(inkOn("#FFD400")).toBe("#0B0F0D");
    expect(inkOn("#1E2A5A")).toBe("#FFFFFF");
  });
});

describe("keyWord", () => {
  it("prefers a number, then the longest word", () => {
    expect(keyWord("I grew 3x in 30 days")).toBe("3x");
    expect(keyWord("Nobody tells you this about growth")).toBe("growth");
    expect(keyWord("Stop")).toBeNull();
    expect(keyWord("do it now")).toBeNull();
  });
});

describe("graphicJobs", () => {
  it("takes the title as the assembler wrapped it, and swaps it without losing the text", () => {
    const g = newId();
    const doc = edit([text({ groupId: g, text: "One trick", y: 0.18 }), text({ groupId: g, text: "that works", y: 0.22 })]);
    const [job] = graphicJobs(doc, opts);
    expect(job!.graphic).toMatchObject({ kind: "title", lines: ["One trick", "that works"], width: 1080, durationSec: 2.5 });
    expect(job!.graphic.height % 2).toBe(0);
    expect(job!.place("clip", newId)).toBe(true);
    expect(doc.tracks.overlay[0]).toMatchObject({ assetId: "clip", y: 0.2, scalePct: 1, lane: 0, duration: 2.5 });
    expect(doc.tracks.text.every((c) => c.hidden)).toBe(true);
    expect(validateDoc(doc)).toBeNull();
  });

  it("leaves a style's own title move alone", () => {
    for (const hookStyle of ["behindHead", "textZoom", "toggle", "glitchTitle", "letterboxTitle"] as const)
      expect(graphicJobs(edit([text({})]), { ...opts, hookStyle })).toHaveLength(0);
  });

  it("keeps the text for scripts and emoji our fonts can't draw", () => {
    for (const t of ["这个技巧", "هذه الخدعة", "big win 🎉", "இந்த தவறு"]) expect(graphicJobs(edit([text({ text: t })]), opts), t).toHaveLength(0);
    expect(graphicJobs(edit([text({ text: "ये गलती मत करना।" })]), opts)).toHaveLength(1);
  });

  it("turns a count-up into one clip, a little longer when nothing follows", () => {
    const doc = edit(countUp(5));
    const [job] = graphicJobs(doc, opts);
    expect(job!.graphic).toMatchObject({ kind: "counter", text: "90%", durationSec: 2.2 });
    job!.place("clip", newId);
    expect(doc.tracks.text).toHaveLength(1);
    expect(doc.tracks.text[0]).toMatchObject({ text: "90%", hidden: true, timelineStart: 5, duration: 2.2 });
    expect(validateDoc(doc)).toBeNull();
  });

  it("doesn't run a counter into the next graphic or past the end", () => {
    const [crowded] = graphicJobs(edit([...countUp(5), text({ name: "Keyword", timelineStart: 6.6, duration: 1 })]), opts);
    expect(crowded!.graphic.durationSec).toBeCloseTo(1.5);
    const [late] = graphicJobs(edit(countUp(18.5)), opts);
    expect(late!.graphic.durationSec).toBeCloseTo(1.5);
  });

  it("sits above B-roll, and gives up rather than overlap when the lanes are full", () => {
    const doc = edit([text({})]);
    doc.tracks.overlay = [overlay(0), overlay(3, 10)];
    expect(graphicJobs(doc, opts)[0]!.place("clip", newId)).toBe(true);
    expect(doc.tracks.overlay.at(-1)!.lane).toBe(1);
    const full = edit([text({})]);
    full.tracks.overlay = [overlay(3)];
    expect(graphicJobs(full, opts)[0]!.place("clip", newId)).toBe(false);
    expect(full.tracks.text[0]!.hidden).toBeUndefined();
  });

  it("stops at the limit", () => {
    expect(graphicJobs(edit([text({}), ...[3, 6, 9, 12, 15].flatMap((t) => countUp(t))]), opts)).toHaveLength(MAX_GRAPHICS);
  });
});

describe("animateGraphics", () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)]);
  const reply = (body: unknown, FunctionError?: string) => ({ Payload: Buffer.from(JSON.stringify(body)), FunctionError });
  const save = vi.fn(async () => "asset-1");
  const run = (doc: TimelineDoc, made: Record<string, string> = {}) => animateGraphics({ doc, ...opts, newId, tmp, made, save });
  beforeEach(() => { send.mockReset(); save.mockClear(); env.AUTOPILOT_GRAPHICS_FUNCTION = "fn"; });

  it("sends the page with its font, saves the clip and swaps it in", async () => {
    send.mockResolvedValue(reply({ webm: webm.toString("base64") }));
    const doc = edit([text({})]);
    const used = await run(doc);
    expect(Object.values(used)).toEqual(["asset-1"]);
    const sent = JSON.parse(send.mock.calls[0]![0].input.Payload.toString());
    expect(sent).toMatchObject({ width: 1080, durationSec: 2.5 });
    expect(sent.html.length).toBeGreaterThan(100_000);
    expect(doc.tracks.overlay).toHaveLength(1);
  });

  it("keeps the text, untouched, on every kind of failure", async () => {
    const fail = [
      () => send.mockRejectedValue(new Error("TooManyRequestsException")),
      () => send.mockResolvedValue(reply({ errorMessage: "boom" }, "Unhandled")),
      () => send.mockResolvedValue(reply({ webm: Buffer.from("<html>not a clip</html>").toString("base64") })),
      () => send.mockResolvedValue({}),
    ];
    for (const set of fail) {
      set();
      const doc = edit([text({}), ...countUp(5)]);
      const before = structuredClone(doc);
      expect(await run(doc)).toEqual({});
      expect(doc).toEqual(before);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it("one failed graphic doesn't cost the others", async () => {
    send.mockRejectedValueOnce(new Error("x")).mockResolvedValue(reply({ webm: webm.toString("base64") }));
    const doc = edit([text({}), ...countUp(5)]);
    expect(Object.keys(await run(doc))).toHaveLength(1);
    expect(doc.tracks.overlay.map((o) => o.name)).toEqual(["Animated counter"]);
    expect(doc.tracks.text[0]!.hidden).toBeUndefined();
  });

  it("a tweak reuses the clip when nothing about it changed", async () => {
    send.mockResolvedValue(reply({ webm: webm.toString("base64") }));
    const made = await run(edit([text({})]));
    send.mockClear();
    expect(await run(edit([text({})]), made)).toEqual(made);
    expect(send).not.toHaveBeenCalled();
    await run(edit([text({ text: "Another title" })]), made);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is off without the worker, and skips a font we don't hold", () => {
    expect(animatedGraphicsConfigured()).toBe(true);
    env.AUTOPILOT_GRAPHICS_FUNCTION = undefined;
    expect(animatedGraphicsConfigured()).toBe(false);
    expect(graphicPage(title(), "Georgia")).toBeNull();
    // ₹ and Hindi bring the second font.
    expect(graphicPage(counter("₹500"), "Anton")).toContain('"Fallback"');
    expect(graphicPage(counter("$500"), "Anton")).not.toContain('"Fallback"');
  });
});
