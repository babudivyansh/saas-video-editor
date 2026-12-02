// The editor's AI video tools (editor Phase 7) share one shape: check the
// clip's asset, charge, do slow provider work in the background, save the
// output as a new Asset, and let the editor poll for it and swap the clip's
// assetId as one undo step.
//
// The job's record is its Generation row, not an in-memory Map like the tool
// pages use: production runs several Next processes, so the process that
// answers the poll is often not the one doing the work. The row carries
// status, progress, the result Asset (resultAssetId) and any extra result
// (Generation.result), and the poll route (app/api/editor/ai/jobs/[id]) reads
// it from the database.
//
// Charging follows app/api/editor/ai/voiceover: a replayed idempotency key is
// a 409 (the first request's job is already running or done; starting another
// would be free work), and every failure after the charge refunds it.

import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { chargeCredits, refundCredits, markGenerationStatus, updateGenerationProgress, type ChargeCreditsParams } from "@/lib/credits";
import { userMessage, rawErrorText } from "@/lib/user-facing-error";
import { getAssetReadUrl, uploadFileToS3, getPresignedUrl, deleteS3Object } from "@/utils/s3-upload";
import { runFFmpegArgs, getMediaDimensions, getMediaFps } from "@/utils/ffmpeg-render";
import { downloadFile } from "@/utils/download";
import { isAllowedStockHost } from "@/lib/stock-hosts";
import { saveToolResult, type ToolResultInput } from "@/lib/tool-results";

/** A pending job older than this has lost its worker (a restart); the poll refunds it. */
export const EDITOR_AI_JOB_STALE_MS = 60 * 60 * 1000;

export interface OwnedAsset {
  id: string;
  s3Key: string;
  kind: string;
  name: string;
  mimeType: string;
  duration: number | null;
}

/** The caller's own, live asset of one of `kinds`, or null. */
export async function loadOwnedAsset(userId: string, assetId: unknown, kinds: string[]): Promise<OwnedAsset | null> {
  if (typeof assetId !== "string" || !assetId) return null;
  const row = await prisma.asset.findFirst({
    where: { id: assetId, userId, archivedAt: null },
    select: { id: true, s3Key: true, kind: true, name: true, mimeType: true, duration: true },
  });
  if (!row || !kinds.includes(row.kind)) return null;
  return { ...row, duration: row.duration ?? null };
}

/** The part of a clip's source the timeline uses, as numbers the routes can trust. */
export interface ClipRange { srcIn: number; durationSec: number; speed: number }

/**
 * Reads { srcIn, duration, speed? } from a request body. `duration` is the
 * clip's TIMELINE length; the source span is duration x speed.
 */
export function parseClipRange(body: Record<string, unknown>, maxSourceSec: number): ClipRange | string {
  const srcIn = Number(body.srcIn ?? 0);
  const duration = Number(body.duration);
  const speed = body.speed == null ? 1 : Number(body.speed);
  if (!Number.isFinite(srcIn) || srcIn < 0) return "srcIn must be 0 or more";
  if (!Number.isFinite(duration) || duration <= 0) return "duration must be a positive number";
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) return "speed must be between 0.25 and 4";
  const sourceSec = duration * speed;
  if (sourceSec > maxSourceSec) return `This tool handles up to ${Math.round(maxSourceSec)} seconds of video at a time — split the clip first.`;
  return { srcIn, durationSec: sourceSec, speed };
}

/** A temp directory for one job, removed by `done()`. */
export function jobTempDir(tag: string): { dir: string; done: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `editor-ai-${tag}-`));
  return { dir, done: () => fs.rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true }) };
}

/**
 * Cuts [srcIn, srcIn + durationSec) of the asset into a local MP4 (H.264/AAC,
 * the source's own size and frame rate). Every paid tool works on just the
 * part of the clip that is on the timeline: providers bill by length.
 */
export async function cutSourceRange(asset: OwnedAsset, range: Pick<ClipRange, "srcIn" | "durationSec">, out: string): Promise<void> {
  const url = await getAssetReadUrl(asset.s3Key, 3600);
  await runFFmpegArgs([
    "-y", "-ss", range.srcIn.toFixed(3), "-i", url, "-t", range.durationSec.toFixed(3),
    "-map", "0:v:0", "-map", "0:a:0?",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out,
  ], 10 * 60 * 1000);
}

/**
 * Puts a local file where a provider can fetch it (our bucket, a 2-hour
 * presigned URL). Call `remove()` once the provider has it.
 */
export async function stageForProvider(userId: string, filePath: string, mimeType: string): Promise<{ url: string; remove: () => Promise<void> }> {
  const ext = path.extname(filePath) || ".mp4";
  const key = `tool-inputs/editor-ai/${userId}/${randomUUID()}${ext}`;
  await uploadFileToS3(filePath, key, mimeType);
  return {
    url: await getPresignedUrl(key, 2 * 60 * 60),
    remove: () => deleteS3Object(key).catch((err) => logger.error("editor-ai", "couldn't delete a provider input", err)),
  };
}

