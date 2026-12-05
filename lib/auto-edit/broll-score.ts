// Auto Edit — scoring each B-roll insert against its sentence (PRD risk #1:
// "AI B-roll that doesn't match the sentence", the reason stock B-roll was
// removed on 2026-11-21). One Gemini call looks at a frame of every generated
// insert next to the line it illustrates and scores the match 0-100; inserts
// below the threshold are dropped and their slot plays the speaker instead.
// A failed call keeps everything (the old behaviour).

import fs from "fs";
import path from "path";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { geminiJson } from "@/lib/autoclip-ai/gemini";
import { runFFmpegArgs, ffmpegInputArgs } from "@/utils/ffmpeg-render";

/** Below this the picture doesn't show what is being said. */
export const BROLL_MIN_SCORE = 55;

const scoreSchema = z.object({
  scores: z.array(z.object({ index: z.number().int().min(0), score: z.number().min(0).max(100), why: z.string().max(120).optional() })).max(20),
});

export function buildScorePrompt(items: { sentence: string }[]): string {
  return `Each image above is a cutaway (B-roll) that will be shown while the speaker says a line. In order, the lines are:
${items.map((it, i) => `  ${i}: "${it.sentence.slice(0, 160)}"`).join("\n")}

Score each image 0-100 for how well it illustrates ITS line for a viewer: 80+ clearly shows the idea, 50-79 loosely related, under 50 unrelated, confusing, distorted, or with garbled text/faces.
Return JSON {"scores":[{"index":0,"score":72,"why":"<few words>"}]}.`;
}

/** Indexes to keep: scored at/above the threshold, or not scored at all. */
export function keptIndexes(count: number, scores: { index: number; score: number }[] | null, min = BROLL_MIN_SCORE): number[] {
  const byIndex = new Map((scores ?? []).map((s) => [s.index, s.score]));
  return Array.from({ length: count }, (_, i) => i).filter((i) => !byIndex.has(i) || byIndex.get(i)! >= min);
}

/** Scores inserts (video URLs or paths). Null when scoring isn't possible. */
export async function scoreBroll(items: { input: string; sentence: string }[], tmp: string): Promise<{ index: number; score: number; why?: string }[] | null> {
  if (items.length === 0) return [];
  try {
    const frames = await Promise.all(items.map(async (it, i) => {
      const out = path.join(tmp, `broll-score-${i}.jpg`);
      await runFFmpegArgs(["-y", "-ss", "0.8", ...ffmpegInputArgs(it.input), "-frames:v", "1", "-vf", "scale=-2:480", "-q:v", "4", out], 30_000);
      const data = fs.readFileSync(out).toString("base64");
      fs.rmSync(out, { force: true });
      return { inlineData: { mimeType: "image/jpeg", data } };
    }));
    const answer = await geminiJson({
      label: "auto-edit-broll-score",
      parts: [...frames, buildScorePrompt(items)],
      schema: scoreSchema,
      timeoutMs: 45_000,
      temperature: 0.1,
    });
    return answer?.scores ?? null;
  } catch (err) {
    logger.warn("auto-edit", "B-roll scoring skipped", err);
    return null;
  }
}
