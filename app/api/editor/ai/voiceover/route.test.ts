import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let authUser: { userId: string } | null = { userId: "u1" };
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => authUser) }));
vi.mock("@/lib/env", () => ({ env: { ELEVENLABS_API_KEY: "test" } }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));

const resolveToolVoice = vi.fn(async (_u: string, slug: string) => (slug === "adam" ? { providerVoiceId: "pv1", creditMultiplier: 1 } : null));
vi.mock("@/lib/voices/registry", () => ({ resolveToolVoice: (u: string, s: string) => resolveToolVoice(u, s) }));

const chargeCredits = vi.fn(async (..._a: unknown[]): Promise<{ ok: true; generationId: string } | { ok: false; reason: string }> => ({ ok: true, generationId: "g1" }));
const refundCredits = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/credits", () => ({
  chargeCredits: (...a: unknown[]) => chargeCredits(...a),
  refundCredits: (...a: unknown[]) => refundCredits(...a),
  markGenerationStatus: vi.fn(),
}));

const synthesizeVoice = vi.fn();
vi.mock("@/utils/elevenlabs", () => ({ synthesizeVoice: (...a: unknown[]) => synthesizeVoice(...a) }));
const saveToolResult = vi.fn(async (..._a: unknown[]) => ({ url: "s3://x", assetId: "asset1" }));
vi.mock("@/lib/tool-results", () => ({ saveToolResult: (...a: unknown[]) => saveToolResult(...a) }));
vi.mock("@/lib/prisma", () => ({ prisma: { asset: { findFirst: vi.fn(async () => ({ id: "asset1" })) } } }));
vi.mock("@/lib/asset-serialize", () => ({ serializeOneAsset: vi.fn(async () => ({ id: "asset1", name: "hi.mp3", url: "https://x", kind: "audio", duration: 1.2, mimeType: "audio/mpeg" })) }));

const { POST } = await import("./route");

const req = (body: unknown) =>
  new NextRequest("http://localhost/api/editor/ai/voiceover", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

describe("POST /api/editor/ai/voiceover", () => {
  beforeEach(() => {
    authUser = { userId: "u1" };
    chargeCredits.mockClear();
    refundCredits.mockClear();
    synthesizeVoice.mockReset();
  });

  it("401s when signed out", async () => {
    authUser = null;
    expect((await POST(req({ text: "hi", voiceId: "adam" }))).status).toBe(401);
  });

  it("refuses an unknown voice before charging", async () => {
    const res = await POST(req({ text: "hi", voiceId: "nobody" }));
    expect(res.status).toBe(400);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("returns the saved asset and the voice's own word timings", async () => {
    synthesizeVoice.mockResolvedValue({ audioBuffer: Buffer.from("mp3"), wordTimings: [{ word: "Hi", start: 0, end: 400 }, { word: "there", start: 450, end: 1200 }] });
    const res = await POST(req({ text: "Hi there", voiceId: "adam" }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.asset.id).toBe("asset1");
    expect(data.durationSec).toBe(1.2);
    expect(data.words).toEqual([{ word: "Hi", start: 0, end: 400 }, { word: "there", start: 450, end: 1200 }]);
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ toolSlug: "voiceover", mimeType: "audio/mpeg" }));
  });

  it("refunds when the provider fails", async () => {
    synthesizeVoice.mockRejectedValue(new Error("provider down"));
    const res = await POST(req({ text: "Hi", voiceId: "adam" }));
    expect(res.status).toBe(500);
    expect(refundCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", generationId: "g1" }));
  });

  it("refuses a replayed idempotency key instead of generating a free voiceover", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: true, generationId: "g1", replay: true } as never);
    const res = await POST(req({ text: "Hi", voiceId: "adam", idempotencyKey: "same" }));
    expect(res.status).toBe(409);
    expect(synthesizeVoice).not.toHaveBeenCalled();
  });

  it("402s without enough credits", async () => {
    chargeCredits.mockResolvedValueOnce({ ok: false, reason: "insufficient" });
    expect((await POST(req({ text: "Hi", voiceId: "adam" }))).status).toBe(402);
    expect(synthesizeVoice).not.toHaveBeenCalled();
  });
});
