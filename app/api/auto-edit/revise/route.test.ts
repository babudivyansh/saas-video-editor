import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const s = vi.hoisted(() => ({
  admin: true,
  live: false,
  model: null as unknown,
  started: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => ({ userId: "u1" })),
  requireAdmin: vi.fn(async () => (s.admin ? { userId: "u1" } : null)),
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return s.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "soon",
}));
vi.mock("@/lib/autoclip-ai/gemini", () => ({ geminiJson: vi.fn(async () => s.model) }));
vi.mock("@/lib/auto-edit/start-tweak", async () => {
  const { DEFAULT_AUTO_EDIT_OPTIONS } = await import("@/lib/auto-edit/templates");
  return {
    loadTweakable: vi.fn(async () => ({ ok: true, meta: { templateId: "bold-talker", options: DEFAULT_AUTO_EDIT_OPTIONS }, sourceAssetId: "a1", instructions: "keep it short", n: 1 })),
    startTweakRun: vi.fn(async (a: Record<string, unknown>) => {
      s.started.push(a);
      return NextResponse.json({ projectId: "p1", status: "processing", creditsCharged: 2 }, { status: 202 });
    }),
  };
});

const { POST } = await import("./route");
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/auto-edit/revise", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  s.admin = true;
  s.live = false;
  s.model = null;
  s.started = [];
});

describe("POST /api/auto-edit/revise", () => {
  it("is Coming soon for non-admins until launch", async () => {
    s.admin = false;
    expect((await post({ projectId: "p1", message: "calmer" })).status).toBe(403);
  });

  it("re-runs with the AI's changes, appends the content note, and answers with its summary", async () => {
    s.model = { pace: "calm", instruction: "cut the part about pricing", summary: "Calmer pace, pricing part cut" };
    const res = await post({ projectId: "p1", message: "slower please and cut the pricing bit" });
    expect(res.status).toBe(202);
    expect((await res.json()).summary).toBe("Calmer pace, pricing part cut");
    const run = s.started[0]!;
    expect((run.next as { options: { pace: string } }).options.pace).toBe("calm");
    expect(run.instructions).toBe("keep it short\nRevision: cut the part about pricing");
    expect((run.metaPatch as { revisions: { message: string }[] }).revisions[0]!.message).toBe("slower please and cut the pricing bit");
  });

  it("422 when the message asks for nothing it can change", async () => {
    s.model = { summary: "" };
    const res = await post({ projectId: "p1", message: "nice video!" });
    expect(res.status).toBe(422);
    expect(s.started).toHaveLength(0);
  });

  it("with the model down, the message itself becomes the planner's note", async () => {
    s.model = null;
    const res = await post({ projectId: "p1", message: "open with the joke" });
    expect(res.status).toBe(202);
    expect(s.started[0]!.instructions).toBe("keep it short\nRevision: open with the joke");
  });

  it("validates the body", async () => {
    expect((await post({ projectId: "p1" })).status).toBe(400);
    expect((await post({ projectId: "p1", message: "x".repeat(301) })).status).toBe(400);
  });
});
