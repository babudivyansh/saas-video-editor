// Auto Edit — the music bed's beats, for beat-synced styles (Cinematic Vlog).
// ffmpeg decodes the bed to mono 8 kHz floats, the peak of each 20 ms window
// becomes a 50/s envelope, and the editor's own onset detector (the one the
// editor's "Beats" markers use) picks the hits.

import { spawn } from "child_process";
import { ffmpegBin } from "@/utils/ffmpeg-render";
import { detectOnsets } from "@/lib/editor/doc-utils";

export const PEAKS_PER_SECOND = 50;

/** Per-window peak levels from raw mono float32 samples. */
export function peaksFromSamples(samples: Float32Array, sampleRate: number, perSecond = PEAKS_PER_SECOND): Float32Array {
  const win = Math.max(1, Math.round(sampleRate / perSecond));
  const out = new Float32Array(Math.ceil(samples.length / win));
  for (let i = 0; i < out.length; i++) {
    let m = 0;
    for (let j = i * win; j < Math.min(samples.length, (i + 1) * win); j++) m = Math.max(m, Math.abs(samples[j]!));
    out[i] = m;
  }
  return out;
}

/** Beat times (seconds) of an audio file; [] on any failure. */
export function detectMusicBeats(file: string, timeoutMs = 30_000): Promise<number[]> {
  const RATE = 8000;
  return new Promise((resolve) => {
    if (!ffmpegBin) { resolve([]); return; }
    const proc = spawn(ffmpegBin, ["-hide_banner", "-nostats", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { stdio: ["ignore", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => { proc.kill("SIGKILL"); resolve([]); }, timeoutMs);
    proc.stdout.on("data", (c: Buffer) => chunks.push(c));
    proc.on("error", () => { clearTimeout(timer); resolve([]); });
    proc.on("close", () => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
      resolve(detectOnsets(peaksFromSamples(samples, RATE), PEAKS_PER_SECOND, { minGapSec: 0.35, sensitivity: 1.2 }).map((t) => Math.round(t * 1000) / 1000));
    });
  });
}
