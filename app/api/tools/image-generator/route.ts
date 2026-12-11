import { userMessage, rawErrorText, UserFacingError } from "@/lib/user-facing-error";
import { postGeminiImage, geminiImageDirectAvailable, GeminiImageQuotaError, GEMINI_IMAGE_FAL_ENDPOINT } from "@/lib/gemini-image";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getAuthUser } from "@/lib/auth";
import { uploadBufferToS3, downloadS3ObjectToBuffer } from "@/utils/s3-upload";
import { markQuestComplete } from "@/lib/quests";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { withRateLimit } from "@/lib/with-rate-limit";
import { IMAGE_MODELS, getImageModel, resolveImageAspectRatio, providerAspectRatio } from "@/lib/models/imageModels";
import { getEditModel } from "@/lib/models/editModels";
import { falSubmit, falPollUntilDone, falCancel, falUpload, extractResultUrl, type FalRequest } from "@/lib/fal";
import { chargeCredits, refundCredits, markGenerationStatus, updateGenerationProgress, checkModelAccess } from "@/lib/credits";
import { createJobStatusHandler, createJobCancelHandler, idempotencyResponse, type CancellableJob } from "@/lib/job-routes";
import { saveToolResult } from "@/lib/tool-results";
import { resignMediaUrl } from "@/lib/signed-media";
import { FETCH_TIMEOUT } from "@/lib/fetch-timeout";
import { screenPrompt } from "@/lib/photo-edit/policy";
import { geminiEdit, falEdit } from "@/lib/photo-edit/providers";
import { prepareImage, fitToRatio, sniffImageMime } from "@/lib/photo-edit/image-prep";
import { composeImagePrompt, imageFileName } from "@/lib/image-studio/compose";
import { editShapeInput, geminiEditRatio } from "@/lib/image-studio/shape";
import { loadSources, SourceError, type LoadedSources } from "@/lib/image-studio/sources";
import { getStylePreset, getThumbnailPreset, MAX_IMAGE_VARIATIONS, MAX_THUMBNAIL_TITLE, THUMBNAIL_RATIOS } from "@/lib/image-studio/presets";

// AI Image Generator ("Image Studio"). One POST charges and starts a job that
// returns 1-4 images, saved to the user's Assets:
//   - text-to-image on the chosen model, or
//   - with reference images (a face, a frame from one of their clips, their
//     own pictures, a saved style's images, their brand logo) on the same
//     model family's edit endpoint (ImageModelEntry.editModelId), and
//   - mode "thumbnail": Thumbnail Studio, which builds a click-focused
//     thumbnail prompt from a title and a look (lib/image-studio/compose.ts).
// GET polls the job, DELETE cancels it and stops every fal request it started.

export const maxDuration = 120;

const MAX_PROMPT_CHARS = 2000;

function clampNum(v: unknown, min: number, max: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;
}
function clampInt(v: unknown, min: number, max: number): number | undefined {
  const n = clampNum(v, min, max);
  return n === undefined ? undefined : Math.round(n);
}

interface JobImage { url: string; assetId: string | null }

// The results are S3 URLs, not a local file: outputPath/downloadName are
// unused placeholders and the images travel in job.meta. job-routes signs the
// top-level imageUrl; the images array is signed here.
interface Job extends CancellableJob {
  status: "processing" | "done" | "error" | "cancelled";
  userId: string;
  createdAt: number;
  meta?: { imageUrl: string; images: JobImage[] };
}

const g = globalThis as unknown as { __imageGenJobs?: Map<string, Job> };
const jobs: Map<string, Job> = g.__imageGenJobs ?? (g.__imageGenJobs = new Map());

function sweep() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff) jobs.delete(id);
  }
}

interface Body {
  prompt?: string;
  model?: string;
  ratio?: string;
  negativePrompt?: string;
  seed?: number;
  guidanceScale?: number;
  steps?: number;
  idempotencyKey?: string;
  variations?: number;
  mode?: string;
  stylePreset?: string;
  thumbnailTitle?: string;
  thumbnailPreset?: string;
  // Image sources (lib/image-studio/sources.ts).
  clipId?: string;
  frameAssetId?: string;
  faceAssetId?: string;
  referenceAssetIds?: unknown;
  styleId?: string;
  brandKitId?: string;
  useBrandLogo?: boolean;
}

const bad = (error: string, status = 400, extra?: Record<string, unknown>) => NextResponse.json({ error, ...extra }, { status });

