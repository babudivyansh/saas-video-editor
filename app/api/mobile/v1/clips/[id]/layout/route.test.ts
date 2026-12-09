import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// POST /clips/:id/layout (AUTO-T5): a re-render in another speaker layout.

const webRerender = vi.fn();
vi.mock("@/app/api/projects/[id]/clips/[clipId]/rerender/route", () => ({ POST: webRerender }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const findOwnedClip = vi.fn();
const getClipDetail = vi.fn(async () => ({ id: "c1", status: "queued" }));
vi.mock("@/lib/mobile/projects", () => ({ findOwnedClip, getClipDetail }));

const { POST } = await import("./route");
const call = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/mobile/v1/clips/c1/layout", { method: "POST", headers: { authorization: "Bearer a", "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "c1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  findOwnedClip.mockResolvedValue({ projectId: "p1" });
});

describe("POST /clips/:id/layout", () => {
  it("re-renders with the layout as the speaker mode", async () => {
    webRerender.mockResolvedValue(NextResponse.json({ status: "queued", creditsCharged: 0 }));
    const res = await call({ layout: "split" });
    expect(await res.json()).toEqual({ id: "c1", status: "queued" });
    expect(await (webRerender.mock.calls[0]![0] as NextRequest).json()).toEqual({ silenceSettings: { speakerMode: "split" } });
    expect(await (webRerender.mock.calls[0]![1] as { params: Promise<unknown> }).params).toEqual({ id: "p1", clipId: "c1" });
  });

  it("refuses someone else's clip and unknown layouts", async () => {
    expect((await call({ layout: "zoom" })).status).toBe(400);
    findOwnedClip.mockResolvedValue(null);
    expect((await call({ layout: "fit" })).status).toBe(404);
    expect(webRerender).not.toHaveBeenCalled();
  });

  it("passes the daily cap on", async () => {
    webRerender.mockResolvedValue(NextResponse.json({ error: "You've re-rendered this clip 10 times today. Try again tomorrow." }, { status: 429 }));
    const res = await call({ layout: "fit" });
    expect([res.status, (await res.json()).error]).toEqual([429, "You've re-rendered this clip 10 times today. Try again tomorrow."]);
  });
});
