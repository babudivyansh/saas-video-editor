import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Clipiro AI's routes: the reply streams as newline-delimited events, the
// question and reply are saved, the daily allowance holds, and a reply that
// fails before writing anything doesn't count.

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), requireSubscriber: vi.fn(), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const h = vi.hoisted(() => ({
  env: { GEMINI_API_KEY: "k" as string | undefined },
  take: vi.fn(async () => "ok"),
  claim: vi.fn(async () => true),
  release: vi.fn(async () => {}),
  record: vi.fn(async () => {}),
  history: vi.fn(),
  about: vi.fn(async (): Promise<string | null> => null),
  role: "USER",
  switches: { assistant: { mode: "on" }, web: { mode: "admins" }, actions: { mode: "admins" } } as Record<string, { mode: string }>,
  giveBack: vi.fn(async () => {}),
  saved: [] as { role: string; text: string; cards: unknown[] }[],
  run: vi.fn(),
}));
vi.mock("@/lib/env", () => ({ env: h.env }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/assistant/store", () => ({
  history: h.history,
  remaining: vi.fn(async () => ({ remaining: 19, limit: 20 })),
  allowanceOf: vi.fn(async () => ({ day: 20, month: null })),
  claimReply: h.claim,
  releaseReply: h.release,
  recordReply: h.record,
  takeMessage: h.take,
  giveBack: h.giveBack,
  prune: vi.fn(async () => {}),
  clear: vi.fn(async () => {}),
  save: vi.fn(async (_u: string, role: string, text: string, cards: unknown[] = []) => {
    h.saved.push({ role, text, cards });
    return { id: `m${h.saved.length}`, role, text, createdAt: "2026-10-12T00:00:00.000Z", ...(cards.length ? { cards } : {}) };
  }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: vi.fn(async () => ({ role: h.role })) } } }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (fn: unknown) => fn }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => JSON.stringify(h.switches)) } }));
vi.mock("@/lib/admin/staff-alerts", () => ({ noteAssistantSpend: vi.fn(async () => {}) }));
vi.mock("@/lib/assistant/about", () => ({ describeAbout: h.about }));
vi.mock("@/lib/assistant/run", () => ({ noUsage: () => ({ rounds: 0 }), chatOverride: () => undefined, toHistory: (m: unknown[]) => m, cardsNow: () => null, runAssistant: h.run }));

const { GET, POST, DELETE } = await import("./messages/route");
const web = await import("@/app/api/assistant/messages/route");
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/assistant/messages?tz=Asia/Kolkata", { method, headers: { authorization: "Bearer a" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const events = async (res: Response) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

beforeEach(() => {
  vi.clearAllMocks();
  h.saved.length = 0;
  h.env.GEMINI_API_KEY = "k";
  h.take.mockResolvedValue("ok");
  h.claim.mockResolvedValue(true);
  h.about.mockResolvedValue(null);
  h.role = "USER";
  h.switches.assistant = { mode: "on" };
  h.switches.web = { mode: "admins" };
  h.history.mockResolvedValue([{ id: "m0", role: "user", text: "earlier", createdAt: "2026-10-11T00:00:00.000Z" }]);
});

describe("POST /assistant/messages", () => {
  it("streams the saved question, the reply as it's written, a card, then the saved reply", async () => {
    const card = { type: "caption", clipId: null, caption: "Hi", hashtags: [] };
    h.run.mockImplementation(async (_o: unknown, emit: (e: unknown) => void) => {
      emit({ type: "text", delta: "Here " });
      emit({ type: "card", card });
      emit({ type: "text", delta: "you go." });
      return { text: "Here you go.", cards: [card] };
    });
    const res = await POST(req("POST", { text: "write a caption" }));
    expect(res.headers.get("content-type")).toMatch(/ndjson/);
    const ev = await events(res);
    expect(ev.map((e) => e.type)).toEqual(["user", "text", "card", "text", "done"]);
    expect(ev[0].message).toMatchObject({ role: "user", text: "write a caption" });
    expect(ev.at(-1)).toMatchObject({ message: { role: "assistant", text: "Here you go.", cards: [card] }, remaining: 19 });
    expect(h.saved.map((s) => s.role)).toEqual(["user", "assistant"]);
    expect((h.run.mock.calls[0]![0] as { ctx: { tz: string } }).ctx.tz).toBe("Asia/Kolkata");
  });

  it("refuses past the day's allowance before saving or calling the model", async () => {
    h.take.mockResolvedValue("day");
    const res = await POST(req("POST", { text: "hi" }));
    expect([res.status, (await res.json()).code]).toEqual([429, "assistant_limit"]);
    expect(h.saved).toEqual([]);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.release).toHaveBeenCalledTimes(1);
  });

  it("tells the model what's open, but saves only what the person wrote", async () => {
    h.about.mockResolvedValue("[They have this clip open.]");
    h.run.mockResolvedValue({ text: "Done", cards: [] });
    await events(await POST(req("POST", { text: "caption this", about: { kind: "clip", id: "c1" } })));
    expect(h.about).toHaveBeenCalledWith("u1", { kind: "clip", id: "c1" });
    expect((h.run.mock.calls[0]![0] as { text: string }).text).toBe("[They have this clip open.]\ncaption this");
    expect(h.saved[0]!.text).toBe("caption this");
    expect((await POST(req("POST", { text: "x", about: { kind: "user", id: "u2" } }))).status).toBe(400);
  });

  it("answers one message at a time", async () => {
    h.claim.mockResolvedValue(false);
    const res = await POST(req("POST", { text: "hi" }));
    expect([res.status, (await res.json()).code]).toEqual([409, "assistant_busy"]);
    expect(h.take).not.toHaveBeenCalled();
    expect(h.release).not.toHaveBeenCalled(); // not ours to release
  });

  it("keeps what was written when the person leaves, and still records the cost", async () => {
    h.run.mockImplementation(async (o: { signal: AbortSignal }, emit: (e: unknown) => void) => {
      emit({ type: "text", delta: "Half" });
      await new Promise<void>((done) => o.signal.addEventListener("abort", () => done()));
      return { text: "Half", cards: [], stopped: true };
    });
    const res = await POST(req("POST", { text: "hi" }));
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    await vi.waitFor(() => expect(h.record).toHaveBeenCalled());
    expect(h.record).toHaveBeenCalledWith("u1", "android", "stopped", expect.anything());
    expect(h.saved).toEqual([{ role: "user", text: "hi", cards: [] }, { role: "assistant", text: "Half", cards: [] }]);
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.giveBack).not.toHaveBeenCalled();
  });

  it("gives the message back when the reply fails before writing anything", async () => {
    h.run.mockRejectedValue(new Error("model down"));
    const ev = await events(await POST(req("POST", { text: "hi" })));
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "assistant_failed" });
    expect(h.giveBack).toHaveBeenCalledWith("u1");
    expect(h.record).toHaveBeenCalledWith("u1", "android", "failed", expect.anything());
    expect(h.release).toHaveBeenCalledTimes(1);
  });

  it("says it's unavailable without a model key", async () => {
    h.env.GEMINI_API_KEY = undefined;
    const res = await POST(req("POST", { text: "hi" }));
    expect([res.status, (await res.json()).code]).toEqual([503, "assistant_unavailable"]);
  });
});