/** The models that can use reference images, for the "pick another model" hint. */
const REFERENCE_MODEL_NAMES = IMAGE_MODELS.filter((m) => m.editModelId).map((m) => m.displayName);

async function handlePOST(req: NextRequest) {
  sweep();

  const auth = await getAuthUser(req);
  if (!auth) return bad("Unauthorized", 401);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return bad("Invalid request body");
  }

  const mode: "image" | "thumbnail" = body.mode === "thumbnail" ? "thumbnail" : "image";
  const prompt = (typeof body.prompt === "string" ? body.prompt : "").trim();
  // Uncapped, the whole prompt was stored on Generation.prompt and sent to the provider.
  if (prompt.length > MAX_PROMPT_CHARS) return bad(`Keep the prompt under ${MAX_PROMPT_CHARS} characters.`);
  const thumbnailTitle = mode === "thumbnail" && typeof body.thumbnailTitle === "string" ? body.thumbnailTitle.trim() : "";
  if (thumbnailTitle.length > MAX_THUMBNAIL_TITLE) return bad(`Keep the title under ${MAX_THUMBNAIL_TITLE} characters: short titles read better on a thumbnail.`);
  const hasFrameOrFace = !!(body.clipId || body.frameAssetId || body.faceAssetId);
  if (mode === "image" && !prompt) return bad("Prompt is required");
  if (mode === "thumbnail" && !prompt && !thumbnailTitle && !hasFrameOrFace) {
    return bad("Add a title, a video frame or a short description for the thumbnail.");
  }
  const variations = clampInt(body.variations, 1, MAX_IMAGE_VARIATIONS) ?? 1;
  const stylePreset = getStylePreset(body.stylePreset)?.id ?? null;
  const thumbnailPreset = mode === "thumbnail" ? getThumbnailPreset(body.thumbnailPreset)?.id ?? null : null;

  const modelEntry = getImageModel(body.model);

  // Runtime admin overrides: a model can be disabled or repriced without a
  // deploy (lib/model-overrides.ts, managed in /admin/models).
  const { getModelOverrides } = await import("@/lib/model-overrides");
  const overrides = await getModelOverrides();
  const override = overrides[modelEntry.id];
  if (override?.enabled === false) {
    return bad(`${modelEntry.displayName} is temporarily unavailable — try another model.`, 503);
  }
  // Only a ratio this model accepts reaches the provider; anything else (a
  // stale client, another model's ratio) falls back to the model's default.
  const requestedRatio = mode === "thumbnail" && !(THUMBNAIL_RATIOS as readonly string[]).includes(body.ratio ?? "") ? "16:9" : body.ratio;
  const aspectRatio = resolveImageAspectRatio(modelEntry, requestedRatio);

  if (modelEntry.integration === "direct-gemini") {
    // Either Google's API or the same model on fal will do.
    if (!env.GEMINI_API_KEY && !env.FAL_KEY) {
      return bad("Image generation is not configured (missing GEMINI_API_KEY)", 503);
    }
  } else if (!env.FAL_KEY) {
    return bad("Image generation is not configured (missing FAL_KEY)", 503);
  }

  const access = await checkModelAccess(auth.userId, modelEntry);
  if (!access.allowed) {
    return bad(`${modelEntry.displayName} requires the ${access.requiredTier} plan or higher.`, 403, { requiredTier: access.requiredTier, upgradeUrl: "/pricing" });
  }

  // Images, a saved style and a brand kit: loaded and ownership-checked now,
  // so a bad id fails before any charge.
  let sources: LoadedSources;
  try {
    sources = await loadSources(auth.userId, body);
  } catch (e) {
    if (e instanceof SourceError) return bad(e.message, e.status);
    throw e;
  }
  const refs = sources.refs;

  // Reference images run on the same family's edit endpoint.
  const editModel = refs.length ? getEditModel(modelEntry.editModelId) : undefined;
  if (refs.length) {
    if (!editModel) {
      return bad(`${modelEntry.displayName} can't use reference images. Pick ${REFERENCE_MODEL_NAMES.slice(0, 3).join(", ")} or another model that can.`, 400, { code: "model_no_references" });
    }
    if (overrides[editModel.id]?.enabled === false) {
      return bad(`Reference images on ${modelEntry.displayName} are temporarily unavailable. Try another model.`, 503);
    }
    if (refs.length > editModel.maxImages) {
      return bad(`${modelEntry.displayName} can use at most ${editModel.maxImages} image${editModel.maxImages === 1 ? "" : "s"} at once, and this has ${refs.length}. Remove some, or pick a model that takes more.`);
    }
    // A face or another real photo is involved: the same refusals as Photo Edit.
    for (const text of [prompt, thumbnailTitle]) {
      const verdict = text ? screenPrompt(text) : { allowed: true as const };
      if (!verdict.allowed) {
        const reason = /ID documents/.test(verdict.reason)
          ? "We can't make images of ID documents, money or official seals."
          : "We can't make sexual or nude images. Try a different prompt.";
        return bad(reason, 422, { code: "policy_blocked" });
      }
    }
  }

  const perImage = override?.creditCost ?? Math.max(modelEntry.creditCost, editModel?.creditCost ?? 0);
  const CREDIT_COST = perImage * variations;
  const finalPrompt = composeImagePrompt({
    mode,
    prompt,
    ratio: aspectRatio,
    stylePresetId: stylePreset,
    savedStylePrompt: sources.savedStyle?.prompt ?? null,
    brand: sources.brand,
    thumbnailTitle,
    thumbnailPresetId: thumbnailPreset,
    references: refs.map((r) => r.role),
  });

  const charge = await chargeCredits({
    userId: auth.userId,
    amount: CREDIT_COST,
    toolSlug: "image-generator",
    idempotencyKey: body.idempotencyKey,
    log: {
      modelId: modelEntry.id,
      generationType: "image",
      prompt: prompt || thumbnailTitle || "thumbnail",
      estimatedCostUsd: (editModel ?? modelEntry).costUsd * variations,
    },
  });
  const replayed = idempotencyResponse(charge, jobs);
  if (replayed) return replayed;
  if (!charge.ok) {
    if (charge.reason === "tool_disabled") return bad("Image generation is temporarily disabled.", 503);
    return bad(`You need ${CREDIT_COST} credits for this.`, 402, { code: "insufficient_credits", needed: CREDIT_COST });
  }

  const jobId = randomUUID();
  const job: Job = {
    progress: 5,
    status: "processing",
    outputPath: "",
    downloadName: "",
    createdAt: Date.now(),
    userId: auth.userId,
    refunded: false,
    creditCost: CREDIT_COST,
    generationId: charge.generationId,
  };
  jobs.set(jobId, job);

  // Variations run as parallel requests: a cancel has to stop every one.
  const abort = new AbortController();
  const falRequests: FalRequest[] = [];
  job.onCancel = async () => { abort.abort(); await Promise.all(falRequests.map((r) => falCancel(r).catch(() => {}))); };
  const onSubmitted = (r: FalRequest) => { falRequests.push(r); };
  const cancelled = () => (job.status as string) === "cancelled";
  const tick = (to: number) => {
    job.progress = Math.max(job.progress, Math.min(to, 89));
    if (job.generationId) void updateGenerationProgress(job.generationId, job.progress);
  };

  (async () => {
    const ticker = setInterval(() => { if (job.progress < 85) tick(job.progress + 5); }, 3000);
    try {
      // One fal text-to-image request -> the image bytes.
      const falImage = async (endpoint: string, input: Record<string, unknown>, resultPath: string[]): Promise<Buffer> => {
        const request = await falSubmit(endpoint, input);
        onSubmitted(request);
        if (cancelled()) { await falCancel(request).catch(() => {}); throw new Error("cancelled"); }
        tick(25);
        // Runs after the response was sent, so maxDuration doesn't bound it;
        // a 90s deadline failed (and refunded) jobs fal still billed for.
        const raw = await falPollUntilDone(request, { deadlineMs: 5 * 60_000, signal: abort.signal });
        const resultUrl = extractResultUrl(raw, resultPath);
        const dlRes = await fetch(resultUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT.transfer) });
        if (!dlRes.ok) throw new Error("Failed to download image from fal.ai");
        return Buffer.from(await dlRes.arrayBuffer());
      };

      // Gemini 2.5 Flash Image on fal: same model, same price as Google's.
      const geminiOnFal = () => falImage(
        GEMINI_IMAGE_FAL_ENDPOINT,
        { prompt: finalPrompt, num_images: 1, output_format: "png", ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}) },
        ["images.0.url", "image.url"],
      );

      const geminiDirect = async (): Promise<Buffer> => {
        if (!geminiImageDirectAvailable() && env.FAL_KEY) return geminiOnFal();
        // 503s and short rate limits are retried; a daily/free-tier quota is
        // reported once and refused (lib/gemini-image.ts, CLIPIRO-WEB-W/-V),
        // then the same model runs on fal.
        let res: Response | null = null;
        try {
          res = await postGeminiImage(
            {
              contents: [{ parts: [{ text: finalPrompt }] }],
              ...(aspectRatio ? { generationConfig: { imageConfig: { aspectRatio } } } : {}),
            },
            { tag: "image-generator", hasFallback: !!env.FAL_KEY, onRetry: () => tick(job.progress + 10) },
          );
        } catch (err) {
          if (!(err instanceof GeminiImageQuotaError) || !env.FAL_KEY) throw err;
        }
        if (!res) return geminiOnFal();
        const json = (await res.json()) as {
          candidates?: { content: { parts: { inlineData?: { data: string; mimeType: string } }[] } }[];
        };
        const b64 = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
        if (!b64) throw new UserFacingError("The model didn't return an image for this prompt. Try describing it differently.");
        return Buffer.from(b64, "base64");
      };

      tick(15);
      let outputs: Buffer[];

      if (editModel) {
        const images = await Promise.all(refs.map(async (r) => prepareImage(await downloadS3ObjectToBuffer(r.s3Key))));
        if (cancelled()) return;
        tick(25);
        if (editModel.integration === "direct-gemini") {
          const ratio = geminiEditRatio(aspectRatio);
          outputs = await Promise.all(Array.from({ length: variations }, () =>
            geminiEdit(images, finalPrompt, abort.signal, { onSubmitted, aspectRatio: ratio })));
        } else {
          const urls = await Promise.all(images.map((img) => falUpload(img.buffer, img.mimeType)));
          if (cancelled()) return;
          tick(30);
          const input: Record<string, unknown> = { ...editModel.fixedInput, ...editShapeInput(editModel.id, aspectRatio), prompt: finalPrompt };
          if (editModel.imageField === "image_url") input.image_url = urls[0];
          else input.image_urls = urls;
          if (variations > 1 && editModel.numImagesKey) input[editModel.numImagesKey] = variations;
          outputs = await falEdit(editModel.falEndpoint!, input, editModel.resultPath ?? ["images.0.url"], { signal: abort.signal, onSubmitted });
        }
        outputs = await Promise.all(outputs.slice(0, variations).map((b) => fitToRatio(b, aspectRatio)));
      } else if (modelEntry.integration === "fal") {
        const m = modelEntry;
        const baseSeed = clampInt(body.seed, 0, 2 ** 32 - 1);
        const inputFor = (i: number) => {
          const values: Partial<Record<typeof m.supportedParameters[number], string | number>> = {
            aspectRatio: aspectRatio ? providerAspectRatio(m, aspectRatio) : undefined,
            // Clamped to sane ranges: these went to fal exactly as sent, and
            // a large step count raises the provider's cost and latency.
            negativePrompt: typeof body.negativePrompt === "string" ? body.negativePrompt.slice(0, MAX_PROMPT_CHARS) : undefined,
            // Each variation gets its own seed, so a fixed seed still yields different images.
            seed: baseSeed === undefined ? undefined : (baseSeed + i) % 2 ** 32,
            guidanceScale: clampNum(body.guidanceScale, 0, 20),
            steps: clampInt(body.steps, 1, 50),
          };
          const input: Record<string, unknown> = {};
          for (const p of m.supportedParameters) {
            const key = m.inputMap[p] ?? p;
            if (p === "prompt") input[key] = finalPrompt;
            else if (values[p] !== undefined) input[key] = values[p];
            else if (m.defaultValues[p] !== undefined) input[key] = m.defaultValues[p];
          }
          return input;
        };
        outputs = await Promise.all(Array.from({ length: variations }, (_, i) => falImage(m.falEndpoint, inputFor(i), m.resultPath)));
      } else {
        outputs = await Promise.all(Array.from({ length: variations }, () => geminiDirect()));
      }

      if (cancelled()) return;
      if (!outputs.length) throw new UserFacingError("The model didn't return an image. Your credits were refunded.");
      // The results are the user's from here: a cancel would refund them anyway.
      job.finalizing = true;
      tick(90);

      // Saved to the bucket, then adopted into the user's Assets. The first
      // image goes last with the Generation, which then records all of them
      // (history reads moreImages; mobile and the job API read result.url).
      const nameBase = prompt || thumbnailTitle || (mode === "thumbnail" ? "thumbnail" : "image");
      const stored: { url: string; mimeType: string; name: string }[] = [];
      for (const [i, buf] of outputs.entries()) {
        const mimeType = await sniffImageMime(buf).catch(() => "image/png" as const);
        const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
        const name = imageFileName(nameBase, ext, outputs.length > 1 ? i : undefined);
        const url = await uploadBufferToS3(buf, `generated-images/${auth.userId}/${randomUUID()}.${ext}`, mimeType, name);
        stored.push({ url, mimeType, name });
      }

      const more: JobImage[] = [];
      for (const s of stored.slice(1)) {
        const saved = await saveToolResult({ userId: auth.userId, toolSlug: "image-generator", source: { s3Url: s.url }, mimeType: s.mimeType, name: s.name, meta: { model: modelEntry.id } });
        more.push({ url: s.url, assetId: saved?.assetId ?? null });
      }
      const first = await saveToolResult({
        userId: auth.userId,
        generationId: job.generationId,
        toolSlug: "image-generator",
        source: { s3Url: stored[0].url },
        mimeType: stored[0].mimeType,
        name: stored[0].name,
        // Everything Remix needs to run it again (app/api/tools/image-generator/history).
        meta: {
          model: modelEntry.id,
          editModel: editModel?.id ?? null,
          mode,
          prompt,
          resolvedPrompt: finalPrompt !== prompt ? finalPrompt : null,
          ratio: aspectRatio ?? null,
          stylePreset,
          styleId: sources.savedStyle?.id ?? null,
          brandKitId: sources.brand?.id ?? null,
          useBrandLogo: sources.brand?.hasLogo ?? false,
          clipId: typeof body.clipId === "string" ? body.clipId : null,
          frameAssetId: refs.find((r) => r.role === "frame")?.assetId ?? null,
          faceAssetId: refs.find((r) => r.role === "face")?.assetId ?? null,
          referenceAssetIds: refs.filter((r) => r.role === "reference").map((r) => r.assetId),
          thumbnailTitle: thumbnailTitle || null,
          thumbnailPreset,
          negativePrompt: typeof body.negativePrompt === "string" && body.negativePrompt.trim() ? body.negativePrompt.trim().slice(0, MAX_PROMPT_CHARS) : null,
          variations: stored.length,
          moreImages: more,
        },
      });
      const images: JobImage[] = [{ url: stored[0].url, assetId: first?.assetId ?? null }, ...more];

      if (cancelled()) return;
      job.meta = {
        imageUrl: images[0].url,
        images: await Promise.all(images.map(async (im) => ({ url: (await resignMediaUrl(im.url).catch(() => null)) ?? im.url, assetId: im.assetId }))),
      };
      job.progress = 100;
      job.status = "done";
      void markQuestComplete(auth.userId, "picture-this");
      if (job.generationId) {
        void updateGenerationProgress(job.generationId, 100);
        void markGenerationStatus(job.generationId, "completed");
      }
    } catch (err) {
      if (cancelled()) return;
      // A UserFacingError is an outcome the user was told about (busy model,
      // safety refusal, quota) and, where it is ours to fix, was already
      // reported as an error where it happened — one Sentry issue, not two
      // (CLIPIRO-WEB-V/-Y duplicated -W/-X).
      (err instanceof UserFacingError ? logger.warn : logger.error)("image-generator", "job failed", err);
      job.status = "error";
      job.error = userMessage(err, "Image generation failed. Your credits were refunded — please try again.");
      if (!job.refunded) {
        job.refunded = true;
        try {
          await refundCredits({ userId: auth.userId, amount: CREDIT_COST, generationId: job.generationId });
          if (job.generationId) await markGenerationStatus(job.generationId, "failed", rawErrorText(err));
        } catch { /* swallow */ }
      }
    } finally {
      clearInterval(ticker);
    }
  })();

  // generationId: the durable record a client can read after a restart.
  return NextResponse.json({ jobId, generationId: charge.generationId, credits: CREDIT_COST }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:image-generator" });

export const GET = withRateLimit(
  createJobStatusHandler(jobs, { contentType: "image/png", deleteOnDownload: false }),
  { limit: 60, windowSec: 60, keyBy: "user", name: "tools:image-generator:status" },
);

export const DELETE = withRateLimit(
  createJobCancelHandler(jobs),
  { limit: 10, windowSec: 60, keyBy: "user", name: "tools:image-generator:cancel" },
);
