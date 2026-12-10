import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const s = vi.hoisted(() => ({
  admin: false,
  live: true,
  tier: "studio",
  starts: [] as Record<string, unknown>[],
  // assetId → the response startAutoEdit gives
  answers: {} as Record<string, { status: number; body: Record<string, unknown> }>,
  rows: [] as unknown[],
}));

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => ({ userId: "u1" })),
  getUserTier: vi.fn(async () => s.tier),
  requireAdmin: vi.fn(async () => (s.admin ? { userId: "u1" } : null)),
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findMany: vi.fn(async () => s.rows) } } }));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return s.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "soon",
}));
vi.mock("@/lib/auto-edit/start-edit", () => ({
  startAutoEdit: vi.fn(async (a: { assetId: string }) => {
    s.starts.push(a);
    const ans = s.answers[a.assetId] ?? { status: 202, body: { projectId: `p-${a.assetId}` } };
    return NextResponse.json(ans.body, { status: ans.status });
  }),
}));

const { POST, GET } = await import("./route");
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/auto-edit/bulk", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  s.admin = false;
  s.live = true;
  s.tier = "studio";
  s.starts = [];
  s.answers = {};
  s.rows = [];
});

describe("POST /api/auto-edit/bulk", () => {
  it("starts one edit per video, all in one batch, queued behind single edits", async () => {
    const res = await post({ assetIds: ["a", "b", "b", "c"], templateId: "whip-reset", options: { pace: "fast" } });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.started).toBe(3);
    expect(new Set(s.starts.map((x) => x.batchId)).size).toBe(1);
    expect(s.starts.every((x) => x.priorityOffset === 1 && x.templateId === "whip-reset")).toBe(true);
    expect((s.starts[0]!.options as { pace: string }).pace).toBe("fast");
  });

  it("stops at the first video the balance can't cover and reports the rest as not started", async () => {
    s.answers.b = { status: 402, body: { error: "Not enough Clip Minutes" } };
    const body = await (await post({ assetIds: ["a", "b", "c"] })).json();
    expect(body.results).toEqual([
      { assetId: "a", projectId: "p-a" },
      { assetId: "b", error: "Not enough Clip Minutes" },
      { assetId: "c", error: "Not started" },
    ]);
    expect(s.starts).toHaveLength(2);
    expect(body.stopped).toBe("Not enough Clip Minutes");
  });

  it("is the Agency plan's (admins can test it before launch)", async () => {
    s.tier = "pro";
    expect((await post({ assetIds: ["a", "b"] })).status).toBe(403);
    s.admin = true;
    expect((await post({ assetIds: ["a", "b"] })).status).toBe(202);
  });

  it("Coming soon for non-admins until launch", async () => {
    s.live = false;
    expect((await post({ assetIds: ["a", "b"] })).status).toBe(403);
  });

  it("needs 2 to 10 videos and a known style", async () => {
    expect((await post({ assetIds: ["a"] })).status).toBe(400);
    expect((await post({ assetIds: Array.from({ length: 11 }, (_, i) => `v${i}`) })).status).toBe(400);
    expect((await post({ assetIds: ["a", "b"], templateId: "nope" })).status).toBe(400);
  });
});

describe("GET /api/auto-edit/bulk?batch=", () => {
  const get = (q: string) => GET(new NextRequest(`http://localhost/api/auto-edit/bulk${q}`));
  it("lists the batch's edits with their status", async () => {
    s.rows = [{ id: "p1", title: "Take 1", status: "processing", progress: 40, failureReason: null, subtitlesStyle: { autoEdit: { templateId: "whip-reset" } } }];
    const body = await (await get("?batch=0b9c0d56-1c4b-4c2e-9c55-2a0f0f0f0f0f")).json();
    expect(body.items).toEqual([{ projectId: "p1", title: "Take 1", status: "processing", progress: 40, failureReason: null, templateId: "whip-reset" }]);
  });
  it("404 for a batch that isn't yours, 400 for a bad id", async () => {
    expect((await get("?batch=0b9c0d56-1c4b-4c2e-9c55-2a0f0f0f0f0f")).status).toBe(404);
    expect((await get("?batch=x")).status).toBe(400);
  });
});
