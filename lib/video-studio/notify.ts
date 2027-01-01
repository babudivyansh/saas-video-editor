import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { notify } from "@/lib/notify";
import { ACTIVE_STATUSES } from "@/lib/video-studio/status";

// One bell notification per Generate click, and only for someone who has left
// the page: the page polls while it's open, and each poll marks them present.

const WATCH_SECONDS = 30;
const watchKey = (userId: string) => `video-studio:watching:${userId}`;

export async function markWatching(userId: string): Promise<void> {
  await redis.set(watchKey(userId), "1", "EX", WATCH_SECONDS).catch(() => {});
}

/** Call after a clip ends. Says nothing until the whole batch has. */
export async function notifyBatchEnd(job: { userId: string; batchId: string; projectId?: string | null }): Promise<void> {
  const batch = await prisma.videoJob.findMany({ where: { userId: job.userId, batchId: job.batchId }, select: { status: true } });
  if (batch.some((j) => ACTIVE_STATUSES.includes(j.status))) return;
  if (await redis.get(watchKey(job.userId)).catch(() => null)) return;
  // Two clips can end together; only one of them sends.
  if (!(await redis.setNx(`video-studio:told:${job.userId}:${job.batchId}`, "1", 86_400))) return;
  const ready = batch.filter((j) => j.status === "done").length;
  const failed = batch.filter((j) => j.status === "failed" || j.status === "withheld").length;
  if (!ready && !failed) return;
  const isNews = !!job.projectId && (await prisma.videoStudioProject.findUnique({ where: { id: job.projectId }, select: { type: true } }))?.type === "news";
  const href = job.projectId ? `/dashboard/tools/video-studio?${isNews ? "news" : "video"}=${job.projectId}` : "/dashboard/tools/video-studio";
  await notify(ready
    ? { userId: job.userId, type: "video_studio_ready", title: job.projectId ? `${ready} ${ready === 1 ? "scene is" : "scenes are"} ready` : ready === 1 ? "Your AI video is ready" : `${ready} AI videos are ready`, body: failed ? `${failed} didn't work, and those credits are back.` : job.projectId ? `Open your ${isNews ? "news" : "long"} video to see them.` : "Saved to your Assets.", href }
    : { userId: job.userId, type: "video_studio_failed", title: "Your AI video didn't work", body: "Your credits are back.", href });
}
