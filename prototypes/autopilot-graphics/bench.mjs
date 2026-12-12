// Speed, size and transparency of every way to render the two sample graphics.
//   npx tsx prototypes/autopilot-graphics/bench.mjs [out-dir]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderInProcess, renderSplit, writeProject } from "./render.mjs";

const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), "autopilot-graphics"));
fs.mkdirSync(OUT, { recursive: true });
const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";

export const SAMPLES = {
  title: { kind: "title", text: "Nobody tells you this about growth", highlight: "growth", durationSec: 2.5, style: { accent: "#20D68A", fontFile: "Anton-400.ttf" } },
  counter: { kind: "counter", text: "₹2,50,000", label: "in 30 days", durationSec: 2.5, style: { accent: "#FFD400", fontFile: "Montserrat-800.ttf" } },
  hindi: { kind: "title", text: "ये गलती मत करना", highlight: "गलती", durationSec: 2.5, style: { accent: "#FF4D4D", fontFile: "Baloo2-800.ttf" } },
};

/** Alpha of the frame at 1.6 s, as fractions: fully clear / fully solid. */
function alpha(file) {
  const dec = file.endsWith(".webm") ? ["-c:v", "libvpx-vp9"] : [];
  const raw = execFileSync(ffmpeg, ["-v", "error", "-ss", "1.6", ...dec, "-i", file, "-frames:v", "1", "-vf", "format=rgba,alphaextract", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1e8 });
  let clear = 0, solid = 0;
  for (const v of raw) { if (v < 4) clear++; else if (v > 251) solid++; }
  return { clear: +(clear / raw.length).toFixed(3), solid: +(solid / raw.length).toFixed(3) };
}

const rows = [];
const note = (name, r, file) => {
  const row = { name, ...r, kB: Math.round(fs.statSync(file).size / 1024), ...alpha(file) };
  rows.push(row);
  console.log(JSON.stringify(row));
};

for (const [name, g] of Object.entries(SAMPLES)) {
  const dir = path.join(OUT, `project-${name}`);
  writeProject(g, dir);
  for (const [format, workers] of name === "hindi" ? [["webm", 1]] : [["webm", 1], ["webm", 1], ["webm", 2], ["mov", 1]]) {
    const out = path.join(OUT, `${name}.${format}`);
    const { sec } = await renderInProcess(dir, out, { format, workers });
    note(`${name} ${format} workers=${workers}`, { sec: +sec.toFixed(2) }, out);
  }
  if (name === "hindi") continue;
  for (const chunks of [1, 3]) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "hf-split-"));
    const out = path.join(OUT, `${name}-split${chunks}.webm`);
    const r = await renderSplit(dir, out, g.kind, work, { chunks });
    note(`${name} split chunks=${r.chunkCount}`, { planSec: +r.planSec.toFixed(2), chunkSec: r.chunkSec.map((s) => +s.toFixed(2)), assembleSec: +r.assembleSec.toFixed(2) }, out);
    fs.rmSync(work, { recursive: true, force: true });
  }
}
fs.writeFileSync(path.join(OUT, "bench.json"), JSON.stringify(rows, null, 2));
process.exit(0);
