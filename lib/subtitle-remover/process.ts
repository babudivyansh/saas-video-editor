// The Subtitle Remover's processing, shared by the tool page
// (app/api/tools/subtitle-remover) and the editor's Remove subtitles action
// (app/api/editor/ai/remove-subtitles). Moved here unchanged from the tool
// route; a job reports through SubtitleJobContext instead of the route's
// in-memory Job.

import { fal } from "@fal-ai/client";
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { runFFmpegArgs, runFFmpegWithProgress, encodeArgs, probeVideoStream } from "@/utils/ffmpeg-render";
import { uploadFileToS3, getPresignedUrl, deleteS3Object } from "@/utils/s3-upload";
import { withRetry } from "@/lib/with-retry";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import {
  parseOcrRegions, captionBands, buildDelogoFilter, pngSize, sampleFpsFor,
  type Box, type Detection, type FrameSize, type PatchRegion,
} from "@/lib/subtitle-remover/regions";
import { createRemoveSubtitleTask, waitForTask, isSafeResultUrl, PIAPI_MAX_BYTES } from "@/lib/subtitle-remover/piapi";

// How many frames to OCR at once, so one job doesn't flood fal.
const OCR_CONCURRENCY = 4;
// OCR frames are scaled down to this width: Florence-2 works at 768 px anyway,
// and 150 full-size 4K PNGs would be over a gigabyte of temp files.
const OCR_FRAME_MAX_WIDTH = 1280;
// PiAPI's processing time is unpublished; give up (and refund) after this.
const AI_TASK_TIMEOUT_MS = 25 * 60 * 1000;
// Largest result we will download from PiAPI.
const AI_RESULT_MAX_BYTES = 2 * 1024 * 1024 * 1024;

/** How a running job reports progress and learns it was cancelled. */
export interface SubtitleJobContext {
  userId: string;
  jobId: string;
  setProgress: (pct: number) => void;
  isCancelled: () => boolean;
}

/** The displayed frame size (after rotation), read from one decoded frame. */
export async function displayFrameSize(inputPath: string, workDir: string): Promise<FrameSize | null> {
  const out = path.join(workDir, "probe.png");
  try {
    await runFFmpegArgs(["-y", "-i", inputPath, "-frames:v", "1", out], 60_000);
    return pngSize(fs.readFileSync(out));
  } catch {
    return null;
  } finally {
    try { fs.unlinkSync(out); } catch { /* ignore */ }
  }
}

async function detectTextInFrame(framePath: string): Promise<Box[]> {
  const blob = new Blob([new Uint8Array(fs.readFileSync(framePath))], { type: "image/png" });
  const imageUrl = await withRetry(() => fal.storage.upload(blob), { timeoutMs: 20_000 });
  // A hung fal queue used to hold the job "processing" until the client gave up.
  const { data } = await withRetry(
    (signal) => fal.subscribe("fal-ai/florence-2-large/ocr-with-region", { input: { image_url: imageUrl }, logs: false, abortSignal: signal }),
    { timeoutMs: 60_000, maxAttempts: 2 },
  );
  return parseOcrRegions(data);
}

/** Bottom-third mode: sample frames, OCR them, and return the caption bands to patch. */
export async function findCaptionBands(job: SubtitleJobContext, inputPath: string, durationSec: number, frame: FrameSize, workDir: string): Promise<PatchRegion[] | null> {
  fal.config({ credentials: env.FAL_KEY });
  const framesDir = path.join(/*turbopackIgnore: true*/ workDir, "frames");
  fs.mkdirSync(framesDir, { recursive: true });

  const sampleFps = sampleFpsFor(durationSec);
  const intervalSec = 1 / sampleFps;
  await runFFmpegArgs([
    "-y", "-i", inputPath,
    "-vf", `fps=${sampleFps},scale='min(${OCR_FRAME_MAX_WIDTH},iw)':-2`,
    path.join(framesDir, "frame-%04d.png"),
  ]);
  job.setProgress(12);
  if (job.isCancelled()) return null;

  const frameFiles = fs.readdirSync(framesDir).filter((f) => f.endsWith(".png")).sort();
  if (frameFiles.length === 0) throw new Error("no frames could be read from this video");
  const ocrSize = pngSize(fs.readFileSync(path.join(/*turbopackIgnore: true*/ framesDir, frameFiles[0])));
  if (!ocrSize) throw new Error("sampled frame unreadable");
  const scale = frame.w / ocrSize.w;

  const detections: Detection[] = [];
  let failures = 0;
  for (let i = 0; i < frameFiles.length; i += OCR_CONCURRENCY) {
    if (job.isCancelled()) return null;
    const batch = frameFiles.slice(i, i + OCR_CONCURRENCY);
    const results = await Promise.allSettled(batch.map((f) => detectTextInFrame(path.join(/*turbopackIgnore: true*/ framesDir, f))));
    results.forEach((r, j) => {
      const t = (i + j) * intervalSec;
      if (r.status === "fulfilled") {
        for (const b of r.value) detections.push({ x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale, t });
      } else {
        failures++;
        logger.error("subtitle-remover", "OCR call failed for a sampled frame", r.reason);
      }
    });
    job.setProgress(12 + ((i + batch.length) / frameFiles.length) * 38);
  }
  // Every call failing is an outage, not "no text in this video"; most of them
  // failing would quietly leave captions on screen.
  if (failures > frameFiles.length / 2) throw new Error(`${failures} of ${frameFiles.length} OCR calls failed`);

  return captionBands(detections, frame, intervalSec);
}

