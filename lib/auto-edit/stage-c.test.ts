import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
import type { WordTiming } from "@/utils/elevenlabs";
import { validateDoc } from "@/lib/editor/types";
import { resolveAutoEditTemplate, applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS } from "./templates";
import { buildAutoEditPrompt, resolveAutoEditPlan } from "./plan";
import { assembleAutoEditDoc, counterScale, mapBoxToFrame, mostlyScreen } from "./assemble";

function speech(text: string, t0 = 0.5, dur = 0.3, gap = 0.1): WordTiming[] {
  let t = t0;
  return text.split(" ").map((word) => {
    const w = { word, start: Math.round(t * 1000), end: Math.round((t + dur) * 1000) };
    t += dur + gap;
    return w;
  });
}
let n = 0;
const newId = () => `c-${++n}`;
const words = speech("hi I'm Priya and I run a bakery in Pune we grew from ten to 500 orders a week according to Zomato data it costs just 999 rupees so click this button right here to order and follow for more tips every week");
const dur = words[words.length - 1]!.end / 1000 + 1;
const at = (w: string) => words.findIndex((x) => x.word === w);

describe("planner: lower third, emoji, sources, price", () => {
  it("asks for them only where the style uses them", () => {
    const news = buildAutoEditPrompt({ words, durationSec: dur, template: resolveAutoEditTemplate("news-explainer") });
    expect(news).toContain(`"type":"source"`);
    expect(news).toContain(`"type":"name"`);
    expect(news).not.toContain(`"type":"emoji"`);
    const meme = buildAutoEditPrompt({ words, durationSec: dur, template: resolveAutoEditTemplate("meme-edit") });
    expect(meme).toContain(`"type":"emoji"`);
    expect(meme).not.toContain(`"type":"price"`);
  });

  it("resolves them, dropping unknown emoji, early ones and invented extras", () => {
    const t = resolveAutoEditTemplate("product-showcase");
    const plan = resolveAutoEditPlan([
      { type: "name", word: at("Priya"), name: "Priya", role: "Bakery owner" },
      { type: "price", text: "₹999" },
      { type: "emoji", word: at("500"), emoji: "🔥" },
    ], words, dur, t);
    expect(plan.graphics.name).toMatchObject({ name: "Priya", role: "Bakery owner" });
    expect(plan.graphics.price).toBe("₹999");
    expect(plan.graphics.emoji).toBeUndefined();
    const meme = resolveAutoEditTemplate("meme-edit");
    const m = resolveAutoEditPlan([
      { type: "emoji", word: at("500"), emoji: "🔥" },
      { type: "emoji", word: at("week"), emoji: "🦄" },
      { type: "emoji", word: 1, emoji: "😱" },
    ], words, dur, meme);
    expect(m.graphics.emoji?.map((e) => e.emoji)).toEqual(["🔥"]);
    const news = resolveAutoEditPlan([{ type: "source", word: at("Zomato"), text: "Source: Zomato" }], words, dur, resolveAutoEditTemplate("news-explainer"));
    expect(news.graphics.sources?.[0]?.text).toBe("Source: Zomato");
  });

  it("the graphics layer switched off removes them", () => {
    const off = applyAutoEditOptions(resolveAutoEditTemplate("tutorial"), { ...DEFAULT_AUTO_EDIT_OPTIONS, layers: { ...DEFAULT_AUTO_EDIT_OPTIONS.layers, graphics: false } });
    expect([off.graphics.lowerThird, off.graphics.callouts, off.graphics.emojiPerMinute]).toEqual([false, false, 0]);
  });
});

