// The colour look of a video clip as a short list of GPU operations, parsed
// from the SAME ffmpeg filter strings the export runs (FILTER_PRESETS[..]
// .ffmpeg + adjustFilters). The WebGL preview (app/dashboard/editor/engine)
// applies these in order, so preview and export share one definition
// instead of a hand-tuned CSS look (editor Phase 3).
//
// Supported: eq (brightness/contrast/saturation), colorbalance (shadows /
// midtones / highlights per channel), hue=s=0 (greyscale). Anything else in
// a chain is skipped by the preview (the export still runs it).

import type { VideoClip } from "./types";
import { FILTER_PRESETS } from "./types";
import { adjustFilters } from "./video-look";

export type GlOp =
  | { kind: "eq"; brightness: number; contrast: number; saturation: number }
  | { kind: "colorbalance"; shadows: [number, number, number]; mids: [number, number, number]; highlights: [number, number, number] }
  | { kind: "gray" }
  | { kind: "sharpen"; amount: number }
  | { kind: "vignette"; angle: number };

/** The most operations the shader runs (extra ones are dropped). */
export const MAX_GL_OPS = 6;

function params(body: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const part of body.split(":")) {
    const [k, v] = part.split("=");
    if (k && v !== undefined && Number.isFinite(Number(v))) m.set(k.trim(), Number(v));
  }
  return m;
}

/** Parses an ffmpeg filter chain ("a=..,b=..") into the ops the shader knows. */
export function parseGlOps(chain: string): GlOp[] {
  const ops: GlOp[] = [];
  for (const raw of chain.split(",")) {
    const f = raw.trim();
    const eqAt = f.indexOf("=");
    const name = eqAt === -1 ? f : f.slice(0, eqAt);
    const p = params(eqAt === -1 ? "" : f.slice(eqAt + 1));
    if (name === "eq") {
      ops.push({ kind: "eq", brightness: p.get("brightness") ?? 0, contrast: p.get("contrast") ?? 1, saturation: p.get("saturation") ?? 1 });
    } else if (name === "colorbalance") {
      const g = (k: string) => p.get(k) ?? 0;
      ops.push({
        kind: "colorbalance",
        shadows: [g("rs"), g("gs"), g("bs")],
        mids: [g("rm"), g("gm"), g("bm")],
        highlights: [g("rh"), g("gh"), g("bh")],
      });
    } else if (name === "hue" && p.get("s") === 0) {
      ops.push({ kind: "gray" });
    } else if (name === "unsharp") {
      // Positional: luma_msize_x:luma_msize_y:luma_amount:...
      const amount = Number(f.slice(eqAt + 1).split(":")[2]);
      if (Number.isFinite(amount)) ops.push({ kind: "sharpen", amount });
    } else if (name === "vignette") {
      ops.push({ kind: "vignette", angle: p.get("angle") ?? Math.PI / 5 });
    }
  }
  return ops;
}

/** Filter preset + fine-tune of a clip, in export order. */
export function clipGlOps(clip: Pick<VideoClip, "filter" | "adjust">): GlOp[] {
  const preset = FILTER_PRESETS[clip.filter ?? "none"].ffmpeg;
  const chain = [preset, ...adjustFilters(clip.adjust)].filter(Boolean).join(",");
  return chain ? parseGlOps(chain).slice(0, MAX_GL_OPS) : [];
}
