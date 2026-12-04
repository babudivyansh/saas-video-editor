import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const s = vi.hoisted(() => ({ admin: true, live: false, assetError: null as null | { status: number; message: string }, created: [] as Record<string, unknown>[], postError: null as null | { status: number; message: string; code?: string } }));

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => ({ userId: "u1" })),
  requireAdmin: vi.fn(async () => (s.admin ? { userId: "u1" } : null)),
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/auto-edit/launch", () => ({
  get AUTO_EDIT_LIVE() { return s.live; },
  AUTO_EDIT_COMING_SOON_MESSAGE: "soon",
}));
vi.mock("@/lib/auto-edit/publish", () => {
  class PostAssetError extends Error { constructor(public status: number, m: string) { super(m); } }
  return {
    PostAssetError,
    ensurePostAsset: vi.fn(async () => {
      if (s.assetError) throw new PostAssetError(s.assetError.status, s.assetError.message);
      return "asset-1";
    }),
  };
});
vi.mock("@/lib/mobile/posts", () => {
  class PostError extends Error { constructor(public status: number, m: string, public code?: string) { super(m); } }
  return {
    PostError,
    createPosts: vi.fn(async (_u: string, body: Record<string, unknown>) => {
      if (s.postError) throw new PostError(s.postError.status, s.postError.message, s.postError.code);
      s.created.push(body);
      return { posts: [{ id: "post-1" }], warnings: [] };
    }),
  };
});

const { POST } = await import("./route");
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/auto-edit/post", { method: "POST", body: JSON.stringify(body) }));
const valid = { projectId: "p1", accountIds: ["acc1"], caption: "Three apps", hashtags: ["#apps"], when: "now" };

beforeEach(() => {
  s.admin = true;
  s.live = false;
  s.assetError = null;
  s.postError = null;
  s.created = [];
});

describe("POST /api/auto-edit/post", () => {
  it("posts the edit's library copy through Social Tracker", async () => {
    const res = await post(valid);
    expect(res.status).toBe(201);
    expect(s.created[0]).toMatchObject({ source: { assetId: "asset-1" }, accountIds: ["acc1"], caption: "Three apps", hashtags: ["#apps"], privacy: "public", when: "now" });
  });

  it("passes Social Tracker's own refusals through (limits, reconnect, duplicates)", async () => {
    s.postError = { status: 409, message: "Reconnect YouTube before posting to it.", code: "needs_reconnect" };
    const res = await post(valid);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Reconnect YouTube before posting to it.", code: "needs_reconnect" });
  });

  it("an unfinished edit can't be posted", async () => {
    s.assetError = { status: 409, message: "Wait for the edit to finish first." };
    expect((await post(valid)).status).toBe(409);
  });

  it("needs an account and a valid time; Coming soon for non-admins", async () => {
    expect((await post({ ...valid, accountIds: [] })).status).toBe(400);
    expect((await post({ ...valid, when: "tomorrow" })).status).toBe(400);
    s.admin = false;
    expect((await post(valid)).status).toBe(403);
  });
});
