import { saveMediaUpload } from "@/lib/media-upload";
import { userMessage, rawErrorText } from "@/lib/user-facing-error";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { logger } from "@/lib/logger";
import { saveToolResult } from "@/lib/tool-results";
import { subtitleRemoverCredits, SUBTITLE_REMOVER_MAX_SEC, type SubtitleRemoverMode } from "@/lib/subtitle-remover-pricing";
import { parseUserRegions, userRegionsToPatches, type Box } from "@/lib/subtitle-remover/regions";
import { PIAPI_MAX_SEC } from "@/lib/subtitle-remover/piapi";
import { displayFrameSize, findCaptionBands, encodePatched, runAiErase, type SubtitleJobContext } from "@/lib/subtitle-remover/process";
import { env } from "@/lib/env";
import { chargeCredits, refundCredits, markGenerationStatus, updateGenerationProgress, checkModelAccess } from "@/lib/credits";
import { resolveUploadPolicy, readUploadForm, assertWithinUploadPolicy, UploadPolicyError, uploadPolicyErrorBody, uploadPolicyErrorStatus } from "@/lib/upload-policy";
import { createJobStatusHandler, createJobCancelHandler, idempotencyResponse, type CancellableJob } from "@/lib/job-routes";
import os from "os";
import path from "path";
import fs from "fs";
import { randomUUID } from "crypto";

export const maxDuration = 300;

// Jobs running at once across the whole server. Every job ends in an encode on
// the shared host, so more than this are refused before anything is charged.
const MAX_ACTIVE_JOBS = 3;

interface Job extends CancellableJob {
  status: "processing" | "done" | "error" | "cancelled";
  userId: string;
  inputPath: string;
  createdAt: number;
  /** regionsDetected: -1 when the provider doesn't report it (AI erase). */
  meta?: { regionsDetected: number; refunded: boolean; mode: SubtitleRemoverMode };
}

const g = globalThis as unknown as { __subtitleRemoverJobs?: Map<string, Job> };
const jobs: Map<string, Job> = g.__subtitleRemoverJobs ?? (g.__subtitleRemoverJobs = new Map());

function sweep() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff && job.status !== "processing") {
      for (const f of [job.inputPath, job.outputPath]) {
        try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
      jobs.delete(id);
    }
  }
}

const isCancelled = (job: Job) => (job.status as string) === "cancelled";

function setProgress(job: Job, pct: number) {
  job.progress = Math.max(job.progress, Math.min(99, Math.round(pct)));
  if (job.generationId) void updateGenerationProgress(job.generationId, job.progress);
}