describe("assembler extras", () => {
  it("a number keyword counts up, ending on the exact figure", () => {
    const t = resolveAutoEditTemplate("bold-talker");
    const plan = resolveAutoEditPlan([{ type: "keyword", word: at("500"), text: "500" }], words, dur, t);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId });
    const counter = doc.tracks.text.filter((c) => c.name === "Counter");
    expect(counter.length).toBeGreaterThan(4);
    expect(counter[0]!.text).toBe("0");
    expect(counter[counter.length - 1]!.text).toBe("500");
    expect(new Set(counter.map((c) => c.groupId)).size).toBe(1);
    expect(validateDoc(doc)).toBeNull();
    expect(counterScale(0)).toBe(0.6);
    expect(counterScale(0.5)).toBe(1);
  });

  it("places the lower third, emoji and price card", () => {
    const t = resolveAutoEditTemplate("product-showcase");
    const plan = resolveAutoEditPlan([
      { type: "name", word: at("Priya"), name: "Priya", role: "Bakery owner" },
      { type: "price", text: "₹999" },
      { type: "cta", text: "Order now" },
    ], words, dur, t);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, shapeAssets: { lowerBar: "bar" } });
    expect(doc.tracks.image.find((i) => i.name === "Lower third")?.assetId).toBe("bar");
    expect(doc.tracks.text.filter((c) => c.name === "Lower third").map((c) => c.text)).toEqual(["Priya", "Bakery owner"]);
    expect(doc.tracks.text.find((c) => c.name === "Price")?.text).toBe("₹999");
    expect(validateDoc(doc)).toBeNull();

    const meme = resolveAutoEditTemplate("meme-edit");
    const mp = resolveAutoEditPlan([{ type: "emoji", word: at("500"), emoji: "🔥" }], words, dur, meme);
    const md = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan: mp, template: meme, newId, emojiAssets: { "🔥": "fire" } }).doc;
    expect(md.tracks.image.find((i) => i.name === "Emoji")?.assetId).toBe("fire");
    expect(validateDoc(md)).toBeNull();
  });

  it("circles what the speaker points at, mapped into the cropped frame", () => {
    const t = resolveAutoEditTemplate("tutorial");
    const plan = resolveAutoEditPlan([], words, dur, t);
    const pointerAt = words[at("button")]!.start / 1000;
    const vision = { shots: [{ startSec: 0, endSec: dur, type: "talking_head" as const, lighting: "ok" as const, faces: [] }], speakerFace: {}, pointers: [{ t: pointerAt, box: { x: 0.45, y: 0.6, w: 0.1, h: 0.05 }, label: "Order" }] };
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, sourceAspect: 16 / 9, analysis: { vision }, shapeAssets: { ring: "ring", arrow: "arrow" } });
    const ring = doc.tracks.image.find((i) => i.assetId === "ring");
    expect(ring).toBeDefined();
    expect(ring!.x).toBeCloseTo(0.5, 1);
    expect(doc.tracks.image.some((i) => i.assetId === "arrow")).toBe(true);
    expect(validateDoc(doc)).toBeNull();
  });

  it("maps boxes for fill and fit framing", () => {
    // 16:9 into 9:16, centred crop: the middle third of the width is visible.
    expect(mapBoxToFrame({ x: 0.45, y: 0.4, w: 0.1, h: 0.2 }, 16 / 9, 9 / 16, "fill")).toEqual({ cx: 0.5, cy: 0.5, w: 0.316 });
    expect(mapBoxToFrame({ x: 0.05, y: 0.4, w: 0.1, h: 0.2 }, 16 / 9, 9 / 16, "fill")).toBeNull();
    // Fitted: the picture is a band across the middle.
    expect(mapBoxToFrame({ x: 0.45, y: 0.4, w: 0.1, h: 0.2 }, 16 / 9, 9 / 16, "fit")!.cy).toBeCloseTo(0.5, 2);
  });

  it("fits a take that is mostly a screen recording", () => {
    const t = resolveAutoEditTemplate("tutorial");
    const plan = resolveAutoEditPlan([], words, dur, t);
    const vision = { shots: [{ startSec: 0, endSec: dur, type: "screen" as const, lighting: "ok" as const, faces: [] }], speakerFace: {}, pointers: [] };
    expect(mostlyScreen(vision)).toBe(true);
    const { doc } = assembleAutoEditDoc({ assetId: "a", sourceDurationSec: dur, words, plan, template: t, newId, analysis: { vision } });
    expect(doc.tracks.video.every((c) => c.fit === "fit")).toBe(true);
  });
});
