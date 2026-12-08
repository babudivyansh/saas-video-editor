// Posting a finished Auto Edit (PRD Phase 4: "auto-post via Social Tracker").
// The result video becomes a library asset only when it's posted (not on every
// edit), linked back to its project through Asset.sourceProjectId — which is
// also how ranking.ts finds the reach of each template's posts. The post itself
// goes through Social Tracker's own createPosts, so limits, duplicates,
// scheduling and YouTube's auto-publish all behave exactly as in the composer.

import { prisma } from "@/lib/prisma";
import { parseS3Url } from "@/lib/s3-url";
import { saveToolResult } from "@/lib/tool-results";
import { copyS3Object, s3KeyToPublicUrl } from "@/utils/s3-upload";
import { patchAutoEditMeta, readAutoEditMeta } from "./meta";

export class PostAssetError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * The library asset of the edit's CURRENT video: reused while the video is the
 * same, made again after a tweak (a tweak renders to a new file).
 */
export async function ensurePostAsset(userId: string, projectId: string): Promise<string> {
  const p = await prisma.project.findFirst({
    where: { id: projectId, userId, productType: "editor" },
    select: { title: true, status: true, videoUrl: true, subtitlesStyle: true },
  });
  const meta = p ? readAutoEditMeta(p.subtitlesStyle) : null;
  if (!p || !meta) throw new PostAssetError(404, "This Autopilot edit wasn't found.");
  if (p.status !== "completed" || !p.videoUrl) throw new PostAssetError(409, "Wait for the edit to finish first.");

  if (meta.postAssetId && meta.postAssetUrl === p.videoUrl) {
    const still = await prisma.asset.findFirst({ where: { id: meta.postAssetId, userId, archivedAt: null }, select: { id: true } });
    if (still) return still.id;
  }

  const long = meta.options.format === "long";
  // The library gets its OWN copy: deleting the asset later must never delete
  // the edit's video (the result page and "Open in editor" still play it).
  const from = parseS3Url(p.videoUrl)?.key;
  if (!from) throw new PostAssetError(409, "This edit's video can't be posted. Re-run the edit, then try again.");
  const key = `tool-results/${userId}/auto-edit-${projectId}-${Date.now()}.mp4`;
  await copyS3Object(from, key);
  const saved = await saveToolResult({
    userId,
    toolSlug: "auto-edit",
    source: { s3Url: s3KeyToPublicUrl(key) },
    mimeType: "video/mp4",
    name: `${(p.title || "Autopilot edit").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) || "Autopilot edit"}.mp4`,
    durationMs: Math.round((meta.outSec ?? 0) * 1000) || undefined,
    meta: { from: "auto-edit", projectId },
  });
  if (!saved.assetId) throw new PostAssetError(409, "Your library is full. Free up space in Assets, then post again.");
  // Posting needs the shape (YouTube Shorts are vertical and ≤ 3 min), and the
  // reach ranking needs the project this video came from.
  await prisma.asset.update({
    where: { id: saved.assetId },
    data: { width: long ? 1920 : 1080, height: long ? 1080 : 1920, sourceProjectId: projectId, status: "ready" },
  });
  await patchAutoEditMeta(projectId, { postAssetId: saved.assetId, postAssetUrl: p.videoUrl });
  return saved.assetId;
}