function cleanup(inputPath: string, workDir: string) {
  try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
  try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

async function handlePOST(req: NextRequest) {
  sweep();

  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Pro+ only while fal's per-frame OCR cost is unverified (see lib/tool-costs.ts).
  const access = await checkModelAccess(auth.userId, { allowedTiers: ["pro", "studio"] });
  if (!access.allowed) {
    return NextResponse.json(
      { error: `Subtitle Remover requires the ${access.requiredTier} plan or higher.`,
        requiredTier: access.requiredTier, upgradeUrl: "/pricing" },
      { status: 403 },
    );
  }

  const active = [...jobs.values()].filter((j) => j.status === "processing").length;
  if (active >= MAX_ACTIVE_JOBS) {
    return NextResponse.json({ error: "Subtitle Remover is busy right now. Please try again in a minute." }, { status: 429 });
  }

  const policy = await resolveUploadPolicy(auth.userId, "subtitle-remover");
  const formData = await readUploadForm(req, policy);
  if (formData instanceof NextResponse) return formData;

  // "bottom" (default): AI finds the captions in the bottom third.
  // "region": the user marked the boxes. "auto": AI erase anywhere (PiAPI).
  const rawArea = formData.get("area");
  const mode: SubtitleRemoverMode = rawArea === "auto" || rawArea === "region" ? rawArea : "bottom";
  if (mode === "bottom" && !env.FAL_KEY) {
    return NextResponse.json({ error: "Automatic caption finding isn't available right now. Mark the captions yourself instead." }, { status: 503 });
  }
  if (mode === "auto" && !env.PIAPI_API_KEY) {
    return NextResponse.json({ error: "AI erase isn't available right now." }, { status: 503 });
  }
  let userRegions: Box[] | null = null;
  if (mode === "region") {
    userRegions = parseUserRegions(formData.get("regions"));
    if (!userRegions) return NextResponse.json({ error: "Mark at least one caption area (up to 4)." }, { status: 400 });
  }

  const videoFile = formData.get("video") as File | null;
  if (!videoFile) return NextResponse.json({ error: "No video file provided" }, { status: 400 });

  try {
    assertWithinUploadPolicy(policy, videoFile.size);
  } catch (e) {
    if (e instanceof UploadPolicyError) {
      return NextResponse.json(uploadPolicyErrorBody(e, policy), { status: uploadPolicyErrorStatus(e.limitingFactor) });
    }
    throw e;
  }

  const jobId = randomUUID();
  const outputPath = path.join(os.tmpdir(), `${jobId}-output.mp4`);
  const workDir = path.join(os.tmpdir(), `${jobId}-work`);
  const downloadName = `subtitle-removed-${Date.now()}.mp4`;

  // Safe temp extension + container allow-list (lib/media-upload.ts).
  const saved = await saveMediaUpload(videoFile, jobId, "mp4");
  if (saved instanceof NextResponse) return saved;
  const { inputPath, durationSec } = saved;
  const reject = (error: string) => {
    cleanup(inputPath, workDir);
    return NextResponse.json({ error }, { status: 400 });
  };

  // An undetectable duration means ffmpeg couldn't read the file at all.
  if (durationSec <= 0) return reject("Couldn't read this video's duration — it may be corrupted or an unsupported format.");
  if (durationSec > SUBTITLE_REMOVER_MAX_SEC || (mode === "auto" && durationSec > PIAPI_MAX_SEC)) {
    return reject(`This video is ${Math.round(durationSec / 60)} minutes long. Subtitle Remover handles up to ${SUBTITLE_REMOVER_MAX_SEC / 60} minutes.`);
  }
  if (mode === "auto" && durationSec < 1) return reject("AI erase needs a video at least 1 second long.");

  // The size boxes are measured against: the frame as displayed, after any
  // rotation, which is what OCR sees and what the user drew on.
  fs.mkdirSync(workDir, { recursive: true });
  const frame = mode === "auto" ? null : await displayFrameSize(inputPath, workDir);
  if (mode !== "auto" && !frame) return reject("Couldn't read a frame from this video — it may be corrupted or an unsupported format.");

  const idempotencyKey = (formData.get("idempotencyKey") as string | null) ?? undefined;
  const creditCost = subtitleRemoverCredits(durationSec, mode);
  const charge = await chargeCredits({
    userId: auth.userId,
    amount: creditCost,
    toolSlug: "subtitle-remover",
    idempotencyKey,
    log: { generationType: "video" },
  });
  const replayed = idempotencyResponse(charge, jobs);
  if (replayed) {
    cleanup(inputPath, workDir);
    return replayed;
  }
  if (!charge.ok) {
    cleanup(inputPath, workDir);
    if (charge.reason === "tool_disabled") {
      return NextResponse.json({ error: "Subtitle remover is temporarily disabled." }, { status: 503 });
    }
    return NextResponse.json({ error: `Insufficient credits (need ${creditCost})` }, { status: 402 });
  }

  const job: Job = {
    progress: 5,
    status: "processing",
    inputPath,
    outputPath,
    downloadName,
    createdAt: Date.now(),
    userId: auth.userId,
    refunded: false,
    creditCost,
    generationId: charge.generationId,
  };
  jobs.set(jobId, job);
  const ctx: SubtitleJobContext = { userId: auth.userId, jobId, setProgress: (pct) => setProgress(job, pct), isCancelled: () => isCancelled(job) };

  (async () => {
    try {
      let regionsDetected = -1;
      if (mode === "auto") {
        if (!(await runAiErase(ctx, inputPath, outputPath, durationSec, workDir))) return;
      } else {
        const regions = mode === "region"
          ? userRegionsToPatches(userRegions!, frame!)
          : await findCaptionBands(ctx, inputPath, durationSec, frame!, workDir);
        if (regions === null || isCancelled(job)) return;
        regionsDetected = regions.length;

        if (regions.length === 0) {
          // Nothing to remove: no encode, no result, no charge.
          job.meta = { regionsDetected: 0, refunded: true, mode };
          job.refunded = true;
          await refundCredits({ userId: job.userId, amount: job.creditCost, generationId: job.generationId });
          if (job.generationId) await markGenerationStatus(job.generationId, "failed", "No captions found — credits refunded");
          job.progress = 100;
          job.status = "done";
          return;
        }
        await encodePatched(ctx, inputPath, outputPath, regions, durationSec, mode === "region" ? 10 : 50);
      }

      if (isCancelled(job)) return;
      job.finalizing = true;
      job.meta = { regionsDetected, refunded: false, mode };
      // The local file serves the web's download; this keeps the result past a
      // restart, on the Generation and in the user's Assets.
      await saveToolResult({ userId: job.userId, generationId: job.generationId, toolSlug: "subtitle-remover", source: { filePath: outputPath }, mimeType: "video/mp4", name: downloadName, durationMs: Math.round(durationSec * 1000) });

      job.progress = 100;
      job.status = "done";
      if (job.generationId) {
        void updateGenerationProgress(job.generationId, 100);
        void markGenerationStatus(job.generationId, "completed");
      }
    } catch (err) {
      if (isCancelled(job)) return;
      job.status = "error";
      logger.error("subtitle-remover", `job failed (${mode})`, err);
      job.error = userMessage(err, "We couldn't remove the subtitles from this video. Your credits were refunded — please try again.");
      if (!job.refunded) {
        job.refunded = true;
        try {
          await refundCredits({ userId: job.userId, amount: job.creditCost, generationId: job.generationId });
          if (job.generationId) await markGenerationStatus(job.generationId, "failed", rawErrorText(err));
        } catch { /* swallow */ }
      }
    } finally {
      cleanup(inputPath, workDir);
    }
  })();

  // generationId: the durable record a client can read after a restart.
  return NextResponse.json({ jobId, generationId: charge.generationId }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:subtitle-remover" });

const statusHandler = createJobStatusHandler(jobs, { contentType: "video/mp4", deleteOnDownload: true });

/** `?capabilities=1`: which modes this server can run, so the page offers only those. */
async function handleGET(req: NextRequest) {
  if (new URL(req.url).searchParams.get("capabilities")) {
    const auth = await getAuthUser(req);
    if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ bottom: !!env.FAL_KEY, region: true, auto: !!env.PIAPI_API_KEY });
  }
  return statusHandler(req);
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:subtitle-remover:status" });

export const DELETE = withRateLimit(
  createJobCancelHandler(jobs),
  { limit: 10, windowSec: 60, keyBy: "user", name: "tools:subtitle-remover:cancel" },
);
