import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// /caption-looks (CAP-005) wraps the web's saved caption looks.

const web = { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() };
vi.mock("@/app/api/caption-templates/mine/route", () => ({ GET: web.list, POST: web.create }));
vi.mock("@/app/api/caption-templates/mine/[id]/route", () => ({ PATCH: web.update, DELETE: web.remove }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));

const list = await import("./route");
const one = await import("./[id]/route");
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/caption-looks", { method, headers: { authorization: "Bearer a", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const ctx = { params: Promise.resolve({ id: "t1" }) };
const look = { id: "t1", name: "Mine", baseTemplateId: "bold-pop", style: { accent: "#ff0055", size: 1.2 }, isDefault: false, updatedAt: "2026-12-09T10:00:00.000Z" };

beforeEach(() => vi.clearAllMocks());

describe("/caption-looks", () => {
  it("lists the looks with the plan's limit", async () => {
    web.list.mockResolvedValue(NextResponse.json({ templates: [look], limit: 5 }));
    expect(await (await list.GET(req("GET"))).json()).toEqual({ looks: [look], limit: 5 });
  });

  it("saves a look, checking the style first", async () => {
    web.create.mockResolvedValue(NextResponse.json({ template: look }, { status: 201 }));
    const res = await list.POST(req("POST", { name: "Mine", baseTemplateId: "bold-pop", style: { accent: "#ff0055", size: 1.2 } }));
    expect([res.status, await res.json()]).toEqual([201, { look }]);
    expect(await (web.create.mock.calls[0]![0] as NextRequest).json()).toEqual({ name: "Mine", baseTemplateId: "bold-pop", style: { accent: "#ff0055", size: 1.2 }, isDefault: false });
    expect((await list.POST(req("POST", { name: "Bad", baseTemplateId: "bold-pop", style: { size: 9 } }))).status).toBe(400);
    expect(web.create).toHaveBeenCalledOnce();
  });

  it("explains the plan's limit and a locked template", async () => {
    web.create.mockResolvedValueOnce(NextResponse.json({ error: "template_limit", message: "…", limit: 1 }, { status: 403 }));
    expect(await (await list.POST(req("POST", { name: "Two", baseTemplateId: "bold-pop" }))).json()).toEqual({ error: "Your plan keeps 1 saved look. Delete one to save another.", code: "look_limit", limit: 1 });
    web.create.mockResolvedValueOnce(NextResponse.json({ error: "template_locked", templateId: "x", requiredTier: "pro" }, { status: 403 }));
    expect(await (await list.POST(req("POST", { name: "Pro", baseTemplateId: "bold-pop" }))).json()).toMatchObject({ code: "plan_required", requiredTier: "pro" });
  });

  it("edits and deletes through the web (owner-scoped there)", async () => {
    web.update.mockResolvedValue(NextResponse.json({ template: { ...look, isDefault: true } }));
    expect((await (await one.PATCH(req("PATCH", { isDefault: true }), ctx)).json()).look.isDefault).toBe(true);
    expect(await (web.update.mock.calls[0]![1] as { params: Promise<unknown> }).params).toEqual({ id: "t1" });
    web.remove.mockResolvedValue(NextResponse.json({ error: "Not found" }, { status: 404 }));
    expect((await one.DELETE(req("DELETE"), ctx)).status).toBe(404);
  });
});
