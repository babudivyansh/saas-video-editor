// Auto Edit — the vision pass (PRD "Understand"). Gemini watches a small
// 1 fps, 360p, silent proxy of the whole take (≤ 3 min) once and says, per
// shot: what it is (talking head, two people, screen recording, product…),
// where the faces / screen / product are, and whether the lighting is off.
// With the diarized transcript it also says which on-screen person each
// speaker is, so a podcast edit can follow whoever is talking.
//
// The proxy upload starts while the take is being transcribed; the question
// is asked once the words are in. Any failure returns null: the edit is then
// planned from the transcript alone, as before.

import fs from "fs";
import path from "path";
import { z } from "zod";
import { GoogleAIFileManager, FileState } from "@google/generative-ai/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { runFFmpegArgs, ffmpegInputArgs } from "@/utils/ffmpeg-render";
import { geminiJson } from "@/lib/autoclip-ai/gemini";
import { fromBox2d } from "@/lib/autoclip-ai/scene-vision";
import type { NormBox } from "@/lib/autoclip-ai/types";
import type { WordTiming } from "@/utils/elevenlabs";

/** The vision pass's first-choice model (falls back to the usual Flash-Lite). */
export const VISION_MODEL = "gemini-3.5-flash";

export const VISION_SHOT_TYPES = ["talking_head", "two_people", "group", "screen", "product", "other"] as const;
export type VisionShotType = (typeof VISION_SHOT_TYPES)[number];
export const LIGHTING = ["ok", "dark", "bright", "backlit"] as const;

export interface VisionShot {
  startSec: number;
  endSec: number;
  type: VisionShotType;
  lighting: (typeof LIGHTING)[number];
  /** Faces left to right, frame fractions. */
  faces: NormBox[];
  screen?: NormBox;
  product?: NormBox;
}

/** Something the speaker points at on screen ("click this button") — Tutorial draws a circle on it. */
export interface VisionPointer {
  t: number;
  box: NormBox;
  label: string;
}

export interface TakeVision {
  shots: VisionShot[];
  /** Diarized speaker label → which face (0 = leftmost) they are on screen. */
  speakerFace: Record<string, number>;
  pointers: VisionPointer[];
}

const box2d = z.array(z.number().min(0).max(1000)).length(4);
const visionSchema = z.object({
  shots: z.array(z.object({
    start: z.number().min(0),
    end: z.number().min(0),
    type: z.enum(VISION_SHOT_TYPES),
    lighting: z.enum(LIGHTING).catch("ok"),
    faces: z.array(box2d).max(6).catch([]),
    screen_box: box2d.nullish(),
    product_box: box2d.nullish(),
  })).max(40),
  speaker_face: z.record(z.string(), z.number().int().min(0).max(5)).catch({}),
  pointers: z.array(z.object({ t: z.number().min(0), box: box2d, label: z.string().max(40) })).max(12).catch([]),
});

/** Speakers with a real share of the talking (≥ 8 words): stray diarization labels don't count. */
export function speakerCount(words: WordTiming[]): number {
  const counts = new Map<string, number>();
  for (const w of words) if (w.speaker) counts.set(w.speaker, (counts.get(w.speaker) ?? 0) + 1);
  const real = [...counts.values()].filter((n) => n >= 8).length;
  return Math.max(1, real);
}

/** Speaker turns ("speaker_0 3.2-9.8s: first words…"), the cue Gemini maps to faces. */
export function speakerTurns(words: WordTiming[], max = 12): string[] {
  const turns: { speaker: string; start: number; end: number; text: string[] }[] = [];
  for (const w of words) {
    if (!w.speaker) continue;
    const last = turns[turns.length - 1];
    if (last && last.speaker === w.speaker) { last.end = w.end; if (last.text.length < 8) last.text.push(w.word); }
    else turns.push({ speaker: w.speaker, start: w.start, end: w.end, text: [w.word] });
  }
  return turns
    .filter((t) => t.end - t.start >= 1500)
    .slice(0, max)
    .map((t) => `${t.speaker} ${(t.start / 1000).toFixed(1)}-${(t.end / 1000).toFixed(1)}s: ${t.text.join(" ")}…`);
}

