import fs from "fs/promises";
import os from "os";
import path from "path";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { createRenderQueue, type RenderQueue } from "@/lib/render-queue";
import { downloadFalResult } from "@/lib/editor/ai-jobs";
import { getMediaDimensions, getMediaDurationSec } from "@/utils/ffmpeg-render";
import { uploadFileToS3 } from "@/utils/s3-upload";
import { saveToolResult } from "@/lib/tool-results";
import { markGenerationStatus } from "@/lib/credits";
import { getVideoModel } from "@/lib/models/videoModels";
import { labelVideo, lastFrame } from "@/lib/video-studio/label";
import { scanVideo } from "@/lib/video-studio/scan";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { notifyBatchEnd } from "@/lib/video-studio/notify";
import { generateVideoThumbnail } from "@/lib/asset-thumbnail";
import { parseS3Url } from "@/lib/s3-url";
import type { ClipSettings } from "@/lib/video-studio/settings";

// Takes a finished clip from the provider, checks it, labels it, and saves it
// to our private storage and the user's Assets, on its own queue. The
// provider's link is never shown to anyone: it is public and expires.

interface FinishPayload { projectId: string; jobId: string; attempt: number }

export const WITHHELD_MESSAGE = "Our content check stopped this clip. Your credits are back. Try a different description.";

export function clipName(prompt: string): string {
  const words = prompt.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return `${words || "AI video"}.mp4`;
}

export async function finishVideoJob({ jobId, attempt }: FinishPayload): Promise<void> {
  // `attempt` is this worker's claim: if the lease ran out and another worker
  // took over, this one must not finish the job too.
  const claim = { id: jobId, status: "saving", attempts: attempt };
  const job = await prisma.videoJob.findFirst({ where: claim });
  if (!job?.resultUrl) return;
  const settings = job.settings as unknown as ClipSettings;
  const { settle, startQueued } = await import("@/lib/video-studio/jobs");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "video-studio-"));
  try {
    const raw = path.join(dir, "raw.mp4");
    await downloadFalResult(job.resultUrl, raw);
    const durationSec = await getMediaDurationSec(raw);
    if (!(durationSec > 0)) throw new Error("the provider's file isn't a playable video");

    // Throws when the scanner is down: the save is tried again, then refunded.
    const scan = await scanVideo(raw, durationSec, dir);

    const labelled = path.join(dir, "clip.mp4");
    const model = getVideoModel(job.modelId)?.displayName ?? job.modelId;
    await labelVideo(raw, labelled, { clipIds: [job.id], models: [model], date: job.createdAt });

    // Renew the claim right before saving, so a worker that was overtaken while
    // downloading doesn't add a second copy to the library.
    const still = await prisma.videoJob.updateMany({ where: claim, data: { claimedAt: new Date() } });
    if (still.count === 0) return;

    const saved = await saveToolResult({
      userId: job.userId, generationId: job.generationId, toolSlug: "video-studio",
      source: { filePath: labelled }, mimeType: "video/mp4", name: clipName(settings.prompt), durationMs: Math.round(durationSec * 1000),
      meta: { model, prompt: settings.prompt, videoJobId: job.id },
      // A flagged clip is kept for Content review, hidden from its maker.
      verdict: scan,
    });
    if (!saved.url) throw new Error("the clip couldn't be stored");

    if (scan.flagged) {
      const withheld = await settle(job.id, ["saving"], "withheld", "content_check", WITHHELD_MESSAGE, { outputAssetId: saved.assetId, resultUrl: null }, { attempts: attempt });
      if (withheld) {
        await recordBlocked(job.userId, "clip", "A finished clip was withheld by the content check", { jobId: job.id, labels: scan.labels });
        await notifyBatchEnd(job);
      }
      await startQueued(job.userId);
      return;
    }

    // The library's own scan would make these, but this clip is already scanned.
    const key = parseS3Url(saved.url)?.key;
    if (saved.assetId && key) {
      const size = await getMediaDimensions(labelled).catch(() => ({ w: 0, h: 0 }));
      const thumbnailS3Key = await generateVideoThumbnail(job.userId, saved.assetId, key, "mp4").catch(() => null);
      await prisma.asset.update({ where: { id: saved.assetId }, data: { ...(thumbnailS3Key ? { thumbnailS3Key } : {}), ...(size.w && size.h ? { width: size.w, height: size.h } : {}) } });
    }

    let lastFrameKey: string | null = null;
    try {
      const frame = path.join(dir, "last.jpg");
      await lastFrame(raw, frame);
      lastFrameKey = `video-studio/${job.userId}/${job.id}-last.jpg`;
      await uploadFileToS3(frame, lastFrameKey, "image/jpeg");
    } catch (e) {
      lastFrameKey = null;
      logger.warn("video-studio", `no last frame for job ${jobId}`, e as Error);
    }

    const { count } = await prisma.videoJob.updateMany({
      where: claim,
      data: { status: "done", finishedAt: new Date(), outputUrl: saved.url, outputAssetId: saved.assetId, inLibrary: !!saved.assetId, lastFrameKey, resultUrl: null, errorCode: null, errorMessage: null },
    });
    if (count === 0) {
      logger.warn("video-studio", `job ${jobId} was finished by another worker`);
      return;
    }
    if (job.generationId) await markGenerationStatus(job.generationId, "completed");
    await notifyBatchEnd(job);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  await startQueued(job.userId);
}

let queue: RenderQueue<FinishPayload> | null = null;
/** Created on first use, not at import: importing must not start a worker in tests. */
export function getVideoFinishQueue(): RenderQueue<FinishPayload> {
  return (queue ??= createRenderQueue<FinishPayload>("video-studio-finish", finishVideoJob));
}
