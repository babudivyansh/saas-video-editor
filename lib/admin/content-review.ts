import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { resignMediaUrl } from "@/lib/signed-media";
import { toByteCount } from "@/lib/asset-serialize";
import { deleteContent } from "@/lib/admin/content";
import { clipDeleteBlocker, deleteClipAndMedia } from "@/lib/clip-delete";

// Admin content review — every video/image a user puts on the platform, so an
// admin can actually WATCH it and approve or remove it. Two sources:
//   • uploads: library Assets the user brought in (upload, URL import, editor
//     exports…). Stock is excluded (not user content), and AutoClip renders
//     are excluded because the clip itself is reviewed below.
//   • clips:   every ready AutoClip clip.
// Plus "reported": AI results people reported from the app (ContentReport,
// SEC-T3) — uploads, clips and Assistant replies. Approving or removing an
// item resolves its open reports.
// The automated scan (lib/asset-moderation.ts) only ever flags uploads; its
// "flagged" rows sort into their own tab and are hidden from the owner until
// an admin approves them. Review is after publication — nothing waits on it.

export type ReviewKind = "asset" | "clip" | "reply";
export type ReviewFilter = "flagged" | "pending" | "reviewed" | "reported";

/** Open reports on one item, for the reviewer. */
export interface ItemReports {
  count: number;
  reasons: string[];
  notes: string[];
  lastAt: string;
}

type OpenReports = ItemReports & { excerpt: string | null; userId: string };

export interface ReviewItem {
  id: string;
  kind: ReviewKind;
  mediaKind: "video" | "image" | "text";
  title: string;
  detail: string;
  thumbnailUrl: string | null;
  moderationStatus: string | null;
  labels: Array<{ name: string; confidence: number }>;
  sizeBytes: number | null;
  durationSec: number | null;
  createdAt: string;
  reviewedAt: string | null;
  owner: { id: string; email: string };
  /** Set on the "reported" queue. */
  reports?: ItemReports;
}

const USER_UPLOAD_SOURCES_EXCLUDED = ["stock", "autoclip"];

/** Ids with open reports, oldest report first, and what was said about each. */
async function openReports(kind: ReviewKind): Promise<Map<string, OpenReports>> {
  const rows = await prisma.contentReport.findMany({
    where: { targetKind: kind, resolvedAt: null },
    orderBy: { createdAt: "asc" },
    select: { targetId: true, reason: true, note: true, excerpt: true, userId: true, createdAt: true },
    take: 2000,
  });
  const by = new Map<string, OpenReports>();
  for (const r of rows) {
    const cur = by.get(r.targetId) ?? { count: 0, reasons: [], notes: [], lastAt: r.createdAt.toISOString(), excerpt: null, userId: r.userId };
    cur.count += 1;
    if (!cur.reasons.includes(r.reason)) cur.reasons.push(r.reason);
    if (r.note) cur.notes.push(r.note);
    cur.lastAt = r.createdAt.toISOString();
    cur.excerpt = r.excerpt ?? cur.excerpt;
    by.set(r.targetId, cur);
  }
  return by;
}

async function countOpen(kind: ReviewKind): Promise<number> {
  const groups = await prisma.contentReport.groupBy({ by: ["targetId"], where: { targetKind: kind, resolvedAt: null } });
  return groups.length;
}

/** Closes every open report on an item once an admin has acted on it. */
async function resolveReports(kind: ReviewKind, id: string, adminId: string) {
  await prisma.contentReport.updateMany({ where: { targetKind: kind, targetId: id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: adminId } });
}

function assetWhere(filter: Exclude<ReviewFilter, "reported">): Prisma.AssetWhereInput {
  if (filter === "flagged") return { moderationStatus: "flagged" };
  return {
    kind: { in: ["video", "image"] },
    sourceFeature: { notIn: USER_UPLOAD_SOURCES_EXCLUDED },
    archivedAt: null,
    status: "ready",
    moderationStatus: { not: "flagged" },
    adminReviewedAt: filter === "pending" ? null : { not: null },
  };
}

