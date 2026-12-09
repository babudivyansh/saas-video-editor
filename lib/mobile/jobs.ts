import type { Job, JobType } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { EDITOR_AI_JOB_STALE_MS } from "@/lib/editor/ai-jobs";
import { STALE_TOOL_JOB_MINUTES } from "@/lib/reconcile-tool-jobs";
import { resignMediaUrl } from "@/lib/signed-media";

// /api/mobile/v1/jobs/:id — every job read from the database, never from a
// route's in-memory Map, so the answer is right after a restart:
//   gen_<id>  an AI tool job's Generation row (status, progress, result)
//   run_<id>  an AutoClip run: its Project (and clip count)
//   exp_<id>  an editor export: its Project (and the rendered video)

const TOOL_TYPES: Record<string, JobType> = {
  "image-generator": "ai-image",
  voiceover: "voiceover",
  "enhance-speech": "enhance-speech",
  "vocal-remover": "vocal-remover",
  "voice-changer": "voice-changer",
  "background-remover": "background-remover",
  "face-swap": "face-swap",
  "subtitle-remover": "subtitle-remover",
  "photo-edit": "photo-edit",
};

/** Where the web route keeps a tool job (its in-memory id), so POST /jobs/:id/cancel can reach it. */
export const webJobKey = (generationId: string) => `mobile:webjob:${generationId}`;

export const jobIdFor = { generation: (id: string) => `gen_${id}`, run: (id: string) => `run_${id}`, export: (id: string) => `exp_${id}`, editorAi: (id: string) => `edt_${id}` };

/** The web tool route a Generation's toolSlug belongs to (for cancelling). */
export const toolSlugOf = (type: JobType) => Object.entries(TOOL_TYPES).find(([, t]) => t === type)?.[0] ?? null;

