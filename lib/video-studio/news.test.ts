import { beforeEach, describe, expect, it, vi } from "vitest";

const gemini = vi.fn();
vi.mock("@/lib/autoclip-ai/gemini", () => ({ geminiJson: (o: { label: string }) => gemini(o) }));
const { checkNewsText, countWords, illustrationPrompt, newsVoiceCredits, soundsSensitive, strayNumbers } = await import("./news");
const { checkNewsTopic, writeNews } = await import("./news-writer");
const { newsAss, wrap } = await import("./news-graphics");
const { checkScenes, isAiScene, priceScene } = await import("./project");
const { joinArgs } = await import("./join-graph");

const full = { language: "en", facts: "A bridge opened in Pune. It cost 42 crore.", source: "City note", headline: "Bridge opens", script: "A bridge opened in Pune.", voice: "asha" };
beforeEach(() => gemini.mockReset());

describe("news text", () => {
  it("needs facts and a source to start, and everything to be made", () => {
    expect(checkNewsText({ ...full, source: "" }, 30, "start")).toMatchObject({ ok: false });
    expect(checkNewsText({ facts: "x", source: "y" }, 30, "start")).toMatchObject({ ok: true });
    expect(checkNewsText({ ...full, voice: "" }, 30, "make")).toMatchObject({ ok: false });
    expect(checkNewsText({ ...full, script: "word ".repeat(86) }, 30, "make")).toMatchObject({ ok: false });
    expect(checkNewsText({ ...full, script: "word ".repeat(86) }, 45, "make")).toMatchObject({ ok: true });
  });
  it("finds numbers the facts don't have, in either script", () => {
    expect(strayNumbers("It cost 42 crore and 7 people came", full.facts)).toEqual(["7"]);
    expect(strayNumbers("लागत ४२ करोड़", full.facts)).toEqual([]);
    expect(strayNumbers("1,200 homes", "1200 homes")).toEqual([]);
  });
  it("treats elections, disasters, deaths and crime as sensitive in English and Hindi", () => {
    for (const s of ["Two people died", "Election results are out", "बाढ़ से नुकसान", "चुनाव की तारीख"]) expect(soundsSensitive(s), s).toBe(true);
    expect(soundsSensitive("A new library opened in Warsaw")).toBe(false);
  });
  it("asks for a drawing, never footage", () => expect(illustrationPrompt("A bridge")).toMatch(/not photographic.*A bridge.*no recognisable real person/is));
  it("prices the voice like AI Voiceover", () => expect(newsVoiceCredits("x".repeat(450))).toBeGreaterThan(0));
});

describe("writing the script", () => {
  const draft = { headline: "Bridge opens", script: "A bridge opened in Pune.", shots: Array(6).fill("A bridge over water") };
  it("returns a script that kept to the facts", async () => {
    gemini.mockResolvedValueOnce(draft).mockResolvedValueOnce({ added: [] });
    expect(await writeNews(full.facts, "en", 30)).toMatchObject({ headline: "Bridge opens", shots: { length: 6 } });
  });
  it("rewrites once when something was added, then gives up", async () => {
    gemini.mockResolvedValueOnce(draft).mockResolvedValueOnce({ added: ["the mayor"] }).mockResolvedValueOnce({ ...draft, script: "99 people came." });
    expect(await writeNews(full.facts, "en", 30)).toBeNull();
    expect(gemini).toHaveBeenCalledTimes(3);
  });
  it("writes nothing when the fact check can't run", async () => {
    gemini.mockResolvedValueOnce(draft).mockResolvedValueOnce(null);
    expect(await writeNews(full.facts, "en", 30)).toBeNull();
  });
  it("refuses when the topic check can't run, and backs its answer with the word list", async () => {
    gemini.mockResolvedValueOnce(null);
    expect(await checkNewsTopic("A bridge opened")).toEqual({ ok: false, unavailable: true });
    gemini.mockResolvedValueOnce({ problem: "none", sensitive: false });
    expect(await checkNewsTopic("Two people died in a flood")).toEqual({ ok: true, sensitive: true });
  });
});

describe("plain cards", () => {
  const settings = { idea: "x", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: false, chain: false } as const;
  const scenes = Array.from({ length: 6 }, (_, i) => ({ id: `scene-${i}`, seconds: 5, prompt: "", assetId: null, plain: true as const }));
  it("are free, may be empty, and aren't AI", () => {
    const r = checkScenes(scenes, settings, 30, true);
    expect(r.ok).toBe(true);
    expect(isAiScene(scenes[0])).toBe(false);
    expect(priceScene(settings, scenes, 0, undefined).credits).toBe(0);
  });
});

describe("drawing and joining", () => {
  const g = { W: 720, H: 1280, seconds: 30, language: "hi" as const, headline: "पुणे में नया पुल खुला", source: "City {note}", brandName: null, accent: "#c8102e", onAccent: "#ffffff", shots: [{ kind: "ai" as const, text: "" }, { kind: "own" as const, text: "" }, { kind: "plain" as const, text: "42 crore" }] };
  it("marks each AI shot, names the source throughout, and can't be broken by what people type", () => {
    const ass = newsAss(g);
    expect(ass.match(/AI illustration/g)).toHaveLength(1);
    expect(ass).toContain("स्रोत: City note");
    expect(ass).toMatch(/Dialogue: 1,0:00:10\.00,0:00:15\.00.*42 crore/);
  });
  it("wraps a long headline inside the picture", () => {
    const { lines } = wrap("word ".repeat(14), 54, 600, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(countWords(lines.join(" "))).toBe(14);
  });
  it("leaves no lone word on the last line", () => {
    expect(wrap("पुल की लंबाई 1.2 किलोमीटर है", 61, 634, 5).lines.at(-1)!.split(" ").length).toBeGreaterThan(1);
  });
  it("plays only the voice, cut to the length", () => {
    const args = joinArgs([{ file: "a.mp4", kind: "video", seconds: 5, hasAudio: true }, { file: "0x0f172a", kind: "plain", seconds: 5, hasAudio: false }], { w: 720, h: 1280 }, "out.mp4", [], { extraInputs: ["voice.mp3"], tempo: 1.1, seconds: 10, overlay: () => (from, to) => `[${from}]null[${to}]` }).join(" ");
    expect(args).toContain("[2:a]atempo=1.1000");
    expect(args).toContain("atrim=duration=10");
    expect(args).not.toContain("[0:a]");
  });
});
