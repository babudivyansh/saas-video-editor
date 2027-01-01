import { createHash } from "crypto";
import type { Asset, Prisma, VideoJob, VideoStudioProject } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { resignMediaUrl } from "@/lib/signed-media";
import { ACTIVE_STATUSES } from "@/lib/video-studio/status";
import { clipView, WITH_ASSET, type ClipView, type VideoJobWithAsset } from "@/lib/video-studio/view";
import type { LongSettings, Scene } from "@/lib/video-studio/project";
import type { NewsText } from "@/lib/video-studio/news";
import { newsTextOf, readyTrack, storedNews } from "@/lib/video-studio/news-voice";

// A long video's row holds its settings and scene list. What has been made for
// each scene is read from its VideoJobs, never copied onto the row, so a clip
// that finishes while the list is being edited can't be lost.

export type ProjectStage = "draft" | "making" | "ready" | "joining" | "done" | "failed";

export interface SceneView extends Scene {
  /** What the scene shows now: its newest finished clip. */
  clip: ClipView | null;
  /** A clip being made for it. */
  active: ClipView | null;
  /** Why its newest try didn't work, when there is nothing newer. */
  problem: string | null;
  asset: { id: string; name: string; kind: string; url: string } | null;
}

export interface ProjectView {
  id: string;
  type: string;
  title: string;
  targetSeconds: number;
  settings: LongSettings;
  scenes: SceneView[];
  stage: ProjectStage;
  /** Scenes changed after the video was joined. */
  outdated: boolean;
  result: { url: string; assetId: string | null } | null;
  message: string | null;
  createdAt: string;
  /** What a news video says, with what its voice and approval cover. */
  news: (NewsText & { sensitive: boolean; approved: boolean; voiceReady: boolean }) | null;
}

export const scenesOf = (p: VideoStudioProject) => p.scenes as unknown as Scene[];
export const settingsOf = (p: VideoStudioProject) => p.settings as unknown as LongSettings;

export const findProject = (userId: string, id: string) => prisma.videoStudioProject.findFirst({ where: { id, userId, hiddenAt: null } });

/** Every clip made for these scenes, newest first. */
export const projectJobs = (projectId: string) => prisma.videoJob.findMany({ where: { projectId }, include: WITH_ASSET, orderBy: [{ createdAt: "desc" }, { position: "desc" }] });

const usable = (j: VideoJobWithAsset) => j.status === "done" && !!j.outputUrl && !(j.inLibrary && (!j.outputAsset || j.outputAsset.archivedAt));

/** The clip a scene uses: its newest finished one that still exists and is long enough. */
export function sceneJob<J extends VideoJobWithAsset>(jobs: readonly J[], scene: Pick<Scene, "id" | "seconds">): J | null {
  return jobs.find((j) => j.sceneId === scene.id && j.seconds >= scene.seconds && usable(j)) ?? null;
}

const OWN = { id: true, name: true, kind: true, s3Key: true, mimeType: true, moderationStatus: true } as const;
export type OwnMedia = Pick<Asset, keyof typeof OWN>;

/** The user's own photos and clips used in scenes, without any that are gone or blocked. */
export async function ownMedia(userId: string, scenes: readonly Scene[]): Promise<Map<string, OwnMedia>> {
  const ids = scenes.flatMap((s) => (s.assetId ? [s.assetId] : []));
  if (!ids.length) return new Map();
  const rows = await prisma.asset.findMany({ where: { id: { in: ids }, userId, archivedAt: null, kind: { in: ["image", "video"] }, NOT: { moderationStatus: "flagged" } }, select: OWN });
  return new Map(rows.map((a) => [a.id, a]));
}

