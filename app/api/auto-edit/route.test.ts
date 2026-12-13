import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auto-edit charges Minutes + credits under one refId per project
// and must give both back on every failure after the charge.

const state = vi.hoisted(() => ({
  auth: { userId: "u1" } as { userId: string } | null,
  tier: "pro" as string,
  asset: { id: "a1", name: "take.mp4", kind: "video", duration: 75, url: "https://b.s3.amazonaws.com/uploads/u1/take.mp4" } as Record<string, unknown> | null,
  minutesOk: true,
  creditsOk: true,
  enqueueFails: false,
  toolEnabled: true,
  runtimeOk: true,
  monthProjects: [] as { subtitlesStyle: unknown }[],
  statusProject: null as Record<string, unknown> | null,
}));

const spendMinutes = vi.fn(async (_p: { amount: number; refId?: string }) => ({ ok: state.minutesOk, balances: { total: 3 } }));
const restoreMinutes = vi.fn(async (_p: unknown) => 0);
const spendCredits = vi.fn(async (_p: { amount: number; refId?: string }) => ({ ok: state.creditsOk, balances: { total: 2 } }));
const restoreSpend = vi.fn(async (_p: unknown) => 0);
const enqueue = vi.fn(async (_id: string, _payload: unknown, _opts?: unknown) => {
  if (state.enqueueFails) throw new Error("redis down");
});
const projectCreate = vi.fn(async (_a: { data: Record<string, unknown> }) => ({ id: "p1" }));
const projectUpdate = vi.fn(async (_a: { data: Record<string, unknown> }) => ({}));
const patchAutoEditMeta = vi.fn(async (..._a: unknown[]) => {});
const projectDelete = vi.fn(async (_a: unknown) => ({}));

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => state.auth), getUserTier: vi.fn(async () => state.tier), requireAdmin: vi.fn(async () => (launch.admin ? state.auth : null)) }));
const launch = vi.hoisted(() => ({ live: true, admin: false }));
vi.mock("@/lib/auto-edit/graphics/render", () => ({ animatedGraphicsConfigured: () => true }));
vi.mock("@/lib/auto-edit/ranking", () => ({
  getTemplateReach: vi.fn(async () => [{ templateId: "listicle", posts: 6, medianViews: 900 }]),
  topTemplates: vi.fn(() => ["listicle"]),
}));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return launch.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "Autopilot is coming soon.",
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/minutes", () => ({ spendMinutes: (p: never) => spendMinutes(p), restoreMinutes: (p: never) => restoreMinutes(p) }));
vi.mock("@/lib/credits", () => ({ spendCredits: (p: never) => spendCredits(p), restoreSpend: (p: never) => restoreSpend(p) }));
vi.mock("@/lib/tool-config", () => ({ getToolConfig: vi.fn(async () => ({ enabled: state.toolEnabled, creditCost: 0 })) }));
vi.mock("@/lib/transcription-runtime", () => ({
  getTranscriptionRuntimeHealth: () => ({ ok: state.runtimeOk }),
  TRANSCRIPTION_UNAVAILABLE_MESSAGE: "Transcription is unavailable.",
}));
vi.mock("@/utils/s3-upload", () => ({ getAssetReadUrl: vi.fn(async (key: string) => `https://signed/${key}`) }));
vi.mock("@/lib/auto-edit/queue", () => ({ getAutoEditQueue: () => ({ enqueue }) }));
vi.mock("@/lib/auto-edit/run", () => ({ progressStage: (p: number) => (p >= 60 ? "rendering" : "planning") }));
vi.mock("@/lib/auto-edit/meta", async () => {
  const real = await vi.importActual<typeof import("@/lib/auto-edit/meta")>("@/lib/auto-edit/meta");
  return { ...real, patchAutoEditMeta: (...a: unknown[]) => patchAutoEditMeta(...a) };
});
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: { findFirst: vi.fn(async () => state.asset) },
    project: {
      create: (a: never) => projectCreate(a),
      delete: (a: never) => projectDelete(a),
      findMany: vi.fn(async () => state.monthProjects),
      findFirst: vi.fn(async () => state.statusProject),
      update: (a: never) => projectUpdate(a),
    },
  },
}));

const { POST, GET, PATCH } = await import("./route");