/** The video's displayed size and frame rate (read before charging: prices depend on them). */
export async function probeAssetVideo(asset: OwnedAsset): Promise<{ w: number; h: number; fps: number }> {
  const url = await getAssetReadUrl(asset.s3Key, 600);
  const [dims, fps] = await Promise.all([getMediaDimensions(url), getMediaFps(url)]);
  return { ...dims, fps: fps > 0 ? Math.min(fps, 60) : 30 };
}

/** Downloads a provider's result, only from fal's own hosts. */
export async function downloadFalResult(url: string, dest: string): Promise<void> {
  await downloadFile(url, dest, undefined, { allowHost: (h: string) => isAllowedStockHost(h, "fal") });
}

/** Thrown inside a job for an outcome the user should read as-is. */
export class EditorAiError extends Error {}

/**
 * Saves a job's output to the user's Assets. Unlike the tool pages, the editor
 * can't use a result that isn't in the library (the clip points at an Asset),
 * so a result left out — storage full — fails the job and refunds it.
 */
export async function saveResultAsset(input: ToolResultInput): Promise<string> {
  const saved = await saveToolResult(input);
  if (!saved.assetId) throw new EditorAiError("Your storage is full — free some space in Assets and try again. Your credits were refunded.");
  return saved.assetId;
}

export interface EditorJobContext {
  generationId: string;
  progress: (pct: number) => void;
}

export interface EditorJobOutcome {
  /** The new Asset (usually from saveResultAsset). */
  assetId?: string;
  /** Anything else the editor needs back (keyframes, a source offset…). */
  result?: Record<string, unknown>;
}

export interface StartEditorJobOptions {
  userId: string;
  toolSlug: string;
  amount: number;
  idempotencyKey?: string;
  log: NonNullable<ChargeCreditsParams["log"]>;
  /** For error copy: "Upscale", "Background removal"… */
  label: string;
  run: (ctx: EditorJobContext) => Promise<EditorJobOutcome>;
}

/**
 * Charges, then runs `run` in the background and answers 202 { jobId } at
 * once. The client polls GET /api/editor/ai/jobs/{jobId}.
 */
export async function startEditorJob(o: StartEditorJobOptions): Promise<NextResponse> {
  const idempotencyKey = typeof o.idempotencyKey === "string" && o.idempotencyKey.length > 0 && o.idempotencyKey.length <= 200 ? o.idempotencyKey : undefined;
  const charge = await chargeCredits({ userId: o.userId, amount: o.amount, toolSlug: o.toolSlug, idempotencyKey, log: o.log });
  if (!charge.ok) {
    if (charge.reason === "tool_disabled") return NextResponse.json({ error: `${o.label} is temporarily disabled.` }, { status: 503 });
    if (charge.reason === "idempotency_conflict") return NextResponse.json({ error: "This request was already used." }, { status: 409 });
    return NextResponse.json({ error: `Not enough credits (needs ${o.amount}).`, code: "insufficient_credits", required: o.amount }, { status: 402 });
  }
  // A key we've already charged: that request's job was (or is being) run.
  // Running again here would be free work, and refunding on its behalf would
  // refund the original.
  if (charge.replay) {
    return NextResponse.json({ error: "This was already requested.", code: "duplicate_request", jobId: charge.generationId }, { status: 409 });
  }
  const generationId = charge.generationId;
  if (!generationId) {
    // No row to track the job by: nothing could ever poll it. Give it back.
    await refundCredits({ userId: o.userId, amount: o.amount }).catch(() => {});
    return NextResponse.json({ error: `${o.label} couldn't start — you haven't been charged.` }, { status: 503 });
  }

  let last = 0;
  const progress = (pct: number) => {
    const p = Math.max(last, Math.min(99, Math.round(pct)));
    if (p === last) return;
    last = p;
    void updateGenerationProgress(generationId, p);
  };

  void (async () => {
    try {
      const out = await o.run({ generationId, progress });
      const row = await prisma.generation.findUnique({ where: { id: generationId }, select: { result: true } });
      const prev = row?.result && typeof row.result === "object" && !Array.isArray(row.result) ? (row.result as Record<string, unknown>) : {};
      await prisma.generation.update({
        where: { id: generationId },
        data: {
          progress: 100,
          ...(out.assetId ? { resultAssetId: out.assetId } : {}),
          ...(out.result ? { result: { ...prev, ...out.result } as Prisma.InputJsonValue } : {}),
        },
      });
      await markGenerationStatus(generationId, "completed");
    } catch (err) {
      const shown = err instanceof EditorAiError ? err.message : userMessage(err, `${o.label} failed. Your credits were refunded — please try again.`);
      (err instanceof EditorAiError ? logger.warn : logger.error)(`editor-ai:${o.toolSlug}`, "job failed", err);
      await refundCredits({ userId: o.userId, amount: o.amount, generationId }).catch((e) => logger.error("editor-ai", "refund failed", e));
      await markGenerationStatus(generationId, "failed", shown || rawErrorText(err));
    }
  })();

  return NextResponse.json({ jobId: generationId, creditsCharged: o.amount }, { status: 202 });
}
