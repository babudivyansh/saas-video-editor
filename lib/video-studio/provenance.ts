import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getVideoModel } from "@/lib/models/videoModels";
import { provenanceText } from "@/lib/video-studio/label";

/**
 * The AI record for a video made from these assets, or null if none of them
 * came from Video Studio. Editor and caption exports re-encode the file, which
 * drops its metadata, so they write this back.
 */
export async function provenanceForAssets(assetIds: string[]): Promise<string | null> {
  if (!assetIds.length) return null;
  try {
    const jobs = await prisma.videoJob.findMany({ where: { outputAssetId: { in: assetIds } }, select: { id: true, modelId: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 20 });
    if (!jobs.length) return null;
    return provenanceText({ clipIds: jobs.map((j) => j.id), models: [...new Set(jobs.map((j) => getVideoModel(j.modelId)?.displayName ?? j.modelId))], date: jobs[jobs.length - 1].createdAt });
  } catch (e) {
    // An export must not fail over its metadata; the label in the picture stays.
    logger.error("video-studio", "couldn't read the AI record for an export", e);
    return null;
  }
}
