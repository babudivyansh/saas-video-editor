import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auto-edit/montage charges Minutes (for the output) + MONTAGE_CREDITS
// under one refId per project and gives both back on every failure after the charge.

const state = vi.hoisted(() => ({
  auth: { userId: "u1" } as { userId: string } | null,
  tier: "pro" as string,
  assets: [] as { id: string; kind: string; duration: number | null }[],
  minutesOk: true,
  creditsOk: true,
  enqueueFails: false,
  monthProjects: [] as { subtitlesStyle: unknown }[],
  live: true,
}));

const spendMinutes = vi.fn(async (_p: { amount: number; refId?: string }) => ({ ok: state.minutesOk, balances: { total: 0 } }));
const restoreMinutes = vi.fn(async (_p: unknown) => 0);
const spendCredits = vi.fn(async (_p: { amount: number; refId?: string }) => ({ ok: state.creditsOk, balances: { total: 0 } }));
const restoreSpend = vi.fn(async (_p: unknown) => 0);
const enqueue = vi.fn(async (_id: string, _payload: unknown, _opts?: unknown) => {
  if (state.enqueueFails) throw new Error("redis down");
});
const projectCreate = vi.fn(async (_a: { data: Record<string, unknown> }) => ({ id: "p1" }));
const projectDelete = vi.fn(async (_a: unknown) => ({}));

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => state.auth), getUserTier: vi.fn(async () => state.tier), requireAdmin: vi.fn(async () => null) }));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return state.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "Autopilot is coming soon.",
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/minutes", () => ({ spendMinutes: (p: never) => spendMinutes(p), restoreMinutes: (p: never) => restoreMinutes(p) }));
vi.mock("@/lib/credits", () => ({ spendCredits: (p: never) => spendCredits(p), restoreSpend: (p: never) => restoreSpend(p) }));
vi.mock("@/lib/tool-config", () => ({ getToolConfig: vi.fn(async () => ({ enabled: true, creditCost: 0 })) }));
vi.mock("@/lib/request-client", () => ({ currentClient: () => "web" }));
vi.mock("@/lib/auto-edit/queue", () => ({ getAutoEditQueue: () => ({ enqueue }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: { findMany: vi.fn(async () => state.assets) },
    project: {
      create: (a: never) => projectCreate(a),
      delete: (a: never) => projectDelete(a),
      findMany: vi.fn(async () => state.monthProjects),
    },
  },
}));

const { POST } = await import("./route");

const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/auto-edit/montage", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

const ids = ["clip-01", "clip-02", "photo-03", "clip-04"];

beforeEach(() => {
  Object.assign(state, {
    auth: { userId: "u1" }, tier: "pro", minutesOk: true, creditsOk: true, enqueueFails: false, monthProjects: [], live: true,
    assets: [
      { id: "clip-01", kind: "video", duration: 5 },
      { id: "clip-02", kind: "video", duration: 4 },
      { id: "photo-03", kind: "image", duration: null },
      { id: "clip-04", kind: "video", duration: 8 },
    ],
  });
  for (const f of [spendMinutes, restoreMinutes, spendCredits, restoreSpend, enqueue, projectCreate, projectDelete]) f.mockClear();
});

describe("POST /api/auto-edit/montage", () => {
  it("charges minutes for the output + 2 credits under one refId and queues the montage in order", async () => {
    const res = await post({ format: "year-recap", assetIds: ids, labels: [null, "Summer", null, null], title: "My 2026" });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ projectId: "p1", minutesCharged: 1, creditsCharged: 2 });
    expect(spendMinutes.mock.calls[0]![0]).toMatchObject({ amount: 1, refId: "auto-edit:p1" });
    expect(spendCredits.mock.calls[0]![0]).toMatchObject({ amount: 2, refId: "auto-edit:p1" });
    expect(projectCreate.mock.calls[0]![0].data).toMatchObject({ productType: "editor", subtitlesStyle: { autoEdit: { templateId: "montage:year-recap" } } });
    expect(enqueue.mock.calls[0]![1]).toMatchObject({
      projectId: "p1", templateId: "montage:year-recap",
      montage: { format: "year-recap", assetIds: ids, labels: [null, "Summer", null, null], title: "My 2026" },
    });
  });

  it("refuses an unknown format, too few clips, or clips that aren't in the library, before charging", async () => {
    expect((await post({ format: "nope", assetIds: ids })).status).toBe(400);
    expect((await post({ format: "year-recap", assetIds: ids.slice(0, 2) })).status).toBe(400);
    state.assets = state.assets.slice(0, 2);
    expect((await post({ format: "year-recap", assetIds: ids })).status).toBe(400);
    expect(spendMinutes).not.toHaveBeenCalled();
    expect(projectCreate).not.toHaveBeenCalled();
  });

  it("refunds everything and removes the project when it can't be queued, or credits run out", async () => {
    state.enqueueFails = true;
    expect((await post({ format: "then-now", assetIds: ids })).status).toBe(503);
    expect(restoreMinutes).toHaveBeenCalledWith(expect.objectContaining({ refId: "auto-edit:p1" }));
    expect(restoreSpend).toHaveBeenCalledWith(expect.objectContaining({ refId: "auto-edit:p1" }));
    expect(projectDelete).toHaveBeenCalled();
    state.enqueueFails = false;
    state.creditsOk = false;
    expect((await post({ format: "then-now", assetIds: ids })).status).toBe(402);
  });

  it("counts against the Free plan's monthly edits, and is closed while Autopilot is coming soon", async () => {
    state.tier = "free";
    state.monthProjects = [1, 2, 3].map(() => ({ subtitlesStyle: { autoEdit: { templateId: "velocity" } } }));
    expect((await post({ format: "then-now", assetIds: ids })).status).toBe(403);
    state.live = false;
    state.tier = "pro";
    expect((await post({ format: "then-now", assetIds: ids })).status).toBe(403);
    state.auth = null;
    expect((await post({ format: "then-now", assetIds: ids })).status).toBe(401);
  });
});