const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/auto-edit", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  launch.live = true;
  launch.admin = false;
  Object.assign(state, {
    auth: { userId: "u1" }, tier: "pro",
    asset: { id: "a1", name: "take.mp4", kind: "video", duration: 75, url: "https://b.s3.amazonaws.com/uploads/u1/take.mp4" },
    minutesOk: true, creditsOk: true, enqueueFails: false, toolEnabled: true, runtimeOk: true, monthProjects: [], statusProject: null,
  });
  for (const f of [spendMinutes, restoreMinutes, spendCredits, restoreSpend, enqueue, projectCreate, projectDelete, projectUpdate, patchAutoEditMeta]) f.mockClear();
});

describe("POST /api/auto-edit", () => {
  it("charges minutes for the length + 5 credits under one refId and queues the edit", async () => {
    const res = await post({ assetId: "a1", templateId: "cinematic-story", instructions: "keep it calm" });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ projectId: "p1", minutesCharged: 2, creditsCharged: 5 });
    expect(spendMinutes).toHaveBeenCalledWith(expect.objectContaining({ amount: 2, refId: "auto-edit:p1" }));
    expect(spendCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 5, refId: "auto-edit:p1" }));
    const data = projectCreate.mock.calls[0]![0].data;
    expect(data).toMatchObject({ productType: "editor", status: "processing", subtitlesStyle: { autoEdit: { templateId: "cinematic-story" } }, instructions: "keep it calm" });
    expect(enqueue.mock.calls[0]![1]).toMatchObject({ projectId: "p1", assetId: "a1", templateId: "cinematic-story", instructions: "keep it calm" });
  });

  it("passes 'auto' to the job (the AI picks after listening), defaults to Premium Talker, rejects an unknown or legacy template", async () => {
    await post({ assetId: "a1", templateId: "auto" });
    expect(enqueue.mock.calls[0]![1]).toMatchObject({ templateId: "auto" });
    await post({ assetId: "a1" });
    expect(enqueue.mock.calls[1]![1]).toMatchObject({ templateId: "premium-talker" });
    expect((await post({ assetId: "a1", templateId: "nope" })).status).toBe(400);
    // A legacy style still renders its old projects, but isn't offered for a new edit.
    expect((await post({ assetId: "a1", templateId: "bold-talker" })).status).toBe(400);
  });

  it("refuses over-length takes before charging", async () => {
    state.asset = { ...state.asset!, duration: 200 };
    expect((await post({ assetId: "a1" })).status).toBe(400);
    state.tier = "free";
    state.asset = { ...state.asset!, duration: 90 };
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/1 minute/);
    expect(spendMinutes).not.toHaveBeenCalled();
    expect(projectCreate).not.toHaveBeenCalled();
  });

  it("caps the free plan at 3 edits a month, counting only Auto Edit projects", async () => {
    state.tier = "free";
    state.asset = { ...state.asset!, duration: 40 };
    state.monthProjects = [{ subtitlesStyle: { autoEdit: {} } }, { subtitlesStyle: {} }, { subtitlesStyle: { autoEdit: {} } }];
    expect((await post({ assetId: "a1" })).status).toBe(202);
    state.monthProjects.push({ subtitlesStyle: { autoEdit: {} } });
    expect((await post({ assetId: "a1" })).status).toBe(403);
  });

  it("refuses non-video assets, a disabled tool and a dead transcription runtime without charging", async () => {
    state.asset = { ...state.asset!, kind: "audio" };
    expect((await post({ assetId: "a1" })).status).toBe(400);
    state.asset = { ...state.asset!, kind: "video" };
    state.toolEnabled = false;
    expect((await post({ assetId: "a1" })).status).toBe(503);
    state.toolEnabled = true;
    state.runtimeOk = false;
    expect((await post({ assetId: "a1" })).status).toBe(503);
    expect(spendMinutes).not.toHaveBeenCalled();
  });

  it("not enough minutes: 402, project removed, no credits spent", async () => {
    state.minutesOk = false;
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe("insufficient_minutes");
    expect(spendCredits).not.toHaveBeenCalled();
    expect(projectDelete).toHaveBeenCalled();
  });

  it("not enough credits: 402 and the minutes are refunded", async () => {
    state.creditsOk = false;
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(402);
    expect(restoreMinutes).toHaveBeenCalledWith(expect.objectContaining({ refId: "auto-edit:p1" }));
    expect(projectDelete).toHaveBeenCalled();
  });

  it("queue down: 503 and both halves refunded", async () => {
    state.enqueueFails = true;
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(503);
    expect(restoreMinutes).toHaveBeenCalledWith(expect.objectContaining({ refId: "auto-edit:p1" }));
    expect(restoreSpend).toHaveBeenCalledWith(expect.objectContaining({ refId: "auto-edit:p1" }));
    expect(projectDelete).toHaveBeenCalled();
  });

  it("401 without a session", async () => {
    state.auth = null;
    expect((await post({ assetId: "a1" })).status).toBe(401);
  });
});

