import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Image Generator, Gemini 2.5 Flash Image (Sentry CLIPIRO-WEB-12): the
// production key's Google project is free tier, whose image quota is zero, so
// every Gemini generation failed and was refunded. The route now reruns the
// same model on fal (fal-ai/nano-banana) when Google refuses the key.

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1" })) }));
vi.mock("@/lib/env", () => ({ env: { GEMINI_API_KEY: "test-gemini", FAL_KEY: "test-fal-key" } }));
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock("@/lib/logger", () => ({ logger }));

const chargeCredits = vi.fn();
const refundCredits = vi.fn();
vi.mock("@/lib/credits", () => ({
  chargeCredits: (...a: unknown[]) => chargeCredits(...a),
  refundCredits: (...a: unknown[]) => refundCredits(...a),
  markGenerationStatus: vi.fn(),
  updateGenerationProgress: vi.fn(),
  checkModelAccess: vi.fn(async () => ({ allowed: true })),
}));
vi.mock("@/lib/model-overrides", () => ({ getModelOverrides: vi.fn(async () => ({})) }));
const uploadBufferToS3 = vi.fn(async () => "https://bucket.s3.amazonaws.com/generated-images/u1/x.png");
vi.mock("@/utils/s3-upload", () => ({ uploadBufferToS3: (...a: unknown[]) => uploadBufferToS3(...(a as [])) }));
vi.mock("@/lib/quests", () => ({ markQuestComplete: vi.fn() }));
vi.mock("@/lib/tool-results", () => ({ saveToolResult: vi.fn(async () => ({})) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/job-routes", () => ({
  createJobStatusHandler: () => vi.fn(),
  createJobCancelHandler: () => vi.fn(),
  idempotencyResponse: () => null,
}));
vi.mock("@fal-ai/client", () => ({ fal: { config: vi.fn() } }));

const { POST } = await import("./route");
const { resetGeminiImageCooldown } = await import("@/lib/gemini-image");

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const freeTier429 = JSON.stringify({
  error: {
    code: 429,
    message: "You exceeded your current quota",
    details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }],
  },
});

type JobView = { status: string; error?: string; meta?: { imageUrl?: string } };
const jobs = () => (globalThis as unknown as { __imageGenJobs: Map<string, JobView> }).__imageGenJobs;
async function settle(jobId: string): Promise<JobView> {
  // fal is polled every 5s: fake timers walk through that.
  for (let i = 0; i < 200; i++) {
    const j = jobs().get(jobId)!;
    if (j.status !== "processing") return j;
    await vi.advanceTimersByTimeAsync(500);
  }
  throw new Error("job never finished");
}
const post = (body: Record<string, unknown>) =>
  POST(new NextRequest("http://localhost/api/tools/image-generator", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetGeminiImageCooldown();
  chargeCredits.mockResolvedValue({ ok: true, generationId: "g1" });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("POST /api/tools/image-generator — Gemini 2.5 Flash Image", () => {
  it("reruns on fal when Google refuses the key, and the user gets the image", async () => {
    const falBodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) return new Response(freeTier429, { status: 429 });
      if (url === "https://queue.fal.run/fal-ai/nano-banana" && init?.method === "POST") {
        falBodies.push(JSON.parse(String(init.body)));
        return json({ request_id: "r1" });
      }
      if (url.endsWith("/requests/r1/status")) return json({ status: "COMPLETED" });
      if (url.endsWith("/requests/r1")) return json({ images: [{ url: "https://v3.fal.media/files/out.png" }] });
      if (url === "https://v3.fal.media/files/out.png") return new Response(new Uint8Array([1, 2, 3]));
      return new Response("", { status: 404 });
    });

    const res = await post({ prompt: "a red fox", model: "gemini-flash-2.0", ratio: "16:9" });
    expect(res.status).toBe(202);
    const job = await settle((await res.json()).jobId);

    expect(job.status).toBe("done");
    expect(job.meta?.imageUrl).toContain("generated-images/u1");
    expect(falBodies).toEqual([expect.objectContaining({ prompt: "a red fox", aspect_ratio: "16:9", num_images: 1 })]);
    expect(refundCredits).not.toHaveBeenCalled();
    // A refused key with a working fallback is a cost note, not an outage.
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("still uses Google directly when the key works", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (String(input).includes("generativelanguage.googleapis.com")) {
        return json({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from("png").toString("base64"), mimeType: "image/png" } }] } }] });
      }
      return new Response("", { status: 404 });
    });
    const res = await post({ prompt: "a red fox", model: "gemini-flash-2.0" });
    const job = await settle((await res.json()).jobId);
    expect(job.status).toBe("done");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("queue.fal.run"))).toBe(false);
  });
});
