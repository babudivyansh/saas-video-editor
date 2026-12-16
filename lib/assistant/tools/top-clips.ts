import type { AssistantActionView } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { resignMediaUrl } from "@/lib/signed-media";

/** A project's strongest finished clips, or those of `clipIds` that are finished. Null when there are none. */
export async function topClips(userId: string, of: { projectId: string } | { clipIds: string[] }, take = 6): Promise<AssistantActionView["result"]> {
  const clips = await prisma.clip.findMany({
    where: { ...("projectId" in of ? { projectId: of.projectId } : { id: { in: of.clipIds } }), status: "ready", project: { userId } },
    orderBy: [{ score: { sort: "desc", nulls: "last" } }, { index: "asc" }],
    take,
    select: { id: true, index: true, title: true, score: true, durationSec: true, thumbnailUrl: true, project: { select: { id: true, title: true } } },
  });
  const first = clips[0]?.project;
  if (!first) return null;
  return {
    projectId: first.id,
    projectTitle: first.title,
    clips: await Promise.all(
      clips.filter((c) => c.project.id === first.id).map(async (c) => ({ id: c.id, title: c.title || `Clip ${c.index + 1}`, score: c.score, durationSec: c.durationSec, thumbnailUrl: await resignMediaUrl(c.thumbnailUrl) })),
    ),
  };
}