describe("GET /api/auto-edit", () => {
  const get = (q = "") => GET(new NextRequest(`http://localhost/api/auto-edit${q}`));

  it("lists the templates and prices", async () => {
    const body = await (await get()).json();
    expect(body.templates).toHaveLength(10);
    expect(body.credits).toBe(5);
  });

  it("reports progress and a presigned video when done", async () => {
    state.statusProject = { id: "p1", title: "T", status: "processing", progress: 70, failureReason: null, videoUrl: null, warnings: null, subtitlesStyle: { autoEdit: {} } };
    expect(await (await get("?projectId=p1")).json()).toMatchObject({ status: "processing", stage: "rendering", videoUrl: null });
    state.statusProject = { ...state.statusProject, status: "completed", progress: 100, videoUrl: "https://bucket.s3.us-east-1.amazonaws.com/renders/p1.mp4" };
    const done = await (await get("?projectId=p1")).json();
    expect(done.stage).toBe("done");
    expect(done.editorHref).toBe("/dashboard/editor?projectId=p1");
  });

  it("404s for a plain editor project", async () => {
    state.statusProject = { id: "p2", status: "draft", progress: 0, subtitlesStyle: {} };
    expect((await get("?projectId=p2")).status).toBe(404);
  });
});

describe("GET /api/auto-edit — A+ result data", () => {
  const get = (q = "") => GET(new NextRequest(`http://localhost/api/auto-edit${q}`));
  it("returns the live feed (never the cached transcript), the source video and an edit map", async () => {
    state.statusProject = {
      id: "p1", title: "T", status: "completed", progress: 100, failureReason: null, videoUrl: "https://bucket.s3.us-east-1.amazonaws.com/renders/p1.mp4", warnings: null,
      sourceAssetId: "a1", sourceAsset: { s3Key: "uploads/u1/take.mp4", name: "take.mp4", duration: 72 },
      editorDoc: { version: 1, aspect: "9:16", fps: 30, tracks: { video: [{ type: "video", id: "v", assetId: "a1", srcIn: 0, timelineStart: 0, duration: 5, volume: 1, muted: false }], text: [], audio: [], image: [], caption: [], overlay: [] } },
      subtitlesStyle: { autoEdit: { templateId: "bold-talker", options: {}, live: { cuts: { pauses: 3, fillers: 1, retakes: 0 } }, run: { words: [{ word: "secret", start: 0, end: 1 }] }, hookSec: 0 } },
    };
    const body = await (await get("?projectId=p1")).json();
    expect(body.meta.live.cuts.pauses).toBe(3);
    expect(body.meta.run).toBeUndefined();
    expect(body.sourceVideoUrl).toBe("https://signed/uploads/u1/take.mp4");
    expect(body.editMap).toMatchObject({ durationSec: 5, hook: null });
  });
});

describe("PATCH /api/auto-edit", () => {
  const patch = (body: unknown) =>
    PATCH(new NextRequest("http://localhost/api/auto-edit", { method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

  it("renames and rates an Auto Edit", async () => {
    state.statusProject = { subtitlesStyle: { autoEdit: {} } };
    expect((await patch({ projectId: "p1", title: "  New   name ", rating: "up" })).status).toBe(200);
    expect(projectUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { title: "New name" } }));
    expect(patchAutoEditMeta).toHaveBeenCalledWith("p1", { rating: "up" });
  });

  it("rejects an empty title, a bad rating and non-Auto-Edit projects", async () => {
    state.statusProject = { subtitlesStyle: { autoEdit: {} } };
    expect((await patch({ projectId: "p1", title: "  " })).status).toBe(400);
    expect((await patch({ projectId: "p1", rating: "meh" })).status).toBe(400);
    state.statusProject = { subtitlesStyle: {} };
    expect((await patch({ projectId: "p1", rating: "up" })).status).toBe(404);
  });
});

describe("Coming soon (launch switch off)", () => {
  it("refuses everyone but admins with 403 coming_soon, before charging anything", async () => {
    launch.live = false;
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("coming_soon");
    expect(spendMinutes).not.toHaveBeenCalled();
    launch.admin = true;
    expect((await post({ assetId: "a1" })).status).not.toBe(403);
  });
});
