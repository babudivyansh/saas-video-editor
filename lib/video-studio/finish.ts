import fs from "fs/promises";
import os from "os";
import path from "path";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { createRenderQueue, type RenderQueue } from "@/lib/render-queue";
import { downloadFalResult } from "@/lib/editor/ai-jobs";
import { getMediaDurationSec } from "@/utils/ffmpeg-render";
import { saveToolResult } from "@/lib/tool-results";
import { markGenerationStatus } from "@/lib/credits";
import { getVideoModel } from "@/lib/models/videoModels";
import type { ClipSettings } from "@/lib/video-studio/settings";

// Copies a finished clip from the provider into our private storage and the
// user's Assets, on its own queue. The provider's link is never shown to
// anyone: it is public and expires.

interface FinishPayload { projectId: string; jobId: string; attempt: number }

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

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "video-studio-"));
  try {
    const file = path.join(dir, "clip.mp4");
    await downloadFalResult(job.resultUrl, file);
    const durationSec = await getMediaDurationSec(file);
    if (!(durationSec > 0)) throw new Error("the provider's file isn't a playable video");

    // Renew the claim right before saving, so a worker that was overtaken while
    // downloading doesn't add a second copy to the library.
    const still = await prisma.videoJob.updateMany({ where: claim, data: { claimedAt: new Date() } });
    if (still.count === 0) return;

    const saved = await saveToolResult({
      userId: job.userId, generationId: job.generationId, toolSlug: "video-studio",
      source: { filePath: file }, mimeType: "video/mp4", name: clipName(settings.prompt), durationMs: Math.round(durationSec * 1000),
      meta: { model: getVideoModel(job.modelId)?.displayName ?? job.modelId, prompt: settings.prompt, videoJobId: job.id },
    });
    if (!saved.url) throw new Error("the clip couldn't be stored");

    const { count } = await prisma.videoJob.updateMany({
      where: claim,
      data: { status: "done", finishedAt: new Date(), outputUrl: saved.url, outputAssetId: saved.assetId, inLibrary: !!saved.assetId, resultUrl: null, errorCode: null, errorMessage: null },
    });
    if (count === 0) {
      logger.warn("video-studio", `job ${jobId} was finished by another worker`);
      return;
    }
    if (job.generationId) await markGenerationStatus(job.generationId, "completed");
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  const { startQueued } = await import("@/lib/video-studio/jobs");
  await startQueued(job.userId);
}

let queue: RenderQueue<FinishPayload> | null = null;
/** Created on first use, not at import: importing must not start a worker in tests. */
export function getVideoFinishQueue(): RenderQueue<FinishPayload> {
  return (queue ??= createRenderQueue<FinishPayload>("video-studio-finish", finishVideoJob));
}
