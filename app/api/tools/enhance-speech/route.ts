import { saveMediaUpload } from "@/lib/media-upload";
import { userMessage, rawErrorText } from "@/lib/user-facing-error";
import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { trimAudioForProvider } from "@/utils/ffmpeg-render";
import { withRateLimit } from "@/lib/with-rate-limit";
import { fetchElevenLabs } from "@/utils/elevenlabs";
import { env } from "@/lib/env";
import { chargeCredits, refundCredits, markGenerationStatus, updateGenerationProgress } from "@/lib/credits";
import { voiceFxCredits } from "@/lib/audio-pricing";
import { resolveUploadPolicy, readUploadForm, assertWithinUploadPolicy, UploadPolicyError, uploadPolicyErrorBody, uploadPolicyErrorStatus } from "@/lib/upload-policy";
import { createJobStatusHandler, createJobCancelHandler, idempotencyResponse, type CancellableJob } from "@/lib/job-routes";
import { saveToolResult } from "@/lib/tool-results";
import os from "os";
import path from "path";
import fs from "fs";
import { randomUUID } from "crypto";

export const maxDuration = 300;

// ElevenLabs audio-isolation bills ~$0.20/min — far more than the Flash TTS
// model used elsewhere. Priced by length since 2026-09-26 — 8 credits per
// minute, lib/audio-pricing.ts — instead of a flat 6 that ran at ~1.6x cost at
// the 90s cap after GST.
// Real provider $/s, for the AI-spend dashboards (the charge is in credits).
const AUDIO_COST_USD_PER_SEC = 0.20 / 60; // ~$0.20/min ElevenLabs voice isolation
const MAX_DURATION_SEC = 90;

interface Job extends CancellableJob {
  status: "processing" | "done" | "error" | "cancelled";
  userId: string;
  inputPath: string;
  createdAt: number;
  /** The cleaned audio's Asset, so the editor can swap it onto a clip (Phase 6). */
  meta?: { assetId: string | null };
}

const g = globalThis as unknown as { __enhanceSpeechJobs?: Map<string, Job> };
const jobs: Map<string, Job> = g.__enhanceSpeechJobs ?? (g.__enhanceSpeechJobs = new Map());

function sweep() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff) {
      for (const f of [job.inputPath, job.outputPath]) {
        try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
      jobs.delete(id);
    }
  }
}