function clipWhere(filter: Exclude<ReviewFilter, "flagged" | "reported">): Prisma.ClipWhereInput {
  return { status: "ready", videoUrl: { not: null }, adminReviewedAt: filter === "pending" ? null : { not: null } };
}

function readLabels(json: unknown): ReviewItem["labels"] {
  const labels = (json as { labels?: unknown } | null)?.labels;
  if (!Array.isArray(labels)) return [];
  return labels
    .filter((l): l is { name: string; confidence: number } => typeof l?.name === "string" && typeof l?.confidence === "number")
    .sort((a, b) => b.confidence - a.confidence);
}

export interface ReviewCounts {
  flagged: number;
  pendingAssets: number;
  pendingClips: number;
  reportedAssets: number;
  reportedClips: number;
  reportedReplies: number;
}

export async function reviewCounts(): Promise<ReviewCounts> {
  const [flagged, pendingAssets, pendingClips, reportedAssets, reportedClips, reportedReplies] = await Promise.all([
    prisma.asset.count({ where: assetWhere("flagged") }),
    prisma.asset.count({ where: assetWhere("pending") }),
    prisma.clip.count({ where: clipWhere("pending") }),
    countOpen("asset"),
    countOpen("clip"),
    countOpen("reply"),
  ]);
  return { flagged, pendingAssets, pendingClips, reportedAssets, reportedClips, reportedReplies };
}

export async function listReviewQueue(q: {
  kind: ReviewKind;
  filter: ReviewFilter;
  cursor?: string;
  limit?: number;
}): Promise<{ items: ReviewItem[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(q.limit ?? 24, 1), 60);
  if (q.filter === "reported") return listReported(q.kind, limit, q.cursor);
  // Oldest unreviewed first so the queue drains in order; reviewed = newest first.
  const order = q.filter === "reviewed" ? ("desc" as const) : ("asc" as const);
  const page = { take: limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}) };

  let items: ReviewItem[];
  const filter = q.filter;
  if (q.kind === "reply") return { items: [], nextCursor: null };
  if (q.kind === "asset" || filter === "flagged") {
    const rows = await prisma.asset.findMany({
      where: assetWhere(filter),
      orderBy: [{ createdAt: filter === "flagged" ? "desc" : order }, { id: "asc" }],
      select: {
        id: true, name: true, kind: true, mimeType: true, size: true, duration: true, sourceFeature: true,
        thumbnailS3Key: true, moderationStatus: true, moderationLabels: true, createdAt: true, adminReviewedAt: true,
        user: { select: { id: true, email: true } },
      },
      ...page,
    });
    items = await Promise.all(
      rows.map(async (a) => ({
        id: a.id,
        kind: "asset" as const,
        mediaKind: a.kind === "image" ? ("image" as const) : ("video" as const),
        title: a.name,
        detail: `${a.sourceFeature} · ${a.mimeType}`,
        thumbnailUrl: a.thumbnailS3Key ? await getAssetReadUrl(a.thumbnailS3Key).catch(() => null) : null,
        moderationStatus: a.moderationStatus,
        labels: readLabels(a.moderationLabels),
        sizeBytes: toByteCount(a.size),
        durationSec: a.duration ?? null,
        createdAt: a.createdAt.toISOString(),
        reviewedAt: a.adminReviewedAt?.toISOString() ?? null,
        owner: a.user,
      })),
    );
  } else {
    const rows = await prisma.clip.findMany({
      where: clipWhere(filter),
      orderBy: [{ createdAt: order }, { id: "asc" }],
      select: {
        id: true, title: true, thumbnailUrl: true, durationSec: true, aspectRatio: true, createdAt: true, adminReviewedAt: true,
        project: { select: { id: true, title: true, user: { select: { id: true, email: true } } } },
      },
      ...page,
    });
    items = await Promise.all(
      rows.map(async (c) => ({
        id: c.id,
        kind: "clip" as const,
        mediaKind: "video" as const,
        title: c.title || "(untitled clip)",
        detail: `AutoClip · ${c.aspectRatio} · ${c.project.title || "untitled project"}`,
        thumbnailUrl: await resignMediaUrl(c.thumbnailUrl),
        moderationStatus: null,
        labels: [],
        sizeBytes: null,
        durationSec: c.durationSec,
        createdAt: c.createdAt.toISOString(),
        reviewedAt: c.adminReviewedAt?.toISOString() ?? null,
        owner: c.project.user,
      })),
    );
  }

  const hasMore = items.length > limit;
  if (hasMore) items = items.slice(0, limit);
  return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
}

