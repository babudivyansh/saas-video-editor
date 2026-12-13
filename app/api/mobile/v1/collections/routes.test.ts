import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// The app's collections wrap the web's routes: what's tested is the shape,
// the validation and that the web's refusals pass through.

const list = vi.fn();
const create = vi.fn();
const add = vi.fn();
const remove = vi.fn();
vi.mock("@/app/api/clip-collections/route", () => ({ GET: list, POST: create }));
vi.mock("@/app/api/clip-collections/[id]/route", () => ({ PATCH: vi.fn(), DELETE: vi.fn() }));
vi.mock("@/app/api/clip-collections/[id]/clips/route", () => ({ POST: add, DELETE: remove }));
let signedIn = true;
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => (signedIn ? { userId: "u1", email: "m@x.co", sessionId: "s1" } : null)), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const getCollection = vi.fn();
vi.mock("@/lib/mobile/projects", () => ({ getCollection }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const root = await import("./route");
const one = await import("./[id]/route");
const clips = await import("./[id]/clips/route");
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/collections", { method, headers: { authorization: "Bearer a", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const ctx = { params: Promise.resolve({ id: "k1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  signedIn = true;
});

describe("collections", () => {
  it("lists them in the app's shape", async () => {
    list.mockResolvedValue(NextResponse.json({ collections: [{ id: "k1", name: "Hooks", clipCount: 2, createdAt: "x", updatedAt: "y" }], favorites: { clipCount: 5 } }));
    expect(await (await root.GET(req("GET"))).json()).toEqual({ collections: [{ id: "k1", name: "Hooks", clipCount: 2 }], favorites: 5 });
  });
  it("needs a session and a name, and passes the web's limit through", async () => {
    signedIn = false;
    expect((await root.GET(req("GET"))).status).toBe(401);
    signedIn = true;
    expect((await root.POST(req("POST", { name: "  " }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    create.mockResolvedValue(NextResponse.json({ error: "You can have up to 100 collections." }, { status: 409 }));
    expect((await root.POST(req("POST", { name: "One more" }))).status).toBe(409);
  });
  it("opens only the caller's own", async () => {
    getCollection.mockResolvedValue(null);
    expect((await one.GET(req("GET"), ctx)).status).toBe(404);
    expect(getCollection).toHaveBeenCalledWith("u1", "k1");
  });
  it("adds and removes clips through the web route", async () => {
    add.mockResolvedValue(NextResponse.json({ added: 1 }));
    remove.mockResolvedValue(NextResponse.json({ removed: 1 }));
    expect(await (await clips.POST(req("POST", { clipIds: ["c1"] }), ctx)).json()).toEqual({ ok: true });
    expect(await (add.mock.calls[0]![0] as NextRequest).json()).toEqual({ clipIds: ["c1"] });
    expect(await (await clips.DELETE(req("DELETE", { clipIds: ["c1"] }), ctx)).json()).toEqual({ ok: true });
    // The DELETE's body has to reach the web route too (callWeb used to drop it).
    expect(await (remove.mock.calls[0]![0] as NextRequest).json()).toEqual({ clipIds: ["c1"] });
  });
});
