import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /reports (SEC-T3): only the reporter's own results, one row per
// target (re-reporting updates and reopens it), Assistant replies keep their text.

let signedIn = true;
vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => (signedIn ? { userId: "u1", email: "maya@creatorlab.co", sessionId: "s1" } : null)),
  convertToMobileSession: vi.fn(),
  verifyToken: vi.fn(),
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
const noteContentReport = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/admin/staff-alerts", () => ({ noteContentReport }));
const assetFind = vi.fn();
const clipFind = vi.fn();
const replyFind = vi.fn();
const upsert = vi.fn(async () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: { asset: { findFirst: assetFind }, clip: { findFirst: clipFind }, assistantMessage: { findFirst: replyFind }, contentReport: { upsert } },
}));

const { POST } = await import("./route");
const req = (body: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/reports", {
    method: "POST",
    headers: { authorization: "Bearer acc", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  signedIn = true;
});

describe("POST /reports", () => {
  it("needs a session", async () => {
    signedIn = false;
    expect((await POST(req({ targetKind: "asset", targetId: "a1", reason: "sexual" }))).status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("reports the caller's own AI asset", async () => {
    assetFind.mockResolvedValue({ id: "a1" });
    const res = await POST(req({ targetKind: "asset", targetId: "a1", reason: "real_person", note: "  my friend  " }));
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(assetFind).toHaveBeenCalledWith({ where: { id: "a1", userId: "u1" }, select: { id: true } });
    expect(upsert).toHaveBeenCalledWith({
      where: { userId_targetKind_targetId: { userId: "u1", targetKind: "asset", targetId: "a1" } },
      create: { userId: "u1", targetKind: "asset", targetId: "a1", client: "android", reason: "real_person", note: "my friend", excerpt: null, resolvedAt: null, resolvedById: null },
      update: { client: "android", reason: "real_person", note: "my friend", excerpt: null, resolvedAt: null, resolvedById: null },
    });
    expect(noteContentReport).toHaveBeenCalledWith("u1", 20); // SEC-T4 flood check
  });

  it("refuses someone else's clip without saying whether it exists", async () => {
    clipFind.mockResolvedValue(null);
    const res = await POST(req({ targetKind: "clip", targetId: "theirs", reason: "copyright" }));
    expect(res.status).toBe(404);
    expect(clipFind).toHaveBeenCalledWith({ where: { id: "theirs", project: { userId: "u1" } }, select: { id: true } });
    expect(noteContentReport).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("keeps an Assistant reply's text, since New chat deletes it", async () => {
    replyFind.mockResolvedValue({ text: "x".repeat(2500) });
    await POST(req({ targetKind: "reply", targetId: "m1", reason: "hateful" }));
    expect(replyFind).toHaveBeenCalledWith({ where: { id: "m1", userId: "u1", role: "assistant" }, select: { text: true } });
    expect((upsert.mock.calls[0] as unknown as [{ create: { excerpt: string } }])[0].create.excerpt).toHaveLength(2000);
  });

  it("checks the reason and the note", async () => {
    expect((await POST(req({ targetKind: "asset", targetId: "a1", reason: "boring" }))).status).toBe(400);
    expect((await POST(req({ targetKind: "asset", targetId: "a1", reason: "other", note: "n".repeat(501) }))).status).toBe(400);
    expect((await POST(req({ targetKind: "project", targetId: "p1", reason: "other" }))).status).toBe(400);
  });
});
