import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// /auto-edit (TOOL-T4) wraps the web's Auto Edit route. Tested: the launch
// flag the app reads, the options hand-off, refusals, and the replay guard.

const webGet = vi.fn();
const webPost = vi.fn();
vi.mock("@/app/api/auto-edit/route", () => ({ GET: webGet, POST: webPost }));
let admin = false;
vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })),
  requireAdmin: vi.fn(async () => (admin ? { userId: "u1" } : null)),
  convertToMobileSession: vi.fn(),
  verifyToken: vi.fn(),
}));
vi.mock("@/lib/auto-edit/launch", () => ({ AUTO_EDIT_LIVE: false }));
const store = new Map<string, string>();
vi.mock("@/lib/redis", () => ({
  redis: {
    setNx: vi.fn(async (k: string, v: string) => (store.has(k) ? false : (store.set(k, v), true))),
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
    del: vi.fn(async (k: string) => void store.delete(k)),
  },
}));

const { GET, POST } = await import("./route");
const { GET: STATUS } = await import("./[projectId]/route");
const req = (method: string, body?: unknown, path = "/auto-edit") =>
  new NextRequest(`http://localhost/api/mobile/v1${path}`, { method, headers: { authorization: "Bearer acc", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const json = (b: unknown, status = 200) => NextResponse.json(b, { status });
const start = { assetId: "a1", templateId: "bold-talker", pace: "fast", format: "short", layers: { music: false }, instructions: "Keep it punchy" };

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  admin = false;
  webGet.mockResolvedValue(json({ templates: [{ id: "bold-talker", label: "Bold Talker", description: "Fast cuts" }], defaultTemplateId: "bold-talker", credits: 5, maxSec: 180, freeMaxSec: 60, reach: {} }));
  webPost.mockResolvedValue(json({ projectId: "p9", status: "processing", minutesCharged: 2, creditsCharged: 5 }, 202));
});

describe("GET /auto-edit", () => {
  it("says it's coming soon until launch, except for admins", async () => {
    expect(await (await GET(req("GET"))).json()).toMatchObject({ live: false, credits: 5, maxSec: 180, freeMaxSec: 60, templates: [{ id: "bold-talker" }] });
    admin = true;
    expect((await (await GET(req("GET"))).json()).live).toBe(true);
  });
});

describe("POST /auto-edit", () => {
  it("starts an edit with the app's options", async () => {
    const res = await POST(req("POST", start));
    expect([res.status, await res.json()]).toEqual([202, { projectId: "p9" }]);
    expect(await (webPost.mock.calls[0]![0] as NextRequest).json()).toEqual({
      assetId: "a1", templateId: "bold-talker", instructions: "Keep it punchy", options: { pace: "fast", format: "short", layers: { music: false } },
    });
  });

  it("answers a replayed key with the first edit instead of charging again", async () => {
    await POST(req("POST", { ...start, idempotencyKey: "m-ae-00001" }));
    const again = await POST(req("POST", { ...start, idempotencyKey: "m-ae-00001" }));
    expect([again.status, await again.json()]).toEqual([202, { projectId: "p9" }]);
    expect(webPost).toHaveBeenCalledOnce();
  });

  it("passes refusals on, and frees the key so the person can try again", async () => {
    webPost.mockResolvedValueOnce(json({ error: "Auto Edit is coming soon. We'll let you know when it's ready.", code: "coming_soon" }, 403));
    expect(await (await POST(req("POST", { ...start, idempotencyKey: "m-ae-00002" }))).json()).toMatchObject({ code: "coming_soon" });
    expect(store.size).toBe(0);
    webPost.mockResolvedValueOnce(json({ error: "Not enough Clip Minutes — this edit needs 3 and you have 1.", code: "insufficient_minutes", required: 3, balance: 1 }, 402));
    expect(await (await POST(req("POST", start))).json()).toEqual({ error: "Not enough Clip Minutes — this edit needs 3 and you have 1.", code: "insufficient_minutes", required: 3, balance: 1 });
  });
});

describe("GET /auto-edit/:projectId", () => {
  it("reads the edit's status through the web (owner-scoped there)", async () => {
    webGet.mockResolvedValueOnce(json({ projectId: "p9", title: "Take 1", status: "processing", progress: 42.4, stage: "rendering", failureReason: null, videoUrl: null, draftUrl: "https://s3/draft.mp4?sig", meta: {}, editMap: null }));
    const res = await STATUS(req("GET", undefined, "/auto-edit/p9"), { params: Promise.resolve({ projectId: "p9" }) });
    expect(await res.json()).toEqual({ projectId: "p9", title: "Take 1", status: "processing", progress: 42, stage: "rendering", failureReason: null, videoUrl: null, draftUrl: "https://s3/draft.mp4?sig" });
    expect((webGet.mock.calls[0]![0] as NextRequest).nextUrl.searchParams.get("projectId")).toBe("p9");
  });
});
