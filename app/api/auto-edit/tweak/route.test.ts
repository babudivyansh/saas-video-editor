import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auto-edit/tweak: 2 credits under its own refId, only on a finished
// edit with a cached transcript, refunded and released if the queue is down.

const s = vi.hoisted(() => ({
  project: null as Record<string, unknown> | null,
  claimCount: 1,
  creditsOk: true,
  enqueueFails: false,
}));
const spendCredits = vi.fn(async (_p: { amount: number; refId: string }) => ({ ok: s.creditsOk, balances: { total: 1 } }));
const refundAutoEdit = vi.fn(async (..._a: unknown[]) => {});
const enqueue = vi.fn(async (_id: string, _p: unknown, _o?: unknown) => { if (s.enqueueFails) throw new Error("down"); });
const patchAutoEditMeta = vi.fn(async (..._a: unknown[]) => {});
const projectUpdate = vi.fn(async (_a: { data: Record<string, unknown> }) => ({}));

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1" })), getUserTier: vi.fn(async () => "pro"), requireAdmin: vi.fn(async () => (launch.admin ? { userId: "u1" } : null)) }));
const launch = vi.hoisted(() => ({ live: true, admin: false }));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return launch.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "Autopilot is coming soon.",
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/credits", () => ({ spendCredits: (p: never) => spendCredits(p) }));
vi.mock("@/lib/auto-edit/queue", () => ({ getAutoEditQueue: () => ({ enqueue }) }));
vi.mock("@/lib/auto-edit/billing", () => ({
  AUTO_EDIT_MAX_TWEAKS: 10,
  AUTO_EDIT_TWEAK_CREDITS: 2,
  autoEditTweakRefId: (id: string, n: number) => `auto-edit:${id}:tweak-${n}`,
  refundAutoEdit: (...a: unknown[]) => refundAutoEdit(...a),
}));
vi.mock("@/lib/auto-edit/meta", async () => {
  const real = await vi.importActual<typeof import("@/lib/auto-edit/meta")>("@/lib/auto-edit/meta");
  return { ...real, patchAutoEditMeta: (...a: unknown[]) => patchAutoEditMeta(...a) };
});
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: {
      findFirst: vi.fn(async () => s.project),
      updateMany: vi.fn(async () => ({ count: s.claimCount })),
      update: (a: never) => projectUpdate(a),
    },
  },
}));

const { POST } = await import("./route");
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/auto-edit/tweak", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

const finished = (extra: Record<string, unknown> = {}) => ({
  status: "completed",
  sourceAssetId: "a1",
  instructions: null,
  subtitlesStyle: { autoEdit: { templateId: "bold-talker", options: { pace: "balanced" }, run: { words: [{ word: "hi", start: 0, end: 300 }], durationSec: 10, broll: [] }, tweaks: 0, ...extra } },
});

beforeEach(() => {
  launch.live = true;
  launch.admin = false;
  Object.assign(s, { project: finished(), claimCount: 1, creditsOk: true, enqueueFails: false });
  for (const f of [spendCredits, refundAutoEdit, enqueue, patchAutoEditMeta, projectUpdate]) f.mockClear();
});

describe("POST /api/auto-edit/tweak", () => {
  it("charges 2 credits under the tweak's own refId and queues a re-run with the new options", async () => {
    const res = await post({ projectId: "p1", tweak: "calmer" });
    expect(res.status).toBe(202);
    expect(spendCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 2, refId: "auto-edit:p1:tweak-1" }));
    const payload = enqueue.mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toMatchObject({ templateId: "bold-talker", refId: "auto-edit:p1:tweak-1", tweak: { n: 1, newBroll: false } });
    expect((payload.options as { pace: string }).pace).toBe("calm");
  });

  it("'Try another style' switches the template", async () => {
    await post({ projectId: "p1", tweak: "style", templateId: "cinematic-story" });
    expect(enqueue.mock.calls[0]![1]).toMatchObject({ templateId: "cinematic-story" });
  });

  it("refuses unfinished edits, edits without a cached run, unknown tweaks and the 11th tweak — without charging", async () => {
    s.project = { ...finished(), status: "processing" };
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(409);
    s.project = finished({ run: undefined });
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(409);
    s.project = finished();
    expect((await post({ projectId: "p1", tweak: "explode" })).status).toBe(400);
    s.project = finished({ tweaks: 10 });
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(409);
    expect(spendCredits).not.toHaveBeenCalled();
  });

  it("a double click loses the claim and is not charged", async () => {
    s.claimCount = 0;
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(409);
    expect(spendCredits).not.toHaveBeenCalled();
  });

  it("not enough credits: 402 and the edit is released", async () => {
    s.creditsOk = false;
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(402);
    expect(projectUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "completed", progress: 100 } }));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queue down: refunds the tweak and releases the edit", async () => {
    s.enqueueFails = true;
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(503);
    expect(refundAutoEdit).toHaveBeenCalledWith("u1", "auto-edit:p1:tweak-1", "tweak-enqueue-failed");
    expect(projectUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "completed", progress: 100 } }));
  });

  it("404s for a plain editor project", async () => {
    s.project = { status: "completed", sourceAssetId: "a1", subtitlesStyle: {} };
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).toBe(404);
  });
});

describe("Coming soon (launch switch off)", () => {
  it("refuses everyone but admins with 403 coming_soon, before charging anything", async () => {
    launch.live = false;
    const res = await post({ projectId: "p1", tweak: "calmer" });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("coming_soon");
    expect(spendCredits).not.toHaveBeenCalled();
    launch.admin = true;
    expect((await post({ projectId: "p1", tweak: "calmer" })).status).not.toBe(403);
  });
});