/** Patches the regions with delogo and re-encodes (one libx264 thread: see encodeArgs). */
export async function encodePatched(job: SubtitleJobContext, inputPath: string, outputPath: string, regions: PatchRegion[], durationSec: number, from: number) {
  const filter = buildDelogoFilter(regions);
  if (!filter) throw new Error("nothing to patch");
  await runFFmpegWithProgress(
    ["-y", "-i", inputPath, "-vf", filter, "-map", "0:v:0", "-map", "0:a:0?", ...encodeArgs("cpu"), outputPath],
    (pct) => job.setProgress(from + (pct / 100) * (99 - from)),
    { totalSec: durationSec, stallMs: 3 * 60 * 1000 },
  );
}

/**
 * The MP4 PiAPI accepts: regular (not fragmented), no rotation metadata, one
 * video track, at most 60 MiB. The audio is left out and put back afterwards,
 * so it never has to share the 60 MiB.
 */
async function prepareProviderInput(inputPath: string, durationSec: number, workDir: string): Promise<string> {
  const out = path.join(workDir, "provider-input.mp4");
  const info = await probeVideoStream(inputPath);
  const tooBig = () => fs.statSync(out).size > PIAPI_MAX_BYTES;

  if (info.codec === "h264" && info.pixFmt === "yuv420p" && !info.rotated) {
    await runFFmpegArgs(["-y", "-i", inputPath, "-map", "0:v:0", "-an", "-c:v", "copy", "-movflags", "+faststart", out]);
    if (!tooBig()) return out;
  }
  // Re-encode upright (ffmpeg applies the rotation), at most 1080 on the short side.
  const scale = "scale='if(gte(iw,ih),-2,min(1080,iw))':'if(gte(iw,ih),min(1080,ih),-2)'";
  const base = ["-y", "-i", inputPath, "-map", "0:v:0", "-an", "-vf", scale, "-threads", "1", "-c:v", "libx264", "-preset", "superfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
  await runFFmpegArgs([...base, "-crf", "23", out]);
  if (!tooBig()) return out;
  // Still too big: spend exactly the budget (92% of it, for container overhead).
  const bps = Math.floor((PIAPI_MAX_BYTES * 0.92 * 8) / Math.max(1, durationSec));
  await runFFmpegArgs([...base, "-b:v", String(bps), "-maxrate", String(bps), "-bufsize", String(bps * 2), out]);
  if (tooBig()) throw new Error("couldn't make this video small enough for AI erase");
  return out;
}

async function downloadResult(url: string, dest: string) {
  if (!isSafeResultUrl(url)) throw new Error("AI erase returned an unexpected result address");
  const res = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!res.ok || !res.body) throw new Error(`couldn't download the AI erase result (${res.status})`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > AI_RESULT_MAX_BYTES) throw new Error("AI erase result too large");
  let seen = 0;
  const body = Readable.fromWeb(res.body as import("stream/web").ReadableStream<Uint8Array>);
  body.on("data", (chunk: Buffer) => {
    seen += chunk.length;
    if (seen > AI_RESULT_MAX_BYTES) body.destroy(new Error("AI erase result too large"));
  });
  await pipeline(body, fs.createWriteStream(dest));
}

/** Anywhere mode: PiAPI erases the text and fills the background; we put the original audio back. */
export async function runAiErase(job: SubtitleJobContext, inputPath: string, outputPath: string, durationSec: number, workDir: string): Promise<boolean> {
  const apiKey = env.PIAPI_API_KEY;
  if (!apiKey) throw new Error("AI erase is not configured");
  const providerInput = await prepareProviderInput(inputPath, durationSec, workDir);
  job.setProgress(15);
  if (job.isCancelled()) return false;

  const key = `tool-inputs/subtitle-remover/${job.userId}/${job.jobId}.mp4`;
  await uploadFileToS3(providerInput, key, "video/mp4");
  try {
    job.setProgress(20);
    const task = await createRemoveSubtitleTask(apiKey, await getPresignedUrl(key, 2 * 60 * 60));
    const resultUrl = await waitForTask(apiKey, task.taskId, {
      timeoutMs: AI_TASK_TIMEOUT_MS,
      shouldStop: () => job.isCancelled(),
      // PiAPI reports no percentage: creep towards 85% over a few minutes.
      onStatus: (_s, elapsed) => job.setProgress(20 + 65 * (1 - Math.exp(-elapsed / (3 * 60 * 1000)))),
    });
    if (job.isCancelled()) return false;

    const erased = path.join(workDir, "provider-output.mp4");
    await downloadResult(resultUrl, erased);
    job.setProgress(90);
    // Video as PiAPI returned it, audio from the original upload. No video re-encode.
    await runFFmpegArgs([
      "-y", "-i", erased, "-i", inputPath,
      "-map", "0:v:0", "-map", "1:a:0?",
      "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
      outputPath,
    ]);
    return true;
  } finally {
    // The input only had to live until PiAPI fetched it.
    deleteS3Object(key).catch((err) => logger.error("subtitle-remover", "couldn't delete provider input", err));
  }
}
