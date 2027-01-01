import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = { user: { userId: "u1" } as { userId: string } | null, tier: "pro", role: "USER", config: null as string | null, asset: null as object | null, overrides: {} as Record<string, object>, size: { width: 800, height: 1200 } };
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/env", () => ({ env: { FAL_KEY: "k" } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => state.user, getUserTier: async () => state.tier }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  config: { findUnique: async () => (state.config ? { value: state.config } : null) },
  user: { findUnique: async () => ({ role: state.role }) },
  asset: { findFirst: async () => state.asset },
} }));
vi.mock("@/lib/model-overrides", () => ({ getModelOverrides: async () => state.overrides }));
const auditEvent = vi.fn(async () => {});
vi.mock("@/lib/admin/audit", () => ({ auditEvent }));
vi.mock("@/utils/s3-upload", () => ({ downloadS3ObjectToBuffer: async () => Buffer.alloc(1) }));
vi.mock("@/lib/photo-edit/image-prep", () => ({ prepareImage: async () => state.size }));
const createClips = vi.fn();
const startQueued = vi.fn(async () => {});
vi.mock("@/lib/video-studio/jobs", () => ({ createClips, startQueued }));
vi.mock("@/lib/video-studio/view", () => ({ clipView: async (j: { id: string }) => ({ id: j.id }) }));

const { GET, POST } = await import("./route");
const call = async (body: object = {}) => {
  const res = await (POST as (r: NextRequest) => Promise<Response>)(new NextRequest("http://localhost/api/tools/video-studio", { method: "POST", body: JSON.stringify({ modelId: "grok-imagine-1.5-lite", prompt: "A cat surfing", seconds: 5, idempotencyKey: "key-12345678", ...body }) }));
  return { status: res.status, body: await res.json() };
};
const stage = (s: string) => { state.config = JSON.stringify({ stage: s }); };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { user: { userId: "u1" }, tier: "pro", role: "USER", asset: null, overrides: {}, size: { width: 800, height: 1200 } });
  stage("all");
  createClips.mockImplementation(async (_u, _b, drafts: object[]) => ({ ok: true, replay: false, jobs: drafts.map((_, i) => ({ id: `j${i}` })) }));
});

describe("who can use it", () => {
  it("is hidden from customers until the stage is moved", async () => {
    state.config = null;
    expect((await call()).status).toBe(404);
    state.role = "ADMIN";
    expect((await call()).status).toBe(202);
    stage("off");
    expect((await call()).status).toBe(404);
  });
  it("opens to Pro and Agency first", async () => {
    stage("pro");
    expect((await call()).status).toBe(202);
    state.tier = "creator";
    expect((await call()).status).toBe(404);
  });
  it("lets a visitor look, but not create, once it's open to everyone", async () => {
    state.user = null;
    const look = () => (GET as (r: NextRequest) => Promise<Response>)(new NextRequest("http://localhost/x"));
    expect((await call()).status).toBe(401);
    expect(await (await look()).json()).toMatchObject({ tier: "free" });
    stage("pro");
    expect((await look()).status).toBe(401);
  });
});

describe("creating", () => {
  it("prices and queues every clip", async () => {
    expect((await call({ count: 3, expectedCredits: 18 })).body.clips).toHaveLength(3);
    expect(createClips.mock.calls[0][2][0]).toMatchObject({ kind: "text", credits: 6, costUsd: 0.15 });
    expect(startQueued).toHaveBeenCalledWith("u1");
  });
  it("uses the admin's price, and asks again when the shown price is old", async () => {
    state.overrides = { "grok-imagine-1.5-lite": { creditCost: 9 } };
    expect(await call({ expectedCredits: 6 })).toMatchObject({ status: 409, body: { code: "price_changed", credits: 9 } });
    await call({ expectedCredits: 9 });
    expect(createClips.mock.calls[0][2][0].credits).toBe(9);
  });
  it("refuses before charging: policy, plan, switched-off model, bad key, too many", async () => {
    expect((await call({ prompt: "a nude dancer" })).body.code).toBe("policy_blocked");
    expect(auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "video_studio.blocked" }));
    state.overrides = { "grok-imagine-1.5-lite": { enabled: false } };
    expect((await call()).body.code).toBe("model_off");
    state.overrides = {}; state.tier = "free";
    expect(await call({ modelId: "kling-4.5-preview" })).toMatchObject({ status: 403, body: { requiredTier: "pro", planName: "Pro" } });
    expect((await call({ idempotencyKey: "x" })).status).toBe(400);
    expect((await call({ count: 5 })).status).toBe(400);
    expect(createClips).not.toHaveBeenCalled();
  });
  it("checks images are the user's, allowed, and the right size for the model", async () => {
    expect((await call({ startAssetId: "a" })).body.error).toContain("isn't in your Assets");
    state.asset = { kind: "image", mimeType: "image/png", size: BigInt(1000), s3Key: "k", moderationStatus: "flagged" };
    expect((await call({ startAssetId: "a" })).body.error).toContain("content policy");
    state.asset = { ...state.asset, moderationStatus: "ok" };
    state.size = { width: 200, height: 900 };
    expect((await call({ startAssetId: "a", modelId: "kling-4.5-preview" })).body.error).toContain("300 pixels");
    expect(createClips).not.toHaveBeenCalled();
    expect((await call({ startAssetId: "a" })).status).toBe(202);
    expect(createClips.mock.calls[0][2][0]).toMatchObject({ kind: "image", credits: 7 });
  });
  it("explains a low balance and the daily limit", async () => {
    createClips.mockResolvedValueOnce({ ok: false, reason: "insufficient_credits", needed: 6, balance: 2 });
    expect(await call()).toMatchObject({ status: 402, body: { needed: 6, balance: 2 } });
    createClips.mockResolvedValueOnce({ ok: false, reason: "daily_limit" });
    expect(await call()).toMatchObject({ status: 503, body: { code: "daily_limit" } });
  });
});
