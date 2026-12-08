import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// POST /tools/brainstorm (TOOL-T3) wraps the web's Brainstormer.

const web = vi.fn();
vi.mock("@/app/api/tools/brainstormer/route", () => ({ POST: web }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));

const { POST } = await import("./route");
const req = (body: unknown) => new NextRequest("http://localhost/api/mobile/v1/tools/brainstorm", { method: "POST", headers: { authorization: "Bearer a", "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe("POST /tools/brainstorm", () => {
  it("returns the ideas, without blanks", async () => {
    web.mockResolvedValue(NextResponse.json({ ideas: [{ title: "3 hooks that work", description: "Open with the result." }, { title: "", description: "x" }] }));
    const res = await POST(req({ topic: "Hooks", tone: "Bold" }));
    expect(await res.json()).toEqual({ ideas: [{ title: "3 hooks that work", description: "Open with the result." }] });
    expect(await (web.mock.calls[0]![0] as NextRequest).json()).toEqual({ topic: "Hooks", tone: "Bold" });
  });

  it("needs a topic, and says when the day's ideas are used up", async () => {
    expect((await POST(req({ topic: "  " }))).status).toBe(400);
    expect(web).not.toHaveBeenCalled();
    web.mockResolvedValue(NextResponse.json({ error: "You've used today's 5 free brainstorms." }, { status: 429 }));
    const res = await POST(req({ topic: "Hooks" }));
    expect([res.status, await res.json()]).toEqual([429, { error: "You've used today's 5 free brainstorms.", code: "fair_use" }]);
  });
});
