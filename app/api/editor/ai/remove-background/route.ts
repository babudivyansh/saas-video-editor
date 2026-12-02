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
import { BG_REMOVAL_MAX_SEC, bgRemovalCostUsd, bgRemovalCredits } from "@/lib/editor/ai-video-pricing";

// POST /api/editor/ai/remove-background { assetId, srcIn, duration, speed?, subject?, idempotencyKey? }
//
// Editor Phase 7: video background removal with a fal matting model
// (veed/video-background-removal). The result is a WebM (VP9 with alpha) of
// the clip's range: on an overlay lane it composites over what is below it;
// the export decodes it with libvpx so the alpha survives (render-job.ts).
// Answers 202 { jobId }; poll /api/editor/ai/jobs/{jobId}.

export const maxDuration = 60;

const FAL_ENDPOINT = "veed/video-background-removal";

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const range = parseClipRange(body, BG_REMOVAL_MAX_SEC);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });
  if (!env.FAL_KEY) return NextResponse.json({ error: "Background removal isn't available right now." }, { status: 503 });

  const access = await checkModelAccess(auth.userId, { allowedTiers: ["pro", "studio"] });
  if (!access.allowed) {
    return NextResponse.json({ error: `Video background removal requires the ${access.requiredTier} plan or higher.`, requiredTier: access.requiredTier, upgradeUrl: "/pricing" }, { status: 403 });
  }

  const { fps } = await probeAssetVideo(asset);
  const credits = bgRemovalCredits(range.durationSec, fps);
  const subjectIsPerson = body.subject !== "object";

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "video-bg-remover",
    amount: credits,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Background removal",
    log: { generationType: "video", modelId: FAL_ENDPOINT, estimatedCostUsd: bgRemovalCostUsd(range.durationSec, fps) },
    run: async ({ generationId, progress }) => {
      const tmp = jobTempDir("matte");
      try {
        const cut = path.join(tmp.dir, "in.mp4");
        await cutSourceRange(asset, range, cut);
        progress(10);
        const staged = await stageForProvider(auth.userId, cut, "video/mp4");
        let raw: unknown;
        try {
          const req = await falSubmit(FAL_ENDPOINT, {
            video_url: staged.url, output_codec: "vp9", refine_foreground_edges: true, subject_is_person: subjectIsPerson,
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
        const out = path.join(tmp.dir, "out.webm");
        await downloadFalResult(extractResultUrl(raw, ["video.0.url", "video.url"]), out);
        const assetId = await saveResultAsset({
          userId: auth.userId, generationId, toolSlug: "video-bg-remover", source: { filePath: out }, mimeType: "video/webm",
          name: `${asset.name.replace(/\.[^.]+$/, "")} (cut out).webm`, durationMs: Math.round(range.durationSec * 1000),
          meta: { from: "editor", sourceAssetId: asset.id },
        });
        return { assetId, result: { srcInOffset: range.srcIn } };
      } finally {
        tmp.done();
      }
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 6, windowSec: 60, keyBy: "user", name: "editor:ai-remove-background" });