async function handlePOST(req: NextRequest) {
  sweep();

  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const policy = await resolveUploadPolicy(auth.userId, "enhance-speech");
  const formData = await readUploadForm(req, policy);
  if (formData instanceof NextResponse) return formData;

  const file = formData.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });

  try {
    assertWithinUploadPolicy(policy, file.size);
  } catch (e) {
    if (e instanceof UploadPolicyError) {
      return NextResponse.json(uploadPolicyErrorBody(e, policy), { status: uploadPolicyErrorStatus(e.limitingFactor) });
    }
    throw e;
  }

  const jobId = randomUUID();
  const outputPath = path.join(os.tmpdir(), `${jobId}-output.mp3`);
  const providerPath = path.join(os.tmpdir(), `${jobId}-provider.mp3`);
  const downloadName = `enhanced-${file.name.replace(/\.[^.]+$/, "")}.mp3`;

  // Write to disk first so we can probe duration BEFORE charging.
  // Safe temp extension + container allow-list (lib/media-upload.ts).
  const saved = await saveMediaUpload(file, jobId, "mp3");
  if (saved instanceof NextResponse) return saved;
  const { inputPath } = saved;

  // 0 means ffmpeg could not probe the file. It used to fall through to the
  // 1-credit minimum while the whole file still went to ElevenLabs (~$0.20/min)
  // — the same hole voice-changer already closed.
  const durationSec = saved.durationSec;
  if (durationSec <= 0 || durationSec > MAX_DURATION_SEC) {
    try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
    const message = durationSec <= 0
      ? "Couldn't read this file's duration — it may be corrupted or an unsupported format."
      : `Audio is too long (${Math.round(durationSec)}s). Max is ${MAX_DURATION_SEC / 60} minutes.`;
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const idempotencyKey = (formData.get("idempotencyKey") as string | null) ?? undefined;
  // Length-scaled price, same function the tool page quotes with.
  const creditCost = voiceFxCredits(durationSec);

  const charge = await chargeCredits({
    userId: auth.userId,
    amount: creditCost,
    toolSlug: "enhance-speech",
    idempotencyKey,
    log: { generationType: "audio", estimatedCostUsd: durationSec * AUDIO_COST_USD_PER_SEC },
  });
  const replayed = idempotencyResponse(charge, jobs);
  if (replayed) {
    try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
    return replayed;
  }
  if (!charge.ok) {
    try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
    if (charge.reason === "tool_disabled") {
      return NextResponse.json({ error: "Speech enhancer is temporarily disabled." }, { status: 503 });
    }
    return NextResponse.json({ error: "Insufficient credits" }, { status: 402 });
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
    creditCost: creditCost,
    generationId: charge.generationId,
  };
  jobs.set(jobId, job);

  (async () => {
    try {
      job.progress = 20;

      // The billed length only, never the raw file (its header duration is
      // what we charged for, and it can lie).
      await trimAudioForProvider(inputPath, providerPath, durationSec);
      const elForm = new FormData();
      const blob = new Blob([fs.readFileSync(providerPath)], { type: "audio/mpeg" });
      elForm.append("audio", blob, "audio.mp3");

      job.progress = 30;
      if (job.generationId) void updateGenerationProgress(job.generationId, job.progress);

      const res = await fetchElevenLabs(
        "https://api.elevenlabs.io/v1/audio-isolation",
        { method: "POST", headers: { "xi-api-key": env.ELEVENLABS_API_KEY! }, body: elForm },
        { timeoutMs: 60_000, errorContext: "ElevenLabs error" },
      );

      if ((job.status as string) === "cancelled") return;
      job.progress = 80;
      if (job.generationId) void updateGenerationProgress(job.generationId, job.progress);

      const audioBuffer = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outputPath, audioBuffer);
      // The local file serves the web's download; this keeps the result past a
      // restart, on the Generation and in the user's Assets.
      const saved = await saveToolResult({
        userId: job.userId,
        generationId: job.generationId,
        toolSlug: "enhance-speech",
        source: { buffer: audioBuffer },
        mimeType: "audio/mpeg",
        name: downloadName,
        durationMs: Math.round(durationSec * 1000),
      });

      job.meta = { assetId: saved.assetId };
      job.progress = 100;
      job.status = "done";
      if (job.generationId) {
        void updateGenerationProgress(job.generationId, 100);
        void markGenerationStatus(job.generationId, "completed");
      }
    } catch (err) {
      if ((job.status as string) === "cancelled") return;
      job.status = "error";
      logger.error("enhance-speech", "job failed", err);
      job.error = userMessage(err, "We couldn't enhance this audio. Your credits were refunded — please try again.");
      if (!job.refunded) {
        job.refunded = true;
        try {
          await refundCredits({ userId: job.userId, amount: job.creditCost, generationId: job.generationId });
          if (job.generationId) await markGenerationStatus(job.generationId, "failed", rawErrorText(err));
        } catch { /* swallow */ }
      }
    } finally {
      try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
      try { fs.unlinkSync(providerPath); } catch { /* ignore */ }
    }
  })();

  // generationId: the durable record a client can read after a restart.
  return NextResponse.json({ jobId, generationId: charge.generationId }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:enhance-speech" });

export const GET = withRateLimit(
  createJobStatusHandler(jobs, { contentType: "audio/mpeg", deleteOnDownload: true }),
  { limit: 60, windowSec: 60, keyBy: "user", name: "tools:enhance-speech:status" },
);

export const DELETE = withRateLimit(
  createJobCancelHandler(jobs),
  { limit: 10, windowSec: 60, keyBy: "user", name: "tools:enhance-speech:cancel" },
);