/** The transcript as timed lines (~one per 8 words), so the model knows what is said when. */
export function timedTranscript(words: WordTiming[], maxChars = 1800): string {
  const lines: string[] = [];
  for (let i = 0; i < words.length; i += 8) {
    const chunk = words.slice(i, i + 8);
    lines.push(`${(chunk[0]!.start / 1000).toFixed(1)}s: ${chunk.map((w) => w.word).join(" ")}`);
  }
  let out = "";
  for (const l of lines) { if (out.length + l.length > maxChars) break; out += `${l}\n`; }
  return out.trimEnd();
}

export function buildVisionPrompt(durationSec: number, words: WordTiming[]): string {
  const turns = speakerCount(words) > 1 ? speakerTurns(words) : [];
  return `This is a ${durationSec.toFixed(0)}-second video (1 frame per second) that will be edited into a social video.
Split it into shots (a new shot when the framing or content changes) and for EACH shot give:
- "type": "talking_head" (one person to camera), "two_people", "group", "screen" (screen recording, slides or a UI fills the frame), "product" (an object or demo is the focus), or "other".
- "lighting": "ok", "dark" (underexposed), "bright" (blown out) or "backlit" (face darker than the background).
- "faces": a box per visible face, ordered LEFT to RIGHT.
- "screen_box" when a screen/UI is visible, "product_box" when a product is the focus.
Boxes are [ymin, xmin, ymax, xmax] on a 0-1000 scale.
${turns.length ? `
Several people talk. These are the diarized speaker turns:
${turns.join("\n")}
Give "speaker_face": which face index (0 = leftmost) each speaker label is, judged by who is talking (mouth moving) during their turns.` : `Give "speaker_face": {}.`}
What is said, with times:
${timedTranscript(words)}

Give "pointers": moments where the speaker refers to a specific thing ON SCREEN ("click this button", "look at the menu on the left", "this part here"), with the time "t" in seconds when they say it, the "box" of that thing where it is visible in the frame at or near that time (within a few seconds), and a 1-3 word "label". Include every such reference you can locate on screen; empty only when nothing said can be found in the picture.

Return JSON {"shots":[{"start":0,"end":7.5,"type":"talking_head","lighting":"ok","faces":[[...]]}],"speaker_face":{},"pointers":[]}.`;
}

/** Gemini's answer → clean shots: clamped to the take, sorted, gaps closed. */
export function parseVision(raw: z.infer<typeof visionSchema>, durationSec: number, speakers: string[]): TakeVision {
  const shots: VisionShot[] = raw.shots
    .map((s) => ({
      startSec: Math.max(0, Math.min(durationSec, s.start)),
      endSec: Math.max(0, Math.min(durationSec, s.end)),
      type: s.type,
      lighting: s.lighting,
      faces: s.faces.map((b) => fromBox2d(b)).filter((b): b is NormBox => Boolean(b)).sort((a, b) => a.x - b.x),
      ...(fromBox2d(s.screen_box) ? { screen: fromBox2d(s.screen_box)! } : {}),
      ...(fromBox2d(s.product_box) ? { product: fromBox2d(s.product_box)! } : {}),
    }))
    .filter((s) => s.endSec - s.startSec >= 0.5)
    .sort((a, b) => a.startSec - b.startSec);
  for (let i = 1; i < shots.length; i++) shots[i].startSec = Math.max(shots[i].startSec, shots[i - 1].endSec);
  const speakerFace = Object.fromEntries(Object.entries(raw.speaker_face).filter(([k]) => speakers.includes(k)));
  const pointers = raw.pointers
    .map((p) => ({ t: p.t, box: fromBox2d(p.box), label: p.label.trim() }))
    .filter((p): p is VisionPointer => Boolean(p.box) && p.t <= durationSec && p.label.length > 0);
  return { shots, speakerFace, pointers };
}

