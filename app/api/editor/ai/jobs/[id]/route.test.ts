import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let authUser: { userId: string } | null = { userId: "u1" };
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => authUser) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

let gen: Record<string, unknown> | null = null;
const generationFindFirst = vi.fn(async (..._a: unknown[]) => gen);
vi.mock("@/lib/prisma", () => ({
  prisma: {
    generation: { findFirst: (...a: unknown[]) => generationFindFirst(...a) },
    asset: { findFirst: vi.fn(async () => ({ id: "a2" })) },
  },
}));
vi.mock("@/lib/asset-serialize", () => ({ serializeOneAsset: vi.fn(async () => ({ id: "a2", kind: "video", url: "https://x" })) }));
const refundCredits = vi.fn(async (..._a: unknown[]) => {});
const markGenerationStatus = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/credits", () => ({
  refundCredits: (...a: unknown[]) => refundCredits(...a),
  markGenerationStatus: (...a: unknown[]) => markGenerationStatus(...a),
}));
vi.mock("@/lib/editor/ai-jobs", () => ({ EDITOR_AI_JOB_STALE_MS: 60 * 60 * 1000 }));

const { GET } = await import("./route");
const call = () => GET(new NextRequest("http://localhost/api/editor/ai/jobs/g1"), { params: Promise.resolve({ id: "g1" }) });

describe("GET /api/editor/ai/jobs/[id]", () => {
  beforeEach(() => {
    authUser = { userId: "u1" };
    refundCredits.mockClear();
    gen = { id: "g1", status: "pending", progress: 40, errorMessage: null, result: null, resultAssetId: null, creditsCost: 4, createdAt: new Date() };
  });

  it("401s when signed out", async () => {
    authUser = null;
    expect((await call()).status).toBe(401);
  });

  it("only reads the caller's own job", async () => {
    gen = null;
    expect((await call()).status).toBe(404);
    expect(generationFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "g1", userId: "u1" } }));
  });

  it("reports progress while pending", async () => {
    expect(await (await call()).json()).toEqual({ status: "processing", progress: 40 });
  });

  it("refunds a job whose worker is gone", async () => {
    gen = { ...gen!, createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) };
    const data = await (await call()).json();
    expect(data.status).toBe("error");
    expect(refundCredits).toHaveBeenCalledWith({ userId: "u1", amount: 4, generationId: "g1" });
  });

  it("returns the new asset and result when done", async () => {
    gen = { ...gen!, status: "completed", resultAssetId: "a2", result: { srcInOffset: 2 } };
    expect(await (await call()).json()).toEqual({ status: "done", progress: 100, result: { srcInOffset: 2 }, asset: { id: "a2", kind: "video", url: "https://x" } });
  });

  it("passes the failure reason on", async () => {
    gen = { ...gen!, status: "failed", errorMessage: "No faces found." };
    expect(await (await call()).json()).toMatchObject({ status: "error", error: "No faces found." });
  });
});
