// Auto Edit — the user's own B-roll clips (PRD source order: "user's own
// extra clips → AI image-to-motion → AI video"). Each clip is described once
// by Gemini from a frame so the planner can match it to what is said; a video
// clip is placed cropped to fill the frame, an image gets the same slow camera
// move as generated stills.

import fs from "fs";
import path from "path";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { geminiJson } from "@/lib/autoclip-ai/gemini";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { ffmpegInputArgs, runFFmpegArgs } from "@/utils/ffmpeg-render";
import type { OwnClip } from "./plan";

export interface OwnAsset {
  id: string;
  kind: "video" | "image";
  name: string;
  s3Key: string;
  width: number | null;
  height: number | null;
  duration: number | null;
}

/** Crop (source fractions) that fills a frame of `frameAspect` from a source of `srcAspect`, centred. */
export function fillCrop(srcAspect: number, frameAspect: number): { x: number; y: number; w: number; h: number } | null {
  if (!(srcAspect > 0) || Math.abs(srcAspect - frameAspect) < 0.02) return null;
  const r = (n: number) => Math.round(n * 1000) / 1000;
  if (srcAspect > frameAspect) {
    const w = r(frameAspect / srcAspect);
    return { x: r((1 - w) / 2), y: 0, w, h: 1 };
  }
  const h = r(srcAspect / frameAspect);
  return { x: 0, y: r((1 - h) / 2), w: 1, h };
}

const describeSchema = z.object({ clips: z.array(z.object({ index: z.number().int().min(0), description: z.string().max(120) })).max(10) });

export async function loadOwnAssets(userId: string, ids: string[]): Promise<OwnAsset[]> {
  if (!ids.length) return [];
  const rows = await prisma.asset.findMany({
    where: { id: { in: ids }, userId, archivedAt: null, kind: { in: ["video", "image"] } },
    select: { id: true, kind: true, name: true, s3Key: true, width: true, height: true, duration: true },
  });
  return ids.flatMap((id) => rows.filter((r) => r.id === id).map((r) => ({ ...r, kind: r.kind as "video" | "image" })));
}

/** One short description per clip (falls back to the file name). */
export async function describeOwnClips(assets: OwnAsset[], tmp: string): Promise<OwnClip[]> {
  const fallback = assets.map((a) => ({ assetId: a.id, description: a.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 80) }));
  if (!assets.length) return [];
  try {
    const frames = await Promise.all(assets.map(async (a, i) => {
      const out = path.join(/*turbopackIgnore: true*/ tmp, `own-${i}.jpg`);
      const url = await getAssetReadUrl(a.s3Key, 600);
      await runFFmpegArgs(["-y", ...(a.kind === "video" ? ["-ss", String(Math.min(1, (a.duration ?? 2) / 2))] : []), ...ffmpegInputArgs(url), "-frames:v", "1", "-vf", "scale=-2:360", "-q:v", "5", out], 30_000);
      const data = fs.readFileSync(out).toString("base64");
      fs.rmSync(out, { force: true });
      return { inlineData: { mimeType: "image/jpeg", data } };
    }));
    const answer = await geminiJson({
      label: "auto-edit-own-broll",
      parts: [...frames, `Describe what each image above shows in 4-10 plain words, in order (index 0 first), so an editor can match it to a sentence. JSON {"clips":[{"index":0,"description":"..."}]}.`],
      schema: describeSchema,
      timeoutMs: 30_000,
      temperature: 0.2,
    });
    if (!answer) return fallback;
    return assets.map((a, i) => ({ assetId: a.id, description: answer.clips.find((c) => c.index === i)?.description.trim() || fallback[i]!.description }));
  } catch (err) {
    logger.warn("auto-edit", "own B-roll description skipped", err);
    return fallback;
  }
}
