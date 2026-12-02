import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { env } from "@/lib/env";
import { postGeminiImage, geminiImageDirectAvailable, GeminiImageQuotaError, GEMINI_IMAGE_FAL_ENDPOINT } from "@/lib/gemini-image";
import { getImageModel, resolveImageAspectRatio } from "@/lib/models/imageModels";
import { falSubmit, falPollUntilDone, falCancel, extractResultUrl } from "@/lib/fal";
import { FETCH_TIMEOUT } from "@/lib/fetch-timeout";
import { saveResultAsset, startEditorJob } from "@/lib/editor/ai-jobs";

// POST /api/editor/ai/generate-image { prompt, ratio?, idempotencyKey? }
//
// Editor Phase 7: "Generate image" in the Media panel. The image generator's
// default model — Gemini 2.5 Flash Image, Google direct with the same model on
// fal as the fallback (as app/api/tools/image-generator does) — at that
// model's price, answered as a new image Asset the editor drops on the
// timeline. Answers 202 { jobId }; poll /api/editor/ai/jobs/{jobId}.

export const maxDuration = 60;

const MODEL_ID = "gemini-flash-2.0";
const MAX_PROMPT = 1000;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return NextResponse.json({ error: "Describe the picture first." }, { status: 400 });
  if (prompt.length > MAX_PROMPT) return NextResponse.json({ error: `Keep the description under ${MAX_PROMPT} characters.` }, { status: 400 });
  if (!env.GEMINI_API_KEY && !env.FAL_KEY) return NextResponse.json({ error: "Image generation isn't available right now." }, { status: 503 });

  const model = getImageModel(MODEL_ID);
  // Admin overrides (disable / reprice) apply here exactly as on the tool page.
  const { getModelOverrides } = await import("@/lib/model-overrides");
  const override = (await getModelOverrides())[model.id];
  if (override?.enabled === false) return NextResponse.json({ error: `${model.displayName} is temporarily unavailable.` }, { status: 503 });
  const credits = override?.creditCost ?? model.creditCost;
  const aspectRatio = resolveImageAspectRatio(model, typeof body.ratio === "string" ? body.ratio : undefined);

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "image-generator",
    amount: credits,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Image generation",
    log: { modelId: model.id, generationType: "image", prompt, estimatedCostUsd: model.costUsd },
    run: async ({ generationId, progress }) => {
      const viaFal = async (): Promise<Buffer> => {
        const request = await falSubmit(GEMINI_IMAGE_FAL_ENDPOINT, { prompt, num_images: 1, output_format: "png", ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}) });
        let raw: unknown;
        try {
          raw = await falPollUntilDone(request, { deadlineMs: 5 * 60_000, pollIntervalMs: 2000 });
        } catch (e) {
          void falCancel(request);
          throw e;
        }
        const res = await fetch(extractResultUrl(raw, ["images.0.url", "image.url"]), { signal: AbortSignal.timeout(FETCH_TIMEOUT.transfer) });
        if (!res.ok) throw new Error("Failed to download the image from fal.ai");
        return Buffer.from(await res.arrayBuffer());
      };

      progress(15);
      let png: Buffer | null = null;
      if (geminiImageDirectAvailable()) {
        try {
          const res = await postGeminiImage(
            { contents: [{ parts: [{ text: prompt }] }], ...(aspectRatio ? { generationConfig: { imageConfig: { aspectRatio } } } : {}) },
            { tag: "editor-generate-image", hasFallback: !!env.FAL_KEY },
          );
          const json = (await res.json()) as { candidates?: { content: { parts: { inlineData?: { data: string } }[] } }[] };
          const b64 = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
          if (!b64) throw new Error("No image returned");
          png = Buffer.from(b64, "base64");
        } catch (err) {
          if (!(err instanceof GeminiImageQuotaError) || !env.FAL_KEY) throw err;
        }
      }
      if (!png) {
        if (!env.FAL_KEY) throw new Error("No image provider available");
        png = await viaFal();
      }
      progress(90);
      const assetId = await saveResultAsset({
        userId: auth.userId, generationId, toolSlug: "image-generator", source: { buffer: png }, mimeType: "image/png",
        name: `${prompt.slice(0, 60).replace(/[^\w\s-]/g, "").trim() || "generated image"}.png`,
        meta: { model: model.id, from: "editor" },
      });
      return { assetId };
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "editor:ai-generate-image" });
