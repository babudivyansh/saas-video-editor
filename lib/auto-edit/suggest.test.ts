import { afterEach, describe, expect, it, vi } from "vitest";

// The transcript/suggestion cache is an optimisation: a Redis that never
// answers must not freeze a paid edit (seen locally on 2026-12-04), and an
// unreachable cap counter must not open the door to unbounded STT spend.

const r = vi.hoisted(() => ({ stall: false, store: new Map<string, string>(), count: 0 }));
const never = () => new Promise<never>(() => {});
vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (k: string) => (r.stall ? never() : r.store.get(k) ?? null)),
    set: vi.fn(async (k: string, v: string) => { if (r.stall) return never(); r.store.set(k, v); }),
    incrWithExpire: vi.fn(async () => (r.stall ? never() : ++r.count)),
  },
}));

const { getCachedTake, setCachedTake, getCachedSuggestion, setCachedSuggestion, takeSuggestionSlot, SUGGEST_DAILY_CAP } = await import("./suggest");

afterEach(() => {
  vi.useRealTimers();
  r.stall = false;
  r.store.clear();
  r.count = 0;
});

describe("auto-edit suggestion cache", () => {
  it("round-trips a take and a suggestion", async () => {
    await setCachedTake("a1", { words: [{ word: "hi", start: 0, end: 200 }], durationSec: 3 });
    expect((await getCachedTake("a1"))?.words).toHaveLength(1);
    await setCachedSuggestion("a1", { templateId: "listicle", reason: "A numbered list." });
    expect(await getCachedSuggestion("a1")).toEqual({ templateId: "listicle", reason: "A numbered list." });
    expect(await getCachedTake("nope")).toBeNull();
  });

  it("ignores junk in the cache", async () => {
    r.store.set("auto-edit:words:a1", "{not json");
    r.store.set("auto-edit:suggest:a1", JSON.stringify({ nope: 1 }));
    expect(await getCachedTake("a1")).toBeNull();
    expect(await getCachedSuggestion("a1")).toBeNull();
  });

  it("a stalled Redis gives up after 2 s instead of hanging the edit", async () => {
    vi.useFakeTimers();
    r.stall = true;
    const read = getCachedTake("a1");
    const write = setCachedTake("a1", { words: [], durationSec: 1 });
    await vi.advanceTimersByTimeAsync(2100);
    await expect(read).resolves.toBeNull();
    await expect(write).resolves.toBeUndefined();
  });

  it("caps fresh suggestions per day, and a stalled counter counts as over the cap", async () => {
    for (let i = 0; i < SUGGEST_DAILY_CAP; i++) expect(await takeSuggestionSlot("u1")).toBe(true);
    expect(await takeSuggestionSlot("u1")).toBe(false);
    vi.useFakeTimers();
    r.stall = true;
    const slot = takeSuggestionSlot("u2");
    await vi.advanceTimersByTimeAsync(2100);
    await expect(slot).resolves.toBe(false);
  });
});
