// @vitest-environment node
//
// Sending the model only the tools a request needs (PRD S8-6): every tool
// has a group, the words pick the likely ones, load_tools adds the rest on
// the next round, and the Android app still gets all of its few tools.
import { describe, expect, it, vi } from "vitest";
import type { FunctionCall, FunctionDeclaration } from "@google/generative-ai";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/auth", () => ({ getUserTier: vi.fn(async () => "pro") }));
vi.mock("@/lib/env", () => ({ env: { GEMINI_API_KEY: "k" } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => null) } }));
vi.mock("@/lib/feature-maintenance", () => ({ isFeatureUnderMaintenance: vi.fn(async () => false) }));

const { ALL_GROUPS, CORE, TOOL_GROUPS, groupsFor, inGroups, LOAD_TOOLS, loadToolsDeclaration } = await import("./tool-groups");
const { TOOLS } = await import("./tools");
const { runAssistant } = await import("./run");

const ctx = { userId: "u1", tz: "Asia/Kolkata", now: new Date("2026-12-18T06:00:00.000Z"), client: "web" as const, isAdmin: true, canAct: true };

/** A chat that records the tools it was told about each round, and answers from a script. */
function recording(turns: { calls?: FunctionCall[] }[]) {
  const told: string[][] = [];
  let i = 0;
  return {
    told,
    start: () => ({
      sendMessageStream: async (_req: unknown, o?: { tools?: FunctionDeclaration[] }) => {
        told.push((o?.tools ?? []).map((t) => t.name));
        const t = turns[i++] ?? {};
        return { stream: (async function* () {})(), response: Promise.resolve({ functionCalls: () => t.calls }) };
      },
    }),
  };
}

describe("tool groups", () => {
  it("cover every tool, and name only real ones", () => {
    const names = Object.keys(TOOLS);
    expect(names.filter((n) => !CORE.has(n) && !TOOL_GROUPS[n]?.length)).toEqual([]);
    expect(Object.keys(TOOL_GROUPS).filter((n) => !names.includes(n))).toEqual([]);
    expect([...CORE].filter((n) => !names.includes(n))).toEqual([]);
  });

  it("are picked from the words, in English, Hindi and Hinglish, and from the turns before", () => {
    const g = (text: string, recent: string[] = []) => [...groupsFor(text, recent)].sort();
    expect(g("what projects do I have?")).toEqual([]);
    expect(g("best hooks in my podcast")).toContain("clips");
    expect(g("schedule the first clip on youtube tomorrow")).toContain("posting");
    expect(g("how many views did I get last month")).toEqual(["analytics"]);
    expect(g("remove the background from my logo")).toEqual(expect.arrayContaining(["media"]));
    expect(g("dub this clip into Spanish")).toContain("languages");
    expect(g("change my brand colour to red")).toContain("brand");
    expect(g("turn off the newsletter emails")).toContain("settings");
    expect(g("पहली क्लिप यूट्यूब पर पोस्ट कर दो")).toEqual(expect.arrayContaining(["clips", "posting"]));
    expect(g("logo ka background hata do")).toContain("media");
    expect(g("make it cinematic and export in 4K")).toContain("editor");
    expect(g("isko editor me 9:16 kar do")).toContain("editor");
    // In the editor, the line saying so brings the editor's tools.
    expect(g('[They are in the video editor with this project open: "Trip", projectId p1.]\nadd a fade')).toContain("editor");
    // "yes" belongs to whatever the card before was about.
    expect(g("yes", ['Here\'s the card.\n[card: "Post 2 videos" ("Funding"): waiting for them to press the button; NOT done]'])).toContain("posting");
  });

  it("offer only the groups not loaded yet, and nothing once all are", () => {
    const menu = loadToolsDeclaration(new Set(["clips", "media"]));
    expect(menu!.name).toBe(LOAD_TOOLS);
    expect(menu!.description).not.toMatch(/^clips:|\nmedia:/m);
    expect(menu!.description).toMatch(/\nbrand: /);
    expect(loadToolsDeclaration(new Set(ALL_GROUPS))).toBeNull();
    expect(inGroups("get_help", new Set())).toBe(true);
    expect(inGroups("change_brand_kit", new Set(["clips"]))).toBe(false);
  });
});

describe("the loop with tool groups", () => {
  it("tells the model about the core, the likely groups and load_tools; a group it loads is there next round", async () => {
    const chat = recording([{ calls: [{ name: LOAD_TOOLS, args: { groups: ["brand"] } }] }, {}]);
    const usage = { model: "m", rounds: 0, tools: [] as string[], inputTokens: 0, outputTokens: 0, costUsd: 0 };
    await runAssistant({ ctx, history: [], text: "how many views did I get?", startChat: chat.start, usage }, () => {});
    const [first, second] = chat.told;
    expect(first).toEqual(expect.arrayContaining([...CORE, "get_stats", LOAD_TOOLS]));
    expect(first).not.toContain("change_brand_kit");
    expect(first).not.toContain("make_image");
    expect(second).toEqual(expect.arrayContaining(["get_stats", "get_brand_kit", "change_brand_kit"]));
    expect(usage.tools).toEqual(["load_tools(brand)"]);
    // Much less than every tool at once.
    const size = (names: string[]) => JSON.stringify(Object.values(TOOLS).filter((t) => names.includes(t.declaration.name)).map((t) => t.declaration)).length;
    expect(size(first!)).toBeLessThan(size(Object.keys(TOOLS)) / 2);
  });

  it("answers a group that doesn't exist with the list, and the Android app still gets all its tools", async () => {
    const chat = recording([{ calls: [{ name: LOAD_TOOLS, args: { groups: ["nope"] } }] }, {}]);
    await runAssistant({ ctx, history: [], text: "hi", startChat: chat.start }, () => {});
    expect(chat.told[1]).toEqual(chat.told[0]);
    const android = recording([{}]);
    await runAssistant({ ctx: { ...ctx, client: "android", canAct: false }, history: [], text: "hi", startChat: android.start }, () => {});
    expect(android.told[0]).not.toContain(LOAD_TOOLS);
    expect(android.told[0]).toEqual(expect.arrayContaining(["find_hooks", "show_caption"]));
  });

  it("can be switched off, for the evaluation's comparison", async () => {
    const chat = recording([{}]);
    await runAssistant({ ctx, history: [], text: "hi", startChat: chat.start, allTools: true }, () => {});
    expect(chat.told[0]).toEqual(expect.arrayContaining(["make_image", "change_brand_kit", "get_stats"]));
    expect(chat.told[0]).not.toContain(LOAD_TOOLS);
  });
});