const publicReports = ({ count, reasons, notes, lastAt }: OpenReports): ItemReports => ({ count, reasons, notes, lastAt });

/** The "reported" queue: items with open reports, oldest report first. */
async function listReported(kind: ReviewKind, limit: number, cursor?: string): Promise<{ items: ReviewItem[]; nextCursor: string | null }> {
  const open = await openReports(kind);
  const ids = [...open.keys()];
  const start = cursor ? ids.indexOf(cursor) + 1 : 0;
  const pageIds = ids.slice(start, start + limit);
  const nextCursor = start + limit < ids.length ? (pageIds[pageIds.length - 1] ?? null) : null;
  const byId = new Map<string, ReviewItem>();

  if (kind === "reply") {
    const owners = await prisma.user.findMany({ where: { id: { in: [...new Set(pageIds.map((id) => open.get(id)!.userId))] } }, select: { id: true, email: true } });
    const ownerOf = new Map(owners.map((u) => [u.id, u]));
    const live = new Set((await prisma.assistantMessage.findMany({ where: { id: { in: pageIds } }, select: { id: true } })).map((m) => m.id));
    for (const id of pageIds) {
      const r = open.get(id)!;
      byId.set(id, {
        id,
        kind: "reply",
        mediaKind: "text",
        title: (r.excerpt ?? "(reply text not kept)").slice(0, 2000),
        detail: live.has(id) ? "Assistant reply" : "Assistant reply · since deleted by the user",
        thumbnailUrl: null,
        moderationStatus: null,
        labels: [],
        sizeBytes: null,
        durationSec: null,
        createdAt: r.lastAt,
        reviewedAt: null,
        owner: ownerOf.get(r.userId) ?? { id: r.userId, email: "(deleted user)" },
        reports: publicReports(r),
      });
    }
  } else if (kind === "asset") {
    const rows = await prisma.asset.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true, name: true, kind: true, mimeType: true, size: true, duration: true, sourceFeature: true,
        thumbnailS3Key: true, moderationStatus: true, moderationLabels: true, createdAt: true, adminReviewedAt: true,
        user: { select: { id: true, email: true } },
      },
    });
    for (const a of rows) {
      byId.set(a.id, {
        id: a.id,
        kind: "asset",
        mediaKind: a.kind === "image" ? "image" : "video",
        title: a.name,
        detail: `${a.sourceFeature} · ${a.mimeType}`,
        thumbnailUrl: a.thumbnailS3Key ? await getAssetReadUrl(a.thumbnailS3Key).catch(() => null) : null,
        moderationStatus: a.moderationStatus,
        labels: readLabels(a.moderationLabels),
        sizeBytes: toByteCount(a.size),
        durationSec: a.duration ?? null,
        createdAt: a.createdAt.toISOString(),
        // A reported item is open again even if an admin watched it before.
        reviewedAt: null,
        owner: a.user,
        reports: publicReports(open.get(a.id)!),
      });
    }
  } else {
    const rows = await prisma.clip.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true, title: true, thumbnailUrl: true, durationSec: true, aspectRatio: true, createdAt: true,
        project: { select: { title: true, user: { select: { id: true, email: true } } } },
      },
    });
    for (const c of rows) {
      byId.set(c.id, {
        id: c.id,
        kind: "clip",
        mediaKind: "video",
        title: c.title || "(untitled clip)",
        detail: `AutoClip · ${c.aspectRatio} · ${c.project.title || "untitled project"}`,
        thumbnailUrl: await resignMediaUrl(c.thumbnailUrl),
        moderationStatus: null,
        labels: [],
        sizeBytes: null,
        durationSec: c.durationSec,
        createdAt: c.createdAt.toISOString(),
        reviewedAt: null,
        owner: c.project.user,
        reports: publicReports(open.get(c.id)!),
      });
    }
  }

  // Reports on an upload or clip that no longer exists have nothing left to review.
  const gone = kind === "reply" ? [] : pageIds.filter((id) => !byId.has(id));
  if (gone.length) await prisma.contentReport.updateMany({ where: { targetKind: kind, targetId: { in: gone }, resolvedAt: null }, data: { resolvedAt: new Date() } });

  return { items: pageIds.flatMap((id) => byId.get(id) ?? []), nextCursor };
}

