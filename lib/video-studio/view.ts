import type { Asset, VideoJob } from "@prisma/client";
import { resignMediaUrl } from "@/lib/signed-media";
import { getAssetReadUrl } from "@/utils/s3-upload";
import type { ClipSettings } from "@/lib/video-studio/settings";

// What the browser gets for a clip: our own signed links, and words written for
// the user. Provider links, error text and dollar costs stay on the server.

export type ClipStage = "waiting" | "creating" | "saving" | "done" | "failed" | "cancelled" | "withheld";

export interface ClipView {
  id: string;
  batchId: string;
  stage: ClipStage;
  kind: string;
  settings: ClipSettings;
  seconds: number;
  credits: number;
  createdAt: string;
  url: string | null;
  thumbnailUrl: string | null;
  assetId: string | null;
  /** Storage was full: the clip is only here, not in Assets. */
  storageFull: boolean;
  message: string | null;
  draft: { expiresAt: string | null } | null;
  /** Its last picture can start another clip. */
  hasLastFrame: boolean;
}

const STAGE: Record<string, ClipStage> = { reserved: "waiting", queued: "waiting", submitting: "creating", submitted: "creating", saving: "saving", done: "done", failed: "failed", cancelled: "cancelled", withheld: "withheld" };

export type VideoJobWithAsset = VideoJob & { outputAsset?: Pick<Asset, "thumbnailS3Key" | "archivedAt"> | null };
export const WITH_ASSET = { outputAsset: { select: { thumbnailS3Key: true, archivedAt: true } } } as const;

export async function clipView(job: VideoJobWithAsset, now = new Date()): Promise<ClipView> {
  const done = job.status === "done";
  const canFinish = done && job.kind !== "finish" && job.draftId && (!job.draftExpiresAt || job.draftExpiresAt > now);
  return {
    id: job.id, batchId: job.batchId, stage: STAGE[job.status] ?? "failed", kind: job.kind,
    settings: job.settings as unknown as ClipSettings, seconds: job.seconds, credits: job.creditsCost,
    createdAt: job.createdAt.toISOString(),
    url: done && job.outputUrl ? await resignMediaUrl(job.outputUrl) : null,
    thumbnailUrl: done && job.outputAsset?.thumbnailS3Key ? await getAssetReadUrl(job.outputAsset.thumbnailS3Key) : null,
    assetId: done ? job.outputAssetId : null,
    storageFull: done && !job.inLibrary,
    message: job.errorMessage,
    draft: canFinish ? { expiresAt: job.draftExpiresAt?.toISOString() ?? null } : null,
    hasLastFrame: done && !!job.lastFrameKey,
  };
}
