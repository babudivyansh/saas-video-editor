import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

// Image Generator, Gemini 2.5 Flash Image (Sentry CLIPIRO-WEB-12): the
// production key's Google project is free tier, whose image quota is zero, so
// every Gemini generation failed and was refunded. The route now reruns the
// same model on fal (fal-ai/nano-banana) when Google refuses the key.
//
// Image Studio (2026-12): 1-4 images per run, reference images on the model
// family's edit endpoint, and Thumbnail Studio.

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

const png = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#22aa66" } }).png().toBuffer();
let uploads = 0;
const uploadBufferToS3 = vi.fn(async () => `https://bucket.s3.amazonaws.com/generated-images/u1/x${++uploads}.png`);
vi.mock("@/utils/s3-upload", () => ({
  uploadBufferToS3: (...a: unknown[]) => uploadBufferToS3(...(a as [])),
  downloadS3ObjectToBuffer: vi.fn(async () => png),
}));
vi.mock("@/lib/signed-media", () => ({
  resignMediaUrl: vi.fn(async (u: string) => u),
  ownBucketKey: (u: string | null | undefined) => (u && u.startsWith("https://bucket.s3.amazonaws.com/") ? u.slice("https://bucket.s3.amazonaws.com/".length) : null),
}));

const assets: Record<string, { id: string; s3Key: string; kind: string; mimeType: string; size: bigint }> = {
  a1: { id: "a1", s3Key: "uploads/u1/product.jpg", kind: "image", mimeType: "image/jpeg", size: 1000n },
  face: { id: "face", s3Key: "uploads/u1/face.jpg", kind: "image", mimeType: "image/jpeg", size: 1000n },
};
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: { findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => (where.userId === "u1" ? assets[where.id] ?? null : null)) },
    clip: { findFirst: vi.fn(async ({ where }: { where: { id: string } }) => (where.id === "c1" ? { thumbnailUrl: "https://bucket.s3.amazonaws.com/thumbs/c1.jpg" } : null)) },
    imageStyle: { findFirst: vi.fn(async () => null) },
    brandKit: { findFirst: vi.fn(async () => null) },
  },
}));

vi.mock("@/lib/quests", () => ({ markQuestComplete: vi.fn() }));
let savedN = 0;
vi.mock("@/lib/tool-results", () => ({ saveToolResult: vi.fn(async () => ({ assetId: `asset-${++savedN}` })) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/job-routes", () => ({
  createJobStatusHandler: () => vi.fn(),
  createJobCancelHandler: () => vi.fn(),
  idempotencyResponse: () => null,
}));
vi.mock("@fal-ai/client", () => ({ fal: { config: vi.fn(), storage: { upload: vi.fn(async () => "https://v3.fal.media/files/in.jpg") } } }));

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

type JobView = { status: string; error?: string; meta?: { imageUrl?: string; images?: { url: string; assetId: string | null }[] } };
const jobs = () => (globalThis as unknown as { __imageGenJobs: Map<string, JobView> }).__imageGenJobs;
// Captured before fake timers: sharp (image prep) finishes on libuv's thread
// pool, which only real time lets through. A fixed number of loop turns was
// enough locally but not on a slow CI runner, so this waits on the wall clock.
const realSetTimeout = globalThis.setTimeout;
const realNow = Date.now;
// Room for that wait on a slow runner (the default is 5s).
vi.setConfig({ testTimeout: 30_000 });
async function settle(jobId: string): Promise<JobView> {
  const deadline = realNow() + 20_000;
  for (;;) {
    const j = jobs().get(jobId)!;
    if (j.status !== "processing") return j;
    // fal is polled every few seconds: fake timers walk through that.
    await vi.advanceTimersByTimeAsync(500);
    await new Promise((r) => realSetTimeout(r, 5));
    if (realNow() > deadline) break;
  }
  throw new Error("job never finished");
}
const post = (body: Record<string, unknown>) =>
  POST(new NextRequest("http://localhost/api/tools/image-generator", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

/** A fal queue that records every submitted body by endpoint and answers each with one image. */
function fakeFal() {
  const submitted: { endpoint: string; body: Record<string, unknown> }[] = [];
  let n = 0;
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://queue.fal.run/") && init?.method === "POST") {
      submitted.push({ endpoint: url.slice("https://queue.fal.run/".length), body: JSON.parse(String(init.body)) });
      return json({ request_id: `r${++n}` });
    }
    if (/\/requests\/r\d+\/status/.test(url)) return json({ status: "COMPLETED" });
    const done = /\/requests\/(r\d+)$/.exec(url);
    if (done) {
      const body = submitted[Number(done[1].slice(1)) - 1]?.body ?? {};
      const count = typeof body.num_images === "number" ? body.num_images : 1;
      return json({ images: Array.from({ length: count }, (_, i) => ({ url: `https://v3.fal.media/files/${done[1]}-${i}.png` })) });
    }
    if (url.startsWith("https://v3.fal.media/files/")) return new Response(new Uint8Array(png));
    return new Response("", { status: 404 });
  });
  return submitted;
}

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