describe("GET /assistant/messages", () => {
  it("returns the conversation and today's allowance", async () => {
    expect(await (await GET(req("GET"))).json()).toEqual({ messages: [expect.objectContaining({ id: "m0" })], remaining: 19, limit: 20 });
  });
});

describe("cards the app doesn't know", () => {
  const known = { type: "caption", clipId: null, caption: "Hi", hashtags: [] };
  const future = { type: "approval", actionId: "a1" };
  const reply = { id: "m1", role: "assistant", text: "Here", createdAt: "2026-12-14T00:00:00.000Z", cards: [future, known] };

  it("never reach it, from history or a reply (its schema would reject the whole answer)", async () => {
    const { assistantHistoryResponse, assistantStreamEvent } = await import("@clipiro/shared");
    h.history.mockResolvedValue([reply, { ...reply, id: "m2", cards: [future] }]);
    const body = await (await GET(req("GET"))).json();
    expect(body.messages.map((m: { cards?: unknown }) => m.cards)).toEqual([[known], undefined]);
    expect(assistantHistoryResponse.safeParse(body).success).toBe(true);

    h.run.mockImplementation(async (_o: unknown, emit: (e: unknown) => void) => {
      emit({ type: "card", card: future });
      emit({ type: "card", card: known });
      return { text: "Here", cards: [future, known] };
    });
    const ev = await events(await POST(req("POST", { text: "x" })));
    expect(ev.filter((e) => e.type === "card").map((e) => e.card)).toEqual([known]);
    expect(ev.every((e) => assistantStreamEvent.safeParse(e).success)).toBe(true);
    // Saved whole, for the web.
    expect(h.saved[1]!.cards).toEqual([future, known]);
  });

  it("reach an app that says it can show them, and the web", async () => {
    h.history.mockResolvedValue([reply]);
    const asking = req("GET");
    asking.headers.set("x-assistant-cards", "caption, approval");
    expect((await (await GET(asking)).json()).messages[0].cards).toEqual([future, known]);
    h.role = "ADMIN";
    expect((await (await web.GET(req("GET"))).json()).messages[0].cards).toEqual([future, known]);
  });
});

describe("the switches", () => {
  it("keep the web chat to admins until it's released, and leave the app alone", async () => {
    expect((await web.GET(req("GET"))).status).toBe(503);
    expect((await web.POST(req("POST", { text: "hi" }))).status).toBe(503);
    expect(h.take).not.toHaveBeenCalled();
    expect((await GET(req("GET"))).status).toBe(200);
    h.role = "ADMIN";
    h.run.mockResolvedValue({ text: "Hello", cards: [] });
    expect((await events(await web.POST(req("POST", { text: "hi" })))).at(-1).type).toBe("done");
    expect(h.run.mock.calls[0]![0]).toMatchObject({ ctx: { client: "web", isAdmin: true, canAct: true, userId: "u1" } });
  });

  it("keep actions to the web, and to whoever they're open to", async () => {
    h.run.mockResolvedValue({ text: "Hello", cards: [] });
    const canAct = async (post: typeof POST) => {
      await events(await post(req("POST", { text: "hi" })));
      return (h.run.mock.calls.at(-1)![0] as { ctx: { canAct: boolean } }).ctx.canAct;
    };
    h.switches.web = { mode: "on" };
    expect(await canAct(web.POST)).toBe(false);
    h.role = "ADMIN";
    expect(await canAct(web.POST)).toBe(true);
    expect(await canAct(POST)).toBe(false);
  });

  it("turn the app's chat off too, but not clearing it", async () => {
    h.switches.assistant = { mode: "off" };
    expect([(await GET(req("GET"))).status, (await POST(req("POST", { text: "hi" }))).status]).toEqual([503, 503]);
    expect((await DELETE(req("DELETE"))).status).toBe(200);
  });
});
