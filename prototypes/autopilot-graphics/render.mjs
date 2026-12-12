// Renders a Graphic to a transparent clip, in one process or split the way the
// Lambda adapter splits it (planV2 → renderChunkV2 → assembleV2).
// Run with tsx from the repo root (graphics.ts uses the app's "@/" alias).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRenderJob, executeRenderJob } from "@hyperframes/producer";
import { assembleV2, planV2, renderChunkV2 } from "@hyperframes/producer/distributed";
import { GRAPHIC_SIZE, graphicHtml } from "./graphics.ts";

export const FPS = 30;
const quiet = { error: console.error, warn() {}, info() {}, debug() {} };

/** Writes the page and the one font it uses: everything the renderer needs. */
export function writeProject(graphic, dir) {
  fs.mkdirSync(path.join(dir, "assets/fonts"), { recursive: true });
  fs.copyFileSync(path.resolve("public/fonts", graphic.style.fontFile), path.join(dir, "assets/fonts", graphic.style.fontFile));
  fs.writeFileSync(path.join(dir, "index.html"), graphicHtml(graphic));
}

export async function renderInProcess(dir, out, { format = "webm", workers = 1 } = {}) {
  const job = createRenderJob({ fps: { num: FPS, den: 1 }, quality: "standard", format, workers, logger: quiet });
  const at = performance.now();
  await executeRenderJob(job, dir, out);
  return { sec: (performance.now() - at) / 1000, perf: job.perfSummary };
}

export async function renderSplit(dir, out, kind, work, { format = "webm", chunks = 2 } = {}) {
  const { w: width, h: height } = GRAPHIC_SIZE[kind];
  const t0 = performance.now();
  const plan = await planV2(dir, { fps: FPS, width, height, format, quality: "standard", maxParallelChunks: chunks }, path.join(work, "plan"));
  const t1 = performance.now();
  const done = [], chunkSec = [];
  for (let i = 0; i < plan.chunkCount; i++) {
    const at = performance.now();
    done.push(await renderChunkV2(path.join(work, "plan"), i, path.join(work, `chunk-${i}.${format}`)));
    chunkSec.push((performance.now() - at) / 1000);
  }
  const t2 = performance.now();
  await assembleV2(path.join(work, "plan"), done.map((_, i) => path.join(work, `chunk-${i}.${format}`)), out, {
    chunkCaptureModes: done.map((c) => c.captureMode),
    chunkLaunchModes: done.map((c) => c.launchCaptureMode),
  });
  return { chunkCount: plan.chunkCount, planSec: (t1 - t0) / 1000, chunkSec, assembleSec: (performance.now() - t2) / 1000 };
}

export const isMain = (url) => url === pathToFileURL(process.argv[1]).href;