export function parseJobId(jobId: string): { kind: "gen" | "run" | "exp" | "edt"; id: string } | null {
  const m = /^(gen|run|exp|edt)_(.+)$/.exec(jobId);
  return m ? { kind: m[1] as "gen" | "run" | "exp" | "edt", id: m[2]! } : null;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Statuses an app can read: v2 apps know "cancelled" and "expired"; older ones see "failed". */
export type ReadJobOptions = { statusesV2?: boolean };

const RESTART_MESSAGE = "server restart";

export async function readJob(userId: string, jobId: string, o: ReadJobOptions = {}): Promise<Job | null> {
  const ref = parseJobId(jobId);
  if (!ref) return null;

  if (ref.kind === "edt") return readEditorAiJob(userId, jobId, ref.id, o);

  if (ref.kind === "gen") {
    const g = await prisma.generation.findFirst({
      where: { id: ref.id, userId },
      select: { toolSlug: true, status: true, progress: true, errorMessage: true, createdAt: true, cancelledAt: true, result: true, resultAssetId: true },
    });
    const type = g && TOOL_TYPES[g.toolSlug];
    if (!g || !type) return null;
    const done = g.status === "completed";
    const cancelled = !done && (g.status === "cancelled" || g.cancelledAt != null);
    // Still "pending" past the longest a tool job can run: the server lost it
    // (restart); the boot reconciler fails and refunds it.
    const stale = g.status === "pending" && !cancelled && Date.now() - g.createdAt.getTime() > STALE_TOOL_JOB_MINUTES * 60 * 1000;
    const expired = stale || (g.status === "failed" && (g.errorMessage ?? "").includes(RESTART_MESSAGE));
    const failed = !cancelled && !expired && (g.status === "failed" || g.status === "refunded");
    const result = (g.result ?? null) as { url?: string } | null;
    const status = done ? "done" : cancelled ? "cancelled" : expired ? "expired" : failed ? "failed" : g.progress > 5 ? "running" : "queued";
    return {
      id: jobId,
      type,
      status: !o.statusesV2 && (status === "cancelled" || status === "expired") ? "failed" : status,
      progress: done ? 100 : clamp(g.progress),
      stage: null,
      error: cancelled
        ? "Cancelled. Your credits were refunded."
        : expired
          ? "This stopped before it finished. Your credits are refunded."
          : failed
            ? (g.errorMessage ?? "This didn't work. Your credits were refunded.")
            : null,
      createdAt: g.createdAt.toISOString(),
      result: done ? { assetId: g.resultAssetId, url: await resignMediaUrl(result?.url ?? null), projectId: null, clipCount: null } : null,
    };
  }

  const p = await prisma.project.findFirst({
    where: { id: ref.id, userId, productType: ref.kind === "run" ? "auto-clip" : "editor" },
    select: { status: true, progress: true, failureReason: true, createdAt: true, updatedAt: true, videoUrl: true },
  });
  if (!p) return null;
  const done = p.status === "completed";
  const failed = p.status === "failed";
  const running = p.status === "analyzing" || p.status === "rendering";
  const clipCount = ref.kind === "run" && done ? await prisma.clip.count({ where: { projectId: ref.id, status: "ready" } }) : null;
  return {
    id: jobId,
    type: ref.kind === "run" ? "autoclip" : "export",
    status: done ? "done" : failed ? "failed" : running ? "running" : "queued",
    progress: done ? 100 : clamp(p.progress),
    stage: running ? (p.status as "analyzing" | "rendering") : null,
    error: failed ? (p.failureReason ?? "This didn't work. Anything you were charged has been refunded.") : null,
    createdAt: (ref.kind === "run" ? p.createdAt : p.updatedAt).toISOString(),
    result: done
      ? { assetId: null, url: ref.kind === "exp" ? await resignMediaUrl(p.videoUrl) : null, projectId: ref.id, clipCount }
      : null,
  };
}

/** The free utilities run through the same job runner (TOOL-T6, lib/mobile/utilities.ts). */
const UTILITY_SLUGS = ["video-compressor", "mp3-converter", "audio-balancer"] as const;

/**
 * An editor clip tool's job (EDIT-T2): its Generation row, written by
 * lib/editor/ai-jobs.ts. A row stuck "pending" past EDITOR_AI_JOB_STALE_MS
 * lost its worker; the web's own job poll refunds it, so here it's "expired".
 */
async function readEditorAiJob(userId: string, jobId: string, id: string, o: ReadJobOptions): Promise<Job | null> {
  const g = await prisma.generation.findFirst({
    where: { id, userId, toolSlug: { in: ["clip-dub", "subtitle-remover", ...UTILITY_SLUGS] } },
    select: { toolSlug: true, status: true, progress: true, errorMessage: true, createdAt: true, result: true, resultAssetId: true },
  });
  if (!g) return null;
  const done = g.status === "completed";
  const expired = g.status === "pending" && Date.now() - g.createdAt.getTime() > EDITOR_AI_JOB_STALE_MS;
  const failed = !done && !expired && g.status !== "pending";
  const extra = (g.result ?? {}) as { srcInOffset?: unknown; label?: unknown };
  const status = done ? "done" : expired ? (o.statusesV2 ? "expired" : "failed") : failed ? "failed" : g.progress > 5 ? "running" : "queued";
  return {
    id: jobId,
    type: (UTILITY_SLUGS as readonly string[]).includes(g.toolSlug) ? "utility" : "editor-ai",
    status,
    progress: done ? 100 : clamp(g.progress),
    stage: null,
    error: expired ? "This stopped before it finished. Your credits are refunded." : failed ? (g.errorMessage ?? "This didn't work. Your credits were refunded.") : null,
    createdAt: g.createdAt.toISOString(),
    result: done
      ? {
          assetId: g.resultAssetId,
          url: null,
          projectId: null,
          clipCount: null,
          srcInOffset: typeof extra.srcInOffset === "number" ? extra.srcInOffset : null,
          label: typeof extra.label === "string" ? extra.label : null,
        }
      : null,
  };
}