describe("POST /api/tools/image-generator — Image Studio", () => {
  it("makes several images, charges each, and gives each its own seed", async () => {
    const submitted = fakeFal();
    const res = await post({ prompt: "a red fox", model: "flux-2", ratio: "16:9", variations: 3, seed: 7 });
    expect(res.status).toBe(202);
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 6 }));
    const job = await settle((await res.json()).jobId);

    expect(job.status).toBe("done");
    expect(submitted.map((s) => s.endpoint)).toEqual(["fal-ai/flux-2-pro", "fal-ai/flux-2-pro", "fal-ai/flux-2-pro"]);
    expect(submitted.map((s) => s.body.seed).sort()).toEqual([7, 8, 9]);
    expect(submitted[0].body).toEqual(expect.objectContaining({ prompt: "a red fox", image_size: "landscape_16_9" }));
    expect(job.meta?.images).toHaveLength(3);
    expect(job.meta?.images?.every((im) => im.assetId)).toBe(true);
  });

  it("adds the chosen style to the prompt", async () => {
    const submitted = fakeFal();
    const res = await post({ prompt: "a red fox", model: "flux-2", stylePreset: "anime" });
    await settle((await res.json()).jobId);
    expect(String(submitted[0].body.prompt)).toMatch(/^a red fox Style: anime illustration/);
  });

  it("refuses reference images on a text-only model before charging", async () => {
    const res = await post({ prompt: "this product on a beach", model: "ideogram-4", referenceAssetIds: ["a1"] });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("model_no_references");
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("refuses an image that isn't the user's before charging", async () => {
    const res = await post({ prompt: "this product on a beach", model: "seedream-5.0", referenceAssetIds: ["someone-else"] });
    expect(res.status).toBe(404);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("refuses a sexual prompt when a real photo is involved", async () => {
    const res = await post({ prompt: "make her naked", model: "seedream-5.0", referenceAssetIds: ["face"] });
    expect(res.status).toBe(422);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("runs reference images on the family's edit endpoint, in the chosen shape", async () => {
    const submitted = fakeFal();
    const res = await post({ prompt: "this product on a beach", model: "seedream-5.0", ratio: "16:9", variations: 2, referenceAssetIds: ["a1"] });
    expect(res.status).toBe(202);
    expect(chargeCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 4 }));
    const job = await settle((await res.json()).jobId);

    expect(job.status).toBe("done");
    expect(submitted).toHaveLength(1);
    expect(submitted[0].endpoint).toBe("bytedance/seedream/v5/lite/edit");
    expect(submitted[0].body).toEqual(expect.objectContaining({
      image_urls: ["https://v3.fal.media/files/in.jpg"],
      image_size: "landscape_16_9",
      num_images: 2,
    }));
    expect(String(submitted[0].body.prompt)).toContain("image 1 is a reference image");
    expect(job.meta?.images).toHaveLength(2);
  });

  it("Thumbnail Studio: sends the clip frame and face, with the title, in 16:9", async () => {
    const geminiBodies: { contents: { parts: { text?: string; inlineData?: unknown }[] }[]; generationConfig?: { imageConfig?: { aspectRatio?: string } } }[] = [];
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).includes("generativelanguage.googleapis.com")) {
        geminiBodies.push(JSON.parse(String(init?.body)));
        return json({ candidates: [{ content: { parts: [{ inlineData: { data: png.toString("base64"), mimeType: "image/png" } }] } }] });
      }
      return new Response("", { status: 404 });
    });

    const res = await post({ mode: "thumbnail", model: "gemini-flash-2.0", ratio: "1:1", clipId: "c1", faceAssetId: "face", thumbnailTitle: "I tried this for 30 days", thumbnailPreset: "reaction", variations: 2 });
    expect(res.status).toBe(202);
    const job = await settle((await res.json()).jobId);

    expect(job.status).toBe("done");
    expect(geminiBodies).toHaveLength(2);
    const parts = geminiBodies[0].contents[0].parts;
    expect(parts.filter((p) => p.inlineData)).toHaveLength(2);
    const text = parts.find((p) => p.text)?.text ?? "";
    expect(text).toContain('"I tried this for 30 days"');
    expect(text).toContain("image 1 is a frame from the creator's video");
    expect(text).toContain("image 2 is the creator's face");
    // A 1:1 request in thumbnail mode falls back to YouTube's 16:9.
    expect(geminiBodies[0].generationConfig?.imageConfig?.aspectRatio).toBe("16:9");
  });

  it("Thumbnail Studio: a clip that isn't the user's is refused before charging", async () => {
    const res = await post({ mode: "thumbnail", model: "gemini-flash-2.0", clipId: "not-mine", thumbnailTitle: "Hello" });
    expect(res.status).toBe(404);
    expect(chargeCredits).not.toHaveBeenCalled();
  });

  it("refunds every credit when the images fail", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://queue.fal.run/") && init?.method === "POST") return json({ request_id: "r1" });
      if (url.endsWith("/status")) return json({ status: "COMPLETED" });
      if (/\/requests\/r1$/.test(url)) return json({ detail: "boom" }, 500);
      return new Response("", { status: 404 });
    });
    const res = await post({ prompt: "a red fox", model: "flux-2", variations: 2 });
    const job = await settle((await res.json()).jobId);
    expect(job.status).toBe("error");
    expect(refundCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 4 }));
  });
});
