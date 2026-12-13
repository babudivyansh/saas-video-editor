// Autopilot graphics worker: one AWS Lambda function. A self-contained HTML
// page in (lib/auto-edit/graphics/page.ts), a transparent WebM out, both inside
// the request and reply, so it needs no storage and no permissions.
//
// Runs on HyperFrames' own Lambda package (Chromium + ffmpeg for Lambda);
// build.sh swaps this file in for its handler.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assembleV2, planV2, renderChunkV2 } from "@hyperframes/producer/distributed";

const FPS = 30;
/** Lambda's reply limit is 6 MB, and base64 adds a third. */
const MAX_CLIP_BYTES = 4.2 * 1024 * 1024;

/** Throws unless the request is one the app makes. */
export function checkRequest(e) {
  const size = (n, max) => Number.isInteger(n) && n >= 2 && n <= max && n % 2 === 0;
  if (typeof e?.html !== "string" || !e.html.startsWith("<!doctype html>")) throw new Error("html missing");
  if (!size(e.width, 1920) || !size(e.height, 1920)) throw new Error("bad size");
  if (!(e.durationSec >= 0.5 && e.durationSec <= 8)) throw new Error("bad duration");
  return e;
}

let ready = false;
async function setUp() {
  if (ready) return;
  // Pages carry their fonts, so nothing on them may reach the network.
  process.env.PRODUCER_RESTRICT_PAGE_NETWORK = "true";
  process.env.HYPERFRAMES_NO_TELEMETRY = "1";
  const bin = path.join(process.env.LAMBDA_TASK_ROOT ?? "/var/task", "bin");
  process.env.PATH = `${bin}:${process.env.PATH}`;
  process.env.HYPERFRAMES_FFMPEG_PATH = path.join(bin, "ffmpeg");
  process.env.HYPERFRAMES_FFPROBE_PATH = path.join(bin, "ffprobe");
  if (!process.env.PRODUCER_HEADLESS_SHELL_PATH) {
    const chromium = (await import("@sparticuz/chromium")).default;
    process.env.PRODUCER_HEADLESS_SHELL_PATH = await chromium.executablePath();
  }
  ready = true;
}

export async function handler(event) {
  const { html, width, height } = checkRequest(event);
  await setUp();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "graphic-"));
  try {
    const project = path.join(work, "project"), plan = path.join(work, "plan");
    const chunk = path.join(work, "chunk.webm"), out = path.join(work, "out.webm");
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "index.html"), html);
    const t0 = Date.now();
    await planV2(project, { fps: FPS, width, height, format: "webm", quality: "standard", maxParallelChunks: 1 }, plan);
    const t1 = Date.now();
    const done = await renderChunkV2(plan, 0, chunk);
    const t2 = Date.now();
    await assembleV2(plan, [chunk], out, { chunkCaptureModes: [done.captureMode], chunkLaunchModes: [done.launchCaptureMode] });
    const webm = fs.readFileSync(out);
    console.log(JSON.stringify({ event: "rendered", width, height, sec: event.durationSec, planMs: t1 - t0, captureMs: t2 - t1, totalMs: Date.now() - t0, bytes: webm.length }));
    if (webm.length > MAX_CLIP_BYTES) throw new Error(`clip too large: ${webm.length} bytes`);
    return { webm: webm.toString("base64") };
  } finally {
    // Warm functions keep /tmp: leave nothing from one user's edit for the next.
    fs.rmSync(work, { recursive: true, force: true });
  }
}
