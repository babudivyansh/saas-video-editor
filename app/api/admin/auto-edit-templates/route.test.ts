import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(async () => ({ userId: "admin-1", email: "admin@test.co" })),
}));
vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (key: string) => (key.startsWith("admin-elevated:") ? "1" : null)),
    set: vi.fn(async () => {}),
    del: vi.fn(async () => {}),
    incrWithExpire: vi.fn(async () => 1),
  },
}));
const audit = vi.fn(async () => {});
vi.mock("@/lib/admin/audit", () => ({ auditAdminAction: (...a: unknown[]) => audit(...(a as [])), auditIp: () => "127.0.0.1" }));

let stored: string | null = JSON.stringify({ "bold-talker": { zoomPerMinute: 4 } });
vi.mock("@/lib/prisma", () => ({
  prisma: {
    config: {
      findUnique: vi.fn(async () => (stored ? { key: "auto-edit-template-overrides", value: stored } : null)),
      upsert: vi.fn(async ({ update }: { update: { value: string } }) => { stored = update.value; return {}; }),
    },
  },
}));

const { GET, PATCH } = await import("./route");
const patch = (body: unknown) => PATCH(new NextRequest("http://localhost/api/admin/auto-edit-templates", { method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

describe("/api/admin/auto-edit-templates", () => {
  it("GET returns the overrides, every template's built-in values and the knobs", async () => {
    const res = await GET(new NextRequest("http://localhost/api/admin/auto-edit-templates"));
    const b = await res.json();
    expect(res.status).toBe(200);
    expect(b.overrides).toEqual({ "bold-talker": { zoomPerMinute: 4 } });
    expect(Object.keys(b.defaults)).toHaveLength(15);
    expect(b.tunable.zoomScale.max).toBe(1.5);
  });

  it("PATCH clamps values, clears nulls, keeps other templates, and audits", async () => {
    const res = await patch({ templateId: "bold-talker", values: { zoomPerMinute: null, musicVolume: 9, brollMax: 2 } });
    expect(res.status).toBe(200);
    expect(JSON.parse(stored!)).toEqual({ "bold-talker": { musicVolume: 0.6, brollMax: 2 } });
    expect(audit).toHaveBeenCalledWith("admin-1", "auto_edit_templates.updated", "bold-talker", expect.objectContaining({ after: { musicVolume: 0.6, brollMax: 2 } }));
  });

  it("refuses an unknown template", async () => {
    const res = await patch({ templateId: "nope", values: { zoomPerMinute: 2 } });
    expect(res.status).toBe(400);
  });
});