/** What a join was made from. A different key means the video is out of date. */
export function joinKeyOf(p: VideoStudioProject, scenes: readonly Scene[], jobs: readonly VideoJobWithAsset[]): string | null {
  const parts: unknown[] = [];
  for (const s of scenes) {
    const media = s.assetId ?? (s.plain ? `card:${s.prompt}` : sceneJob(jobs, s)?.id);
    if (!media) return null;
    parts.push({ media, seconds: s.seconds });
  }
  if (!parts.length) return null;
  if (p.type === "news") {
    // A news video also needs an approved script and the voice that reads it.
    const track = readyTrack(p), n = newsTextOf(p);
    if (!track || !p.approvedAt) return null;
    parts.push({ voice: track.key, headline: n.headline, source: n.source });
  }
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

export function projectStage(p: VideoStudioProject, jobs: readonly VideoJob[], joinKey: string | null): ProjectStage {
  if (p.status === "joining") return "joining";
  if (jobs.some((j) => ACTIVE_STATUSES.includes(j.status))) return "making";
  if (p.status === "done" && p.resultUrl && p.joinKey === joinKey) return "done";
  if (p.status === "failed") return "failed";
  return joinKey ? "ready" : "draft";
}

export async function projectView(p: VideoStudioProject): Promise<ProjectView> {
  const scenes = scenesOf(p);
  const settings = settingsOf(p);
  const [jobs, media] = await Promise.all([projectJobs(p.id), ownMedia(p.userId, scenes)]);
  const joinKey = joinKeyOf(p, scenes, jobs);
  const views = await Promise.all(scenes.map(async (s): Promise<SceneView> => {
    const own = jobs.filter((j) => j.sceneId === s.id);
    const active = own.find((j) => ACTIVE_STATUSES.includes(j.status));
    const chosen = sceneJob(jobs, s);
    const asset = s.assetId ? media.get(s.assetId) : undefined;
    const newest = own[0];
    return {
      ...s,
      clip: chosen ? await clipView(chosen) : null,
      active: active ? await clipView(active) : null,
      problem: s.plain ? null : s.assetId && !asset ? "This photo or clip is no longer in your Assets." : !active && newest && newest.status !== "done" ? newest.errorMessage : null,
      asset: asset ? { id: asset.id, name: asset.name, kind: asset.kind, url: await getAssetReadUrl(asset.s3Key) } : null,
    };
  }));
  const one = settings.way === "continuous" ? sceneJob(jobs, scenes[0]) : null;
  const url = await resignMediaUrl(one ? one.outputUrl : p.resultUrl);
  const stage = projectStage(p, jobs, joinKey);
  return {
    id: p.id, type: p.type, title: p.title, targetSeconds: p.targetSeconds, settings, scenes: views,
    // One continuous shot has nothing to join: the clip is the video.
    stage: one && stage === "ready" ? "done" : stage,
    outdated: !one && !!p.resultUrl && p.joinKey !== joinKey,
    result: url ? { url, assetId: one ? one.outputAssetId : p.resultAssetId } : null,
    message: p.errorMessage, createdAt: p.createdAt.toISOString(),
    news: p.type === "news" ? { ...newsTextOf(p), sensitive: storedNews(p).sensitive, approved: !!p.approvedAt, voiceReady: !!readyTrack(p) } : null,
  };
}

// ── Joining ──────────────────────────────────────────────────────────────────

const JOIN_LEASE_MS = 15 * 60_000;
const MAX_JOINS = 3;
const JOIN_FAILED = "The scenes weren't joined. Nothing was charged for it. Try again.";

/** Start joining. False when it is already being joined. */
export async function startJoin(p: VideoStudioProject): Promise<boolean> {
  const { count } = await prisma.videoStudioProject.updateMany({
    where: { id: p.id, status: { not: "joining" } },
    data: { status: "joining", joinAttempts: 1, joinClaimedAt: new Date(), errorMessage: null },
  });
  if (count) await enqueueJoin(p.id, 1);
  return count > 0;
}

async function enqueueJoin(projectId: string, attempt: number): Promise<void> {
  const { getVideoJoinQueue } = await import("@/lib/video-studio/join");
  // A lost enqueue is recovered by the sweep when the lease runs out.
  await getVideoJoinQueue().enqueue(`${projectId}-${Date.now()}-${attempt}`, { projectId, attempt }).catch((e) => logger.warn("video-studio", `queueing the join of ${projectId} failed`, e));
}

/** Hand joins that died with their server to another worker, or give up. */
export async function sweepJoins(now = new Date()): Promise<number> {
  const stuck = await prisma.videoStudioProject.findMany({ where: { status: "joining", joinClaimedAt: { lt: new Date(now.getTime() - JOIN_LEASE_MS) } }, take: 20 });
  for (const p of stuck) {
    const claim: Prisma.VideoStudioProjectWhereInput = { id: p.id, status: "joining", joinAttempts: p.joinAttempts };
    if (p.joinAttempts >= MAX_JOINS) {
      await prisma.videoStudioProject.updateMany({ where: claim, data: { status: "failed", errorMessage: JOIN_FAILED } });
      continue;
    }
    const { count } = await prisma.videoStudioProject.updateMany({ where: claim, data: { joinAttempts: p.joinAttempts + 1, joinClaimedAt: now } });
    if (count) await enqueueJoin(p.id, p.joinAttempts + 1);
  }
  return stuck.length;
}

/** A join that hit an error: try again at once, then tell the user. */
export async function joinFailed(projectId: string, attempt: number): Promise<void> {
  const claim: Prisma.VideoStudioProjectWhereInput = { id: projectId, status: "joining", joinAttempts: attempt };
  if (attempt >= MAX_JOINS) {
    await prisma.videoStudioProject.updateMany({ where: claim, data: { status: "failed", errorMessage: JOIN_FAILED } });
    return;
  }
  const { count } = await prisma.videoStudioProject.updateMany({ where: claim, data: { joinAttempts: attempt + 1, joinClaimedAt: new Date() } });
  if (count) await enqueueJoin(projectId, attempt + 1);
}