/** The shot covering a source second. */
export function shotAt(vision: TakeVision | null | undefined, sec: number): VisionShot | null {
  return vision?.shots.find((s) => sec >= s.startSec && sec < s.endSec) ?? null;
}

/** Horizontal centre of the main face over the take (for cropping a landscape take into 9:16). */
export function mainFaceX(vision: TakeVision | null | undefined): number | undefined {
  const xs: { x: number; w: number }[] = [];
  for (const s of vision?.shots ?? []) {
    const f = s.faces.length === 1 ? s.faces[0] : null;
    if (f) xs.push({ x: f.x + f.w / 2, w: s.endSec - s.startSec });
  }
  if (xs.length === 0) return undefined;
  const total = xs.reduce((a, b) => a + b.w, 0);
  return Math.round((xs.reduce((a, b) => a + b.x * b.w, 0) / total) * 1000) / 1000;
}

/** A one-line-per-shot summary for the planner prompt. */
export function visionSummary(vision: TakeVision | null | undefined): string | null {
  if (!vision?.shots.length) return null;
  return vision.shots.slice(0, 20).map((s) => `${s.startSec.toFixed(1)}-${s.endSec.toFixed(1)}s ${s.type.replace("_", " ")}${s.lighting !== "ok" ? ` (${s.lighting})` : ""}`).join("; ");
}

async function waitActive(fm: GoogleAIFileManager, name: string, deadlineMs = 90_000): Promise<boolean> {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    const f = await fm.getFile(name);
    if (f.state === FileState.ACTIVE) return true;
    if (f.state === FileState.FAILED) return false;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

/**
 * Starts the proxy + upload now; the returned `ask(words)` runs the question
 * once the transcript is ready. Both halves fail soft (null).
 */
export function startVision(srcPath: string, durationSec: number, tmp: string): { ask: (words: WordTiming[]) => Promise<TakeVision | null> } {
  if (!env.GEMINI_API_KEY) return { ask: async () => null };
  const fm = new GoogleAIFileManager(env.GEMINI_API_KEY);
  const uploaded = (async () => {
    const proxy = path.join(tmp, "vision-proxy.mp4");
    await runFFmpegArgs([
      "-y", ...ffmpegInputArgs(srcPath), "-t", String(Math.min(durationSec, 200)),
      "-an", "-vf", "fps=1,scale=-2:360", "-c:v", "libx264", "-preset", "veryfast", "-crf", "32", "-movflags", "+faststart", proxy,
    ], 120_000);
    const up = await fm.uploadFile(proxy, { mimeType: "video/mp4", displayName: "auto-edit-vision" });
    fs.rmSync(proxy, { force: true });
    if (!(await waitActive(fm, up.file.name))) { await fm.deleteFile(up.file.name).catch(() => {}); return null; }
    return up.file;
  })().catch((err) => { logger.warn("auto-edit", "vision upload failed", err); return null; });

  return {
    ask: async (words) => {
      const file = await uploaded;
      if (!file) return null;
      try {
        const answer = await geminiJson({
          label: "auto-edit-vision",
          parts: [{ fileData: { mimeType: "video/mp4", fileUri: file.uri } }, buildVisionPrompt(durationSec, words)],
          schema: visionSchema,
          timeoutMs: 90_000,
          temperature: 0.1,
          // Finding what the speaker points at needs the full Flash model (Flash-Lite returned no pointers in testing).
          primaryModel: VISION_MODEL,
        });
        if (!answer) return null;
        const speakers = [...new Set(words.map((w) => w.speaker).filter((s): s is string => Boolean(s)))];
        return parseVision(answer, durationSec, speakers);
      } catch (err) {
        logger.warn("auto-edit", "vision pass failed", err);
        return null;
      } finally {
        await fm.deleteFile(file.name).catch(() => {});
      }
    },
  };
}
