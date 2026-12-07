import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// /clips/:id/dubs (TOOL-T1) wraps the web's clip dub route; tested here:
// ownership, the hand-off, and the refusals the app acts on.

const webGet = vi.fn();
const webPost = vi.fn();
vi.mock("@/app/api/projects/[id]/clips/[clipId]/dub/route", () => ({ GET: webGet, POST: webPost }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const findOwnedClip = vi.fn();
vi.mock("@/lib/mobile/projects", () => ({ findOwnedClip }));

const { GET, POST } = await import("./route");
const ctx = { params: Promise.resolve({ id: "c1" }) };
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/clips/c1/dubs", { method, headers: { authorization: "Bearer acc", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
  vi.clearAllMocks();
  findOwnedClip.mockResolvedValue({ projectId: "p1" });
});

describe("/clips/:id/dubs", () => {
  it("lists dubs, hiding links that aren't ready", async () => {
    webGet.mockResolvedValue(NextResponse.json({
      dubs: [
        { id: "d1", targetLang: "hi", status: "ready", videoUrl: "https://s3/d1.mp4?sig", createdAt: "2026-12-08T10:00:00.000Z" },
        { id: "d2", targetLang: "es", status: "dubbing", videoUrl: null, createdAt: "2026-12-08T10:05:00.000Z" },
      ],
      languages: [{ code: "hi", label: "Hindi" }],
      creditCost: 40,
    }));
    const res = await GET(req("GET"), ctx);
    expect(await res.json()).toEqual({
      dubs: [
        { id: "d1", targetLang: "hi", status: "ready", videoUrl: "https://s3/d1.mp4?sig", createdAt: "2026-12-08T10:00:00.000Z" },
        { id: "d2", targetLang: "es", status: "dubbing", videoUrl: null, createdAt: "2026-12-08T10:05:00.000Z" },
      ],
      languages: [{ code: "hi", label: "Hindi" }],
      creditCost: 40,
    });
    expect(webGet.mock.calls[0]![1]).toBeDefined();
    expect(await (webGet.mock.calls[0]![1] as { params: Promise<unknown> }).params).toEqual({ id: "p1", clipId: "c1" });
  });

  it("404s someone else's clip before reaching the web", async () => {
    findOwnedClip.mockResolvedValue(null);
    expect((await POST(req("POST", { targetLang: "hi" }), ctx)).status).toBe(404);
    expect(webPost).not.toHaveBeenCalled();
  });

  it("starts a dub", async () => {
    webPost.mockResolvedValue(NextResponse.json({ dub: { id: "d3", targetLang: "hi", status: "dubbing", videoUrl: null, createdAt: "2026-12-08T11:00:00.000Z" }, creditCost: 20 }, { status: 201 }));
    const res = await POST(req("POST", { targetLang: "hi" }), ctx);
    expect([res.status, await res.json()]).toEqual([201, { id: "d3", targetLang: "hi", status: "dubbing", videoUrl: null, createdAt: "2026-12-08T11:00:00.000Z" }]);
    expect(await (webPost.mock.calls[0]![0] as NextRequest).json()).toEqual({ targetLang: "hi" });
  });

  it("turns the plan gate and a credit shortfall into codes the app acts on", async () => {
    webPost.mockResolvedValueOnce(NextResponse.json({ error: "Dubbing requires the pro plan or higher.", requiredTier: "pro" }, { status: 403 }));
    expect(await (await POST(req("POST", { targetLang: "hi" }), ctx)).json()).toMatchObject({ code: "plan_required", requiredTier: "pro" });
    webPost.mockResolvedValueOnce(NextResponse.json({ error: "insufficient_credits", required: 40, balance: 12 }, { status: 402 }));
    expect(await (await POST(req("POST", { targetLang: "hi" }), ctx)).json()).toEqual({ error: "This dub needs 40 AI credits and you have 12.", code: "insufficient_credits", required: 40, balance: 12 });
  });
});