/** A short-lived URL to play the item, plus its owner (for the audit row). Null when it's gone. */
export async function reviewMedia(kind: ReviewKind, id: string): Promise<{ url: string; mimeType: string; ownerId: string } | null> {
  // An Assistant reply is text: the queue item carries it.
  if (kind === "reply") return null;
  if (kind === "asset") {
    const a = await prisma.asset.findUnique({ where: { id }, select: { s3Key: true, mimeType: true, userId: true } });
    if (!a) return null;
    return { url: await getAssetReadUrl(a.s3Key, 3600), mimeType: a.mimeType, ownerId: a.userId };
  }
  const c = await prisma.clip.findUnique({ where: { id }, select: { videoUrl: true, project: { select: { userId: true } } } });
  if (!c?.videoUrl) return null;
  // Clip.videoUrl is server-written (the render worker), so re-signing it is safe.
  const url = await resignMediaUrl(c.videoUrl);
  return url ? { url, mimeType: "video/mp4", ownerId: c.project.userId } : null;
}

export type ReviewOutcome =
  | { ok: true; ownerId: string; before: Record<string, unknown> }
  | { ok: false; status: 404 | 409; error: string };

export async function applyReview(kind: ReviewKind, id: string, action: "approve" | "remove", adminId: string): Promise<ReviewOutcome> {
  const outcome = await applyToItem(kind, id, action, adminId);
  if (outcome.ok) await resolveReports(kind, id, adminId);
  return outcome;
}

async function applyToItem(kind: ReviewKind, id: string, action: "approve" | "remove", adminId: string): Promise<ReviewOutcome> {
  if (kind === "reply") {
    // Approve = the report was wrong; remove = delete the reply from the user's chat.
    const report = await prisma.contentReport.findFirst({ where: { targetKind: "reply", targetId: id }, select: { userId: true, excerpt: true } });
    if (!report) return { ok: false, status: 404, error: "Report not found" };
    if (action === "remove") await prisma.assistantMessage.deleteMany({ where: { id, userId: report.userId } });
    return { ok: true, ownerId: report.userId, before: { excerpt: report.excerpt?.slice(0, 200) ?? null } };
  }
  if (kind === "asset") {
    const a = await prisma.asset.findUnique({ where: { id }, select: { userId: true, name: true, moderationStatus: true } });
    if (!a) return { ok: false, status: 404, error: "Upload not found" };
    if (action === "approve") {
      await prisma.asset.update({
        where: { id },
        // Approving a flagged upload also returns it to its owner's library.
        data: { adminReviewedAt: new Date(), adminReviewedById: adminId, ...(a.moderationStatus === "flagged" ? { moderationStatus: "clean" } : {}) },
      });
    } else {
      await deleteContent("asset", [id]);
    }
    return { ok: true, ownerId: a.userId, before: { name: a.name, moderationStatus: a.moderationStatus } };
  }

  const c = await prisma.clip.findUnique({
    where: { id },
    select: { id: true, title: true, status: true, videoUrl: true, thumbnailUrl: true, project: { select: { userId: true } } },
  });
  if (!c) return { ok: false, status: 404, error: "Clip not found" };
  if (action === "approve") {
    await prisma.clip.update({ where: { id }, data: { adminReviewedAt: new Date(), adminReviewedById: adminId } });
  } else {
    const blocker = await clipDeleteBlocker(c);
    if (blocker) return { ok: false, status: 409, error: blocker };
    await deleteClipAndMedia(c, c.project.userId);
  }
  return { ok: true, ownerId: c.project.userId, before: { title: c.title } };
}
