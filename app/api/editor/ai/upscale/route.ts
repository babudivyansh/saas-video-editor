import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { env } from "@/lib/env";
import { checkModelAccess } from "@/lib/credits";
import { falSubmit, falPollUntilDone, falCancel, extractResultUrl } from "@/lib/fal";
import {
  loadOwnedAsset, parseClipRange, probeAssetVideo, cutSourceRange, stageForProvider, downloadFalResult,
  jobTempDir, saveResultAsset, startEditorJob,
} from "@/lib/editor/ai-jobs";
import { UPSCALE_MAX_SEC, UPSCALE_SHORT_SIDE, UPSCALE_TARGETS, upscaleCostUsd, upscaleCredits, type UpscaleTarget } from "@/lib/editor/ai-video-pricing";

// POST /api/editor/ai/upscale { assetId, srcIn, duration, speed?, target?, idempotencyKey? }
//
// Editor Phase 7: upscales the part of a video clip that is on the timeline
// with SeedVR2 (fal-ai/seedvr/upscale/video). The result is a new Asset that
// starts at the clip's old srcIn, so the editor swaps assetId and sets
// srcIn to 0 in one undoable step. Answers 202 { jobId }; poll
// /api/editor/ai/jobs/{jobId}.

export const maxDuration = 60;

const FAL_ENDPOINT = "fal-ai/seedvr/upscale/video";

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const range = parseClipRange(body, UPSCALE_MAX_SEC);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  const target: UpscaleTarget = UPSCALE_TARGETS.includes(body.target as UpscaleTarget) ? (body.target as UpscaleTarget) : "1080p";
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });
  if (!env.FAL_KEY) return NextResponse.json({ error: "Upscaling isn't available right now." }, { status: 503 });

  // Pro+ while the per-megapixel rate is fal's published one, not an invoice.
  const access = await checkModelAccess(auth.userId, { allowedTiers: ["pro", "studio"] });
  if (!access.allowed) {
    return NextResponse.json({ error: `Upscale requires the ${access.requiredTier} plan or higher.`, requiredTier: access.requiredTier, upgradeUrl: "/pricing" }, { status: 403 });
  }

  const src = await probeAssetVideo(asset);
  if (!src.w || !src.h) return NextResponse.json({ error: "Couldn't read this video's size." }, { status: 422 });
  if (Math.min(src.w, src.h) >= UPSCALE_SHORT_SIDE[target]) {
    return NextResponse.json({ error: `This video is already ${Math.min(src.w, src.h)}p or sharper — pick a higher target.` }, { status: 400 });
  }
  const credits = upscaleCredits(src.w, src.h, range.durationSec, src.fps, target);

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "video-upscale",
    amount: credits,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Upscale",
    log: { generationType: "video", modelId: FAL_ENDPOINT, estimatedCostUsd: upscaleCostUsd(src.w, src.h, range.durationSec, src.fps, target) },
    run: async ({ generationId, progress }) => {
      const tmp = jobTempDir("upscale");
      try {
        const cut = path.join(tmp.dir, "in.mp4");
        await cutSourceRange(asset, range, cut);
        progress(10);
        const staged = await stageForProvider(auth.userId, cut, "video/mp4");
        let raw: unknown;
        try {
          const req = await falSubmit(FAL_ENDPOINT, {
            video_url: staged.url, upscale_mode: "target", target_resolution: target, output_format: "X264 (.mp4)", output_quality: "high",
          });
          progress(20);
          try {
            raw = await falPollUntilDone(req, { deadlineMs: 20 * 60 * 1000, pollIntervalMs: 5000 });
          } catch (e) {
            void falCancel(req);
            throw e;
          }
        } finally {
          await staged.remove();
        }
        progress(85);
        const out = path.join(tmp.dir, "out.mp4");
        await downloadFalResult(extractResultUrl(raw, ["video.url"]), out);
        const assetId = await saveResultAsset({
          userId: auth.userId, generationId, toolSlug: "video-upscale", source: { filePath: out }, mimeType: "video/mp4",
          name: `${asset.name.replace(/\.[^.]+$/, "")} (${target}).mp4`, durationMs: Math.round(range.durationSec * 1000),
          meta: { from: "editor", target, sourceAssetId: asset.id },
        });
        // The new file starts where the clip did.
        return { assetId, result: { srcInOffset: range.srcIn } };
      } finally {
        tmp.done();
      }
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 6, windowSec: 60, keyBy: "user", name: "editor:ai-upscale" });
