import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { DetectModerationLabelsCommand } from "@aws-sdk/client-rekognition";
import { rekognition } from "@/lib/reframe";
import { runFFmpegArgs } from "@/utils/ffmpeg-render";

// Looks at pictures before a clip is made and at several frames of it
// afterwards. Unlike the library's upload scan, a scan that can't run is an
// error here: nothing AI-made is shown, or paid for, unchecked.

export interface ScanLabel { name: string; confidence: number }
export interface ScanResult { flagged: boolean; labels: ScanLabel[] }

const FLAG_AT = 80;
const FRAMES = 5;
/** Ordinary on a Reel; the provider's own filter handles the rest. */
const ALLOWED = new Set(["Alcohol", "Alcoholic Beverages", "Drinking", "Gambling", "Smoking", "Tobacco", "Drugs & Tobacco", "Swimwear or Underwear", "Female Swimwear or Underwear", "Male Swimwear or Underwear", "Rude Gestures", "Middle Finger"]);

export function judge(labels: ScanLabel[]): ScanResult {
  return { flagged: labels.some((l) => l.confidence >= FLAG_AT && !ALLOWED.has(l.name)), labels };
}

export async function scanImage(buffer: Buffer): Promise<ScanResult> {
  // Rekognition takes at most 5 MB of image bytes.
  const Bytes = await sharp(buffer).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const res = await rekognition.send(new DetectModerationLabelsCommand({ Image: { Bytes }, MinConfidence: 60 }));
  return judge((res.ModerationLabels ?? []).flatMap((l) => (l.Name && typeof l.Confidence === "number" ? [{ name: l.Name, confidence: l.Confidence }] : [])));
}

/** Where to look: evenly through the clip, never the very first or last instant. */
export function frameTimes(durationSec: number, count = FRAMES): number[] {
  return Array.from({ length: count }, (_, i) => Number(((durationSec * (i + 0.5)) / count).toFixed(2)));
}

export async function scanVideo(file: string, durationSec: number, dir: string): Promise<ScanResult> {
  // A 45-second clip gets one look every 5 seconds.
  const times = frameTimes(durationSec, Math.max(FRAMES, Math.ceil(durationSec / 5)));
  const frames: string[] = [];
  for (const [i, t] of times.entries()) {
    const out = path.join(dir, `scan-${i}.jpg`);
    await runFFmpegArgs(["-y", "-ss", String(t), "-i", file, "-frames:v", "1", "-q:v", "4", out], 60_000);
    frames.push(out);
  }
  const results = await Promise.all(frames.map(async (f) => scanImage(await fs.readFile(f))));
  const best = new Map<string, number>();
  for (const l of results.flatMap((r) => r.labels)) best.set(l.name, Math.max(best.get(l.name) ?? 0, l.confidence));
  return judge([...best].map(([name, confidence]) => ({ name, confidence })));
}
