import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ row: null as string | null, cache: null as string | null }));
vi.mock("@/lib/prisma", () => ({
  prisma: { config: { findUnique: vi.fn(async () => (h.row === null ? null : { value: h.row })), upsert: vi.fn(async ({ update }: { update: { value: string } }) => void (h.row = update.value)) } },
}));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => h.cache), set: vi.fn(async (_k: string, v: string) => void (h.cache = v)), del: vi.fn(async () => void (h.cache = null)) } }));

const { bucketOf, getAssistantSwitches, isOpen, rolloutSchema, setAssistantSwitch } = await import("./switches");
const user = { userId: "u1", isAdmin: false };
const admin = { userId: "a1", isAdmin: true };

beforeEach(() => {
  h.row = null;
  h.cache = null;
});

describe("assistant switches", () => {
  it("start with the app's chat on and everything new closed to users", async () => {
    const s = await getAssistantSwitches();
    expect(isOpen(s.assistant, "assistant", user)).toBe(true);
    expect([isOpen(s.web, "web", user), isOpen(s.actions, "actions", user)]).toEqual([false, false]);
    expect(isOpen(s.web, "web", admin)).toBe(true);
  });

  it("save one without touching the others, and drop the cached copy", async () => {
    await getAssistantSwitches();
    await setAssistantSwitch("web", { mode: "percent", percent: 10 });
    expect(h.cache).toBeNull();
    await setAssistantSwitch("assistant", { mode: "off" });
    expect(await getAssistantSwitches()).toEqual({ assistant: { mode: "off" }, web: { mode: "percent", percent: 10 }, actions: { mode: "admins" } });
  });

  it("fall back to the initial setting when the saved one is unreadable", async () => {
    h.row = JSON.stringify({ web: { mode: "everyone!" }, actions: { mode: "off" } });
    expect(await getAssistantSwitches()).toMatchObject({ web: { mode: "admins" }, actions: { mode: "off" } });
  });

  it("off means off, admins included", () => expect(isOpen({ mode: "off" }, "web", admin)).toBe(false));

  it("a share of users is steady, about the right size, and only grows", () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `user-${i}`);
    const at = (percent: number) => ids.filter((userId) => isOpen({ mode: "percent", percent }, "web", { userId, isAdmin: false }));
    const ten = at(10);
    expect(ten.length).toBeGreaterThan(140);
    expect(ten.length).toBeLessThan(260);
    const thirty = new Set(at(30));
    expect(ten.every((id) => thirty.has(id))).toBe(true);
    expect(bucketOf("web", "u1")).toBe(bucketOf("web", "u1"));
    expect(isOpen({ mode: "percent", percent: 1 }, "web", admin)).toBe(true);
  });

  it("needs a whole percentage from 1 to 99", () => {
    for (const percent of [0, 100, 2.5]) expect(rolloutSchema.safeParse({ mode: "percent", percent }).success).toBe(false);
    expect(rolloutSchema.safeParse({ mode: "percent" }).success).toBe(false);
  });
});
