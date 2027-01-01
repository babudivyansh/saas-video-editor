// Pure TimelineDoc → ffmpeg argument builder. No I/O here except reading the
// font map — callers pass local file paths for every asset and pre-written
// drawtext textfiles, so this stays unit-testable without running ffmpeg.
//
// Pipeline shape:
//   video: per-clip trim → fps/scale-cover-crop/setsar normalize → black gap
//          fillers → concat → chained drawtext overlays (enable windows)
//   audio: per-clip atrim/volume (anullsrc for silent sources & gaps) →
//          concat → amix with adelay'ed music track
//
// Known repo gotchas respected: explicit fontfile (Windows needs it), no
// vstack, textfile= instead of inline text escaping.

import fs from "fs";
import { logger } from "@/lib/logger";
import path from "path";
import type { CleanVoice, FocusKeyframe, TextClip, TimelineDoc, TransitionPreset, VideoClip } from "./types";
import { EXPORT_SIZES } from "./types";
import {
  docDimensions,
  EFFECT_PRESETS,
  FILTER_PRESETS,
  transitionDuration,
  TRANSITION_PRESETS,
} from "./types";
import { docDuration, exportView, placeAnimates, placeExpr, videoSegments, type PlacedClip, type PlaceProp } from "./doc-utils";
import { clipDuckSegments, musicVolumeFilter, speechRangesFromCaptions } from "./music-envelope";
import { keyframeExpr } from "./keyframes";
import { adjustFilters, needsWrapping, wrappedEffect } from "./video-look";
import { buildTextAss, needsShaping } from "./text-ass";
import { buildCaptionFilterChain, type CaptionTrack } from "@/lib/captions/engine";

export interface ClipInput {
  /** local downloaded file path */
  filePath: string;
  /** whether the source file has an audio stream (probed at download time) */
  hasAudio: boolean;
  /** still image (drawn with -loop 1 instead of decoded as a video stream) */
  isImage?: boolean;
  /**
   * VP9 with an alpha channel (a cut-out from video background removal).
   * ffmpeg's native vp9 decoder drops alpha, so these are decoded by libvpx.
   */
  vp9Alpha?: boolean;
}

/** Reads `ffmpeg -i` stderr for what an input needs (render-job.ts probes each download). */
export function parseProbe(stderr: string): { hasAudio: boolean; vp9Alpha: boolean } {
  return {
    hasAudio: /Stream #\d+:\d+.*Audio/.test(stderr),
    vp9Alpha: /Stream #\d+:\d+.*Video: vp9/.test(stderr) && /alpha_mode\s*:\s*1/i.test(stderr),
  };
}

export interface FiltergraphInput {
  doc: TimelineDoc;
  /** assetId → downloaded local file info */
  assets: Map<string, ClipInput>;
  /** textClipId → the file writeTextFiles made for it: plain text for drawtext, or an .ass shared by shaped clips */
  textFiles: Map<string, string>;
  /** path to a generated ASS file covering the plain (non-template) caption cues; omitted when there are none */
  captionAssPath?: string;
  /** Template-styled caption cues, one engine track per template (lib/captions/engine). */
  captionTemplateTracks?: { track: CaptionTrack; assPath: string }[];
  /** Free-tier output treatment: cap the short edge at 720p and burn a
   * "Clipiro" corner watermark. Decided by the caller from the user's tier. */
  watermark?: boolean;
  /** Multiplies the doc's frame on every side (2 = 4K; export-quality.ts). Captions must be built for the same frame. */
  scale?: number;
  outputPath: string;
}

export interface FiltergraphResult {
  args: string[];
  /** the full -filter_complex expression (also written by caller if too long) */
  filterComplex: string;
  durationSec: number;
}

// Platform font map for drawtext. fontfile is REQUIRED on Windows — without
// it drawtext fails to locate fonts (confirmed failure mode in this repo).
const FONT_FILES: Record<string, { win: string; linux: string[]; mac: string }> = {
  Arial: {
    win: "C:/Windows/Fonts/arial.ttf",
    linux: ["/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"],
    mac: "/Library/Fonts/Arial.ttf",
  },
  Impact: {
    win: "C:/Windows/Fonts/impact.ttf",
    linux: ["/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"],
    mac: "/Library/Fonts/Impact.ttf",
  },
  "Times New Roman": {
    win: "C:/Windows/Fonts/times.ttf",
    linux: ["/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"],
    mac: "/Library/Fonts/Times New Roman.ttf",
  },
};

// Google Fonts bundled as static files (public/fonts) rather than relying on
// an OS install — same file on every platform, so all three candidate lists
// just point at the one bundled path.
const BUNDLED_FONTS: Record<string, string> = {
  Poppins: path.join(process.cwd(), "public/fonts/Poppins-Bold.ttf"),
  Montserrat: path.join(process.cwd(), "public/fonts/Montserrat.ttf"),
  "Bebas Neue": path.join(process.cwd(), "public/fonts/BebasNeue-Regular.ttf"),
  Oswald: path.join(process.cwd(), "public/fonts/Oswald.ttf"),
  "Playfair Display": path.join(process.cwd(), "public/fonts/PlayfairDisplay.ttf"),
  Anton: path.join(process.cwd(), "public/fonts/Anton-Regular.ttf"),
};
for (const [family, file] of Object.entries(BUNDLED_FONTS)) {
  FONT_FILES[family] = { win: file, linux: [file], mac: file };
}

export function resolveFontFile(family: string): string {
  const entry = FONT_FILES[family] ?? FONT_FILES.Arial;
  const candidates =
    process.platform === "win32" ? [entry.win] : process.platform === "darwin" ? [entry.mac] : entry.linux;
  // turbopackIgnore: `c` comes from a lookup keyed by an arbitrary family, so
  // the output-file tracer can't bound it and traced the whole project. The
  // bundled fonts reach the standalone build as public/ (scripts/postbuild.js).
  for (const c of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ c)) return c;
  }
  // A bundled Google Font (public/fonts/*.ttf) missing at its expected,
  // process.cwd()-relative path is exactly the failure mode that once took
  // ffmpeg binary resolution down in prod (see utils/ffmpeg-render.ts's
  // resolveFfmpegBin comment) — log loudly here too, before falling through
  // to a substitute font, so a wrong-looking render is traceable instead of
  // silently "close enough".
  logger.warn("editor-render", `font "${family}" not found at its expected path, falling back to Arial`, {
    triedCandidates: candidates,
    cwd: process.cwd(),
  });
  // Last-resort fallbacks across platforms
  const fallbacks = [
    FONT_FILES.Arial.win,
    ...FONT_FILES.Arial.linux,
    FONT_FILES.Arial.mac,
  ];
  for (const f of fallbacks) if (fs.existsSync(f)) return f;
  throw new Error(
    `No usable font file found for "${family}" (tried: ${[...candidates, ...fallbacks].join(", ")}; cwd: ${process.cwd()})`,
  );
}

/** Burns an ASS file with the bundled fonts and complex shaping. */
function assFilter(assPath: string): string {
  const fontsDir = path.join(process.cwd(), "public/fonts");
  return `ass=filename='${escapeFilterPath(assPath)}':fontsdir='${escapeFilterPath(fontsDir)}':shaping=complex`;
}

/** Escape a path for use inside a filtergraph option value. */
export function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:");
}

const num = (n: number) => Number(n.toFixed(4));

// Colours go into the filtergraph unquoted, where ":" and "," are syntax: a
// colour like "#fff:textfile=/proc/self/environ" would add a drawtext option.
// validateDoc already enforces #rrggbb; this keeps the sink safe regardless.
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function hex(c: string): string {
  if (!HEX_COLOR.test(c)) throw new Error("invalid colour in editor doc");
  return c;
}

/**
 * atempo only accepts 0.5–2.0 per instance; chain instances to reach any
 * speed in our 0.25–4 range (e.g. 4x = atempo=2,atempo=2).
 */
function atempoChain(speed: number): string {
  const parts: number[] = [];
  let s = speed;
  while (s > 2) {
    parts.push(2);
    s /= 2;
  }
  while (s < 0.5) {
    parts.push(0.5);
    s /= 0.5;
  }
  parts.push(s);
  return parts.map((p) => `atempo=${num(p)}`).join(",");
}

/**
 * "fill": cover the frame, cropping the overflow. focusX/focusY pick which
 * part survives (0.5 = centre, the old fixed behaviour, which keeps crop's
 * own centring so existing exports are byte-identical).
 */
export function fillFilters(clip: Pick<VideoClip, "focusX" | "focusY" | "focusKeyframes">, W: number, H: number): string[] {
  const scale = `scale=${W}:${H}:force_original_aspect_ratio=increase`;
  // Smart reframe: the focus point moves. The chain has been re-timed to
  // clip-local seconds by now (setpts), so `t` is the keyframes' own clock.
  const kfs = clip.focusKeyframes;
  if (kfs && kfs.length > 0) {
    return [scale, `crop=${W}:${H}:x='(in_w-out_w)*(${focusExpr(kfs, "x")})':y='(in_h-out_h)*(${focusExpr(kfs, "y")})'`];
  }
  const fx = clip.focusX ?? 0.5;
  const fy = clip.focusY ?? 0.5;
  const centred = fx === 0.5 && fy === 0.5;
  return [
    scale,
    centred ? `crop=${W}:${H}` : `crop=${W}:${H}:x=(in_w-out_w)*${num(fx)}:y=(in_h-out_h)*${num(fy)}`,
  ];
}

/** Piecewise-linear ffmpeg expression in clip-local t, the same curve as focusAt(). */
export function focusExpr(kfs: FocusKeyframe[], axis: "x" | "y"): string {
  let expr = String(num(kfs[kfs.length - 1]![axis]));
  for (let i = kfs.length - 2; i >= 0; i--) {
    const a = kfs[i]!;
    const b = kfs[i + 1]!;
    const span = Math.max(1e-6, b.t - a.t);
    expr = `if(lt(t,${num(b.t)}),${num(a[axis])}+(${num(b[axis] - a[axis])})*(t-${num(a.t)})/${num(span)},${expr})`;
  }
  return `if(lt(t,${num(kfs[0]!.t)}),${num(kfs[0]![axis])},${expr})`;
}

/**
 * "fit": the whole video, letterboxed over a blurred, zoomed copy of itself.
 * The blur runs on an eighth-size copy (then scaled back up) so it costs a
 * fraction of a full-resolution boxblur. Ends at `[${label}fit]`.
 */
export function fitStatements(input: string, timing: string[], W: number, H: number, label: string): string[] {
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  const bw = even(W / 8);
  const bh = even(H / 8);
  return [
    `${input}${timing.join(",")},split[${label}s1][${label}s2]`,
    `[${label}s1]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=6:2,scale=${W}:${H},setsar=1[${label}bg]`,
    `[${label}s2]scale=${W}:${H}:force_original_aspect_ratio=decrease,setsar=1[${label}fg]`,
    `[${label}bg][${label}fg]overlay=(W-w)/2:(H-h)/2[${label}fit]`,
  ];
}

export function buildFilterGraph(input: FiltergraphInput): FiltergraphResult {
  const { assets, textFiles, captionAssPath, captionTemplateTracks, outputPath } = input;
  // Track switches (hide/mute) and hidden clips, applied once (idempotent).
  const doc = exportView(input.doc);
  const F = doc.fps ?? 30;
  // Canvas colour for gaps and behind shrunk/rotated clips (ffmpeg takes 0xRRGGBB).
  const BG = (doc.background ?? "#000000").replace("#", "0x");
  const base = docDimensions(doc);
  const scale = input.scale ?? 1;
  const W = base.w * scale;
  const H = base.h * scale;
  const total = docDuration(doc);
  if (total <= 0) throw new Error("Timeline is empty");

  const args: string[] = ["-y"];
  const filters: string[] = [];
  const drawnAss = new Set<string>();

  // ── Inputs: one per unique video/audio asset used ──
  const inputIndex = new Map<string, number>(); // assetId → ffmpeg input index
  let idx = 0;
  const uniqueVideoAssets = [...new Set(doc.tracks.video.map((c) => c.assetId))];
  const uniqueAudioAssets = [...new Set(doc.tracks.audio.map((c) => c.assetId))];
  const uniqueImageAssets = [...new Set(doc.tracks.image.map((c) => c.assetId))];
  const uniqueOverlayAssets = [...new Set(doc.tracks.overlay.map((c) => c.assetId))];
  for (const assetId of [...uniqueVideoAssets, ...uniqueOverlayAssets, ...uniqueAudioAssets, ...uniqueImageAssets]) {
    if (inputIndex.has(assetId)) continue;
    const asset = assets.get(assetId);
    if (!asset) throw new Error(`Missing downloaded asset ${assetId}`);
    // Stills need -loop 1 to behave as an (infinite) video stream; the
    // overlay's own enable window bounds how long it's actually visible.
    if (asset.isImage) args.push("-loop", "1", "-i", asset.filePath);
    else if (asset.vp9Alpha) args.push("-c:v", "libvpx-vp9", "-i", asset.filePath);
    else args.push("-i", asset.filePath);
    inputIndex.set(assetId, idx++);
  }

  // ── Video chain: segments (clips + black gaps) → concat/xfade ──
  const segments = videoSegments(doc);
  if (segments.length === 0) throw new Error("No video segments");
  const segLabels: { v: string; a: string; duration: number; transitionOut?: TransitionPreset; transitionSec?: number }[] = [];

  // xfade requires all inputs to share timebase and pixel format; only pay
  // for the extra normalization when a transition is actually in play.
  const hasTransitions = segments.some(
    (seg, i) =>
      i < segments.length - 1 &&
      seg.kind === "clip" &&
      seg.clip.transitionOut &&
      TRANSITION_PRESETS[seg.clip.transitionOut].xfade !== null,
  );
  const xfadeNormalize = hasTransitions ? [`format=yuv420p`, `settb=AVTB`] : [];

  segments.forEach((seg, i) => {
    const vLabel = `v${i}`;
    const aLabel = `a${i}`;
    if (seg.kind === "gap") {
      filters.push(
        `color=c=${BG}:s=${W}x${H}:r=${F}:d=${num(seg.duration)}${
          xfadeNormalize.length ? "," + xfadeNormalize.join(",") : ""
        }[${vLabel}]`,
      );
      filters.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${num(seg.duration)}[${aLabel}]`);
    } else {
      const clip = seg.clip;
      const n = inputIndex.get(clip.assetId)!;
      const asset = assets.get(clip.assetId)!;
      const speed = clip.speed ?? 1;
      // Timeline duration is fixed; speed changes how much SOURCE is consumed.
      const from = num(clip.srcIn);
      const to = num(clip.srcIn + clip.duration * speed);
      const fadeIn = Math.min(clip.fadeIn ?? 0, clip.duration);
      const fadeOut = Math.min(clip.fadeOut ?? 0, clip.duration);
      const preset = FILTER_PRESETS[clip.filter ?? "none"];
      const effect = EFFECT_PRESETS[clip.effect ?? "none"];

      const timing = clip.freeze
        ? [
            // Freeze frame: one frame at srcIn, held for the clip's length.
            `trim=start=${from}:duration=${num(1 / F)}`,
            `setpts=PTS-STARTPTS`,
            `fps=${F}`,
            `tpad=stop_mode=clone:stop_duration=${num(clip.duration)}`,
            `trim=duration=${num(clip.duration)}`,
          ]
        : [
            `trim=start=${from}:end=${to}`,
            `setpts=PTS-STARTPTS`,
            ...(clip.reverse ? ["reverse", "setpts=PTS-STARTPTS"] : []),
            ...(speed !== 1 ? [`setpts=PTS/${num(speed)}`] : []),
            `fps=${F}`,
            // Production's pinned ffmpeg 6.0 passes `fps` an end time that setpts
            // didn't shift, so it repeats the last frame past the cut and concat
            // pushes every later clip back. Hold each clip to its own length.
            `trim=duration=${num(clip.duration)}`,
          ];
      const look = [`setsar=1`, ...(preset.ffmpeg ? [preset.ffmpeg] : []), ...adjustFilters(clip.adjust)];
      // "fit" needs a split (sharp copy over a blurred one), so it becomes its
      // own statements and the rest of the chain starts from its output label.
      let src = `[${n}:v]`;
      let preChain: string[];
      if (clip.fit === "fit") {
        filters.push(...fitStatements(`[${n}:v]`, timing, W, H, vLabel));
        src = `[${vLabel}fit]`;
        preChain = look;
      } else {
        preChain = [...timing, ...fillFilters(clip, W, H), ...look];
      }
      // Position/size/rotation/flip/opacity (Phase 1): the clip is drawn onto
      // a black frame, so its xfade normalization moves after that overlay.
      const transformed = hasClipTransform(clip);
      const postChain = [
        ...(fadeIn > 0 ? [`fade=t=in:st=0:d=${num(fadeIn)}`] : []),
        ...(fadeOut > 0 ? [`fade=t=out:st=${num(clip.duration - fadeOut)}:d=${num(fadeOut)}`] : []),
        // Some effects (zoompan) emit 30 fps whatever the input; pin the rate.
        ...(F !== 30 && effect.ffmpeg ? [`fps=${F}`] : []),
        ...(transformed ? [] : xfadeNormalize),
      ];
      const outLabel = transformed ? `${vLabel}t` : vLabel;
      if (effect.ffmpeg && needsWrapping(clip)) {
        // Effect on part of the clip and/or below full strength: split, run the
        // effect on one copy, blend it back (lib/editor/video-look.ts).
        filters.push(`${src}${preChain.join(",")}[${vLabel}p]`);
        filters.push(wrappedEffect(effect.ffmpeg(W, H), clip, `[${vLabel}p]`, `[${vLabel}x]`, `${vLabel}fx`));
        filters.push(`[${vLabel}x]${postChain.length ? postChain.join(",") : "null"}[${outLabel}]`);
      } else {
        const vChain = [...preChain, ...(effect.ffmpeg ? [effect.ffmpeg(W, H)] : []), ...postChain];
        filters.push(`${src}${vChain.join(",")}[${outLabel}]`);
      }
      if (transformed) {
        filters.push(...transformStatements(clip, `[${outLabel}]`, W, H, F, `[${vLabel}]`, `${vLabel}tr`, xfadeNormalize, BG));
      }

      if (asset.hasAudio && !clip.muted && clip.volume > 0 && !clip.freeze) {
        const aChain = [
          `atrim=start=${from}:end=${to}`,
          `asetpts=PTS-STARTPTS`,
          ...(clip.reverse ? ["areverse"] : []),
          ...(speed !== 1 ? [atempoChain(speed)] : []),
          `aformat=sample_rates=44100:channel_layouts=stereo`,
          `volume=${num(clip.volume)}`,
          ...(fadeIn > 0 ? [`afade=t=in:st=0:d=${num(fadeIn)}`] : []),
          ...(fadeOut > 0 ? [`afade=t=out:st=${num(clip.duration - fadeOut)}:d=${num(fadeOut)}`] : []),
        ];
        filters.push(`[${n}:a]${aChain.join(",")}[${aLabel}]`);
      } else {
        filters.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${num(clip.duration)}[${aLabel}]`);
      }
    }
    segLabels.push({
      v: `[${vLabel}]`,
      a: `[${aLabel}]`,
      duration: seg.kind === "clip" ? seg.clip.duration : seg.duration,
      transitionOut: seg.kind === "clip" ? seg.clip.transitionOut : undefined,
      transitionSec: seg.kind === "clip" ? transitionDuration(seg.clip) : undefined,
    });
  });

  let videoOut: string;
  let baseAudio: string;
  if (segLabels.length === 1) {
    videoOut = segLabels[0].v;
    baseAudio = segLabels[0].a;
  } else if (!hasTransitions) {
    const interleaved = segLabels.map((s) => `${s.v}${s.a}`).join("");
    filters.push(`${interleaved}concat=n=${segLabels.length}:v=1:a=1[vbase][abase]`);
    videoOut = "[vbase]";
    baseAudio = "[abase]";
  } else {
    // Transitions in play: audio stays one hard-cut concat (timings must not
    // shift), video is folded pairwise — xfade at boundaries with a
    // transition, plain concat otherwise. The outgoing side is first extended
    // with a freeze-frame (tpad) equal to the crossfade duration, so the
    // xfade overlap comes entirely from padding and the output duration is
    // exactly the sum of the segment durations — every downstream enable
    // window and the final -t stay valid.
    filters.push(`${segLabels.map((s) => s.a).join("")}concat=n=${segLabels.length}:v=0:a=1[abase]`);
    baseAudio = "[abase]";

    let acc = segLabels[0].v;
    let accDur = segLabels[0].duration;
    for (let i = 1; i < segLabels.length; i++) {
      const prev = segLabels[i - 1];
      const next = segLabels[i];
      const xfade = prev.transitionOut ? TRANSITION_PRESETS[prev.transitionOut].xfade : null;
      // xfade can't run longer than the incoming segment; skip degenerate cases.
      const dur = Math.min(prev.transitionSec ?? transitionDuration({}), next.duration);
      const out = `[vx${i}]`;
      if (xfade && dur >= 0.1) {
        const padded = `[vpad${i}]`;
        filters.push(`${acc}tpad=stop_mode=clone:stop_duration=${num(dur)}${padded}`);
        filters.push(
          `${padded}${next.v}xfade=transition=${xfade}:duration=${num(dur)}:offset=${num(accDur)}${out}`,
        );
      } else {
        filters.push(`${acc}${next.v}concat=n=2:v=1:a=0${out}`);
      }
      acc = out;
      accDur += next.duration;
    }
    videoOut = acc;
  }

  // ── Text drawn BEHIND the overlay lanes (TextClip.behind) ──
  // Autopilot's "text behind the speaker": the title lands on the main lane,
  // then a cut-out of the speaker (an alpha overlay) is laid over it.
  doc.tracks.text.forEach((t, i) => {
    if (t.behind) drawText(t, i);
  });

  // ── Overlay (picture-in-picture) videos, lowest lane first ──
  // Above the main lane, below images, text and captions.
  const overlayAudio: string[] = [];
  [...doc.tracks.overlay]
    .sort((a, b) => a.lane - b.lane || a.timelineStart - b.timelineStart)
    .forEach((o, i) => {
      const n = inputIndex.get(o.assetId)!;
      const asset = assets.get(o.assetId)!;
      const speed = o.speed ?? 1;
      const from = num(o.srcIn);
      const to = num(o.srcIn + o.duration * speed);
      const fadeIn = Math.min(o.fadeIn ?? 0, o.duration);
      const fadeOut = Math.min(o.fadeOut ?? 0, o.duration);
      // Before the setpts shift this stream's clock starts at 0 (origin 0).
      const place = placedFilters(o, W, 0);
      const chain = [
        `trim=start=${from}:end=${to}`,
        `setpts=PTS-STARTPTS`,
        ...(speed !== 1 ? [`setpts=PTS/${num(speed)}`] : []),
        `fps=${F}`,
        `trim=duration=${num(o.duration)}`,
        ...(o.crop ? [cropFilter(o.crop)] : []),
        ...place.size,
        `setsar=1`,
        ...adjustFilters(o.adjust),
        ...place.look,
        ...(fadeIn > 0 ? [`fade=t=in:st=0:d=${num(fadeIn)}:alpha=1`] : []),
        ...(fadeOut > 0 ? [`fade=t=out:st=${num(o.duration - fadeOut)}:d=${num(fadeOut)}:alpha=1`] : []),
        `setpts=PTS+${num(o.timelineStart)}/TB`,
      ];
      filters.push(`[${n}:v]${chain.join(",")}[ovp${i}]`);
      const out = `[ov${i}]`;
      filters.push(
        `${videoOut}[ovp${i}]overlay=${placedPosition(o)}:` +
          `enable='between(t,${num(o.timelineStart)},${num(o.timelineStart + o.duration)})':eof_action=pass${out}`,
      );
      videoOut = out;
      if (asset.hasAudio && !o.muted && o.volume > 0) {
        const delayMs = Math.round(o.timelineStart * 1000);
        filters.push(
          `[${n}:a]atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS,` +
            (speed !== 1 ? `${atempoChain(speed)},` : "") +
            `aformat=sample_rates=44100:channel_layouts=stereo,volume=${num(o.volume)}` +
            (fadeIn > 0 ? `,afade=t=in:st=0:d=${num(fadeIn)}` : "") +
            (fadeOut > 0 ? `,afade=t=out:st=${num(o.duration - fadeOut)}:d=${num(fadeOut)}` : "") +
            `,adelay=${delayMs}|${delayMs}[ova${i}]`,
        );
        overlayAudio.push(`[ova${i}]`);
      }
    });

  // ── Image/sticker overlays: chained `overlay` with enable windows ──
  // Renders below text so captions stay on top of any sticker/photo overlay.
  doc.tracks.image.forEach((im, i) => {
    if (im.hidden) return; // excluded from export, matching PreviewStage's activeImages filter
    const n = inputIndex.get(im.assetId)!;
    const fadeIn = Math.min(im.fadeIn ?? 0, im.duration);
    const fadeOut = Math.min(im.fadeOut ?? 0, im.duration);
    // A looped still runs on the timeline clock (origin timelineStart).
    const place = placedFilters(im, W, im.timelineStart);
    const procLabel = `[imgproc${i}]`;
    const procChain = [
      ...place.size,
      `format=rgba`,
      ...place.look,
      ...(fadeIn > 0 ? [`fade=t=in:st=${num(im.timelineStart)}:d=${num(fadeIn)}:alpha=1`] : []),
      ...(fadeOut > 0 ? [`fade=t=out:st=${num(im.timelineStart + im.duration - fadeOut)}:d=${num(fadeOut)}:alpha=1`] : []),
    ];
    filters.push(`[${n}:v]${procChain.join(",")}${procLabel}`);

    const outLabel = `[vi${i}]`;
    const overlayArgs = [
      placedPosition(im),
      `enable='between(t,${num(im.timelineStart)},${num(im.timelineStart + im.duration)})'`,
    ];
    filters.push(`${videoOut}${procLabel}overlay=${overlayArgs.join(":")}${outLabel}`);
    videoOut = outLabel;
  });

  // ── Text overlays: chained drawtext with enable windows ──
  // (A `behind` text was already drawn under the overlay lanes, above.)
  doc.tracks.text.forEach((t, i) => {
    if (!t.behind) drawText(t, i);
  });

  function drawText(t: (typeof doc.tracks.text)[number], i: number) {
    if (t.hidden) return; // excluded from export, matching PreviewStage's activeTexts filter
    const textFile = textFiles.get(t.id);
    if (!textFile) throw new Error(`Missing textfile for text clip ${t.id}`);
    // Hindi and other Devanagari text: libass shapes it, drawtext can't. One
    // file draws several clips, so only its first clip adds the filter.
    if (textFile.endsWith(".ass")) {
      if (drawnAss.has(textFile)) return;
      drawnAss.add(textFile);
      filters.push(`${videoOut}${assFilter(textFile)}[vt${i}]`);
      videoOut = `[vt${i}]`;
      return;
    }
    const font = resolveFontFile(t.fontFamily);
    const fontSize = Math.round(t.fontSizePct * H);
    const color = hex(t.color);

    // normalized position → drawtext top-left x. "center" (default) keeps t.x
    // as the midpoint; "left"/"right" instead treat t.x as the anchor edge —
    // this is the one place preview and export intentionally diverge, since
    // the canvas always block-centers on t.x for drag-to-position ergonomics.
    // Keyframed clips: x, y, size and opacity are expressions in t (the same
    // piecewise-linear curve the preview interpolates — lib/editor/keyframes.ts).
    const animated = (t.keyframes?.length ?? 0) > 0;
    const X = animated ? `(${keyframeExpr(t, "x", num)})` : num(t.x);
    const Y = animated ? `(${keyframeExpr(t, "y", num)})` : num(t.y);
    const xExpr =
      t.align === "left" ? `(w*${X})` :
      t.align === "right" ? `(w*${X})-text_w` :
      `(w*${X})-(text_w/2)`;
    const q = (e: string) => (animated ? `'${e}'` : e);

    const baseParts = [
      `textfile='${escapeFilterPath(textFile)}'`,
      `fontfile='${escapeFilterPath(font)}'`,
      animated ? `fontsize='${num(t.fontSizePct * H)}*(${keyframeExpr(t, "scale", num)})'` : `fontsize=${fontSize}`,
      `fontcolor=${color}`,
      `x=${q(xExpr)}`,
      `y=${q(`(h*${Y})-(text_h/2)`)}`,
      `enable='between(t,${num(t.timelineStart)},${num(t.timelineStart + t.duration)})'`,
    ];
    if (t.bgColor) baseParts.push(`box=1`, `boxcolor=${hex(t.bgColor)}@0.75`, `boxborderw=${Math.max(1, Math.round(14 * scale))}`);
    if (t.strokeColor) {
      const strokeW = Math.max(1, Math.round((t.strokeWidthPct ?? 0.01) * H));
      baseParts.push(`borderw=${strokeW}`, `bordercolor=${hex(t.strokeColor)}`);
    }
    if (t.shadow) {
      baseParts.push(
        `shadowx=${Math.round(t.shadow.offsetXPct * W)}`,
        `shadowy=${Math.round(t.shadow.offsetYPct * H)}`,
        `shadowcolor=${hex(t.shadow.color)}@${num(t.shadow.opacity)}`,
      );
    }
    baseParts.push(animated ? `alpha='${keyframeExpr(t, "opacity", num)}'` : `alpha=${num(t.opacity ?? 1)}`); // alpha=1 is drawtext's own default — a no-op for docs that never set opacity
    // Only emit line_spacing when the doc explicitly sets lineHeight — drawtext's
    // own default (no param) is what every pre-existing doc already rendered
    // with, so defaulting this to 1.2 here would silently reflow legacy exports.
    if (t.lineHeight !== undefined) {
      const lineSpacing = Math.round((t.lineHeight - 1) * fontSize);
      if (lineSpacing !== 0) baseParts.push(`line_spacing=${lineSpacing}`);
    }

    // Faux-bold: none of the 9 whitelisted fonts ship a bold .ttf, so "Bold"
    // instead redraws the same glyphs offset by ~1-2px — the overlapping
    // strokes read as heavier weight. Skipped when an explicit stroke is
    // already set (the stroke itself already thickens the glyph edges, and
    // stacking both looks smudged).
    if (t.bold && !t.strokeColor) {
      const offset = Math.max(1, Math.round(fontSize * 0.02));
      const offsetParts = baseParts.map((p) => (p.startsWith("x=") ? `x=${q(`${xExpr}+${offset}`)}` : p));
      filters.push(`${videoOut}drawtext=${offsetParts.join(":")}[vtb${i}]`);
      videoOut = `[vtb${i}]`;
    }

    const outLabel = `[vt${i}]`;
    filters.push(`${videoOut}drawtext=${baseParts.join(":")}${outLabel}`);
    videoOut = outLabel;
  }

  // ── Captions: one `subtitles=` filter burns the WHOLE caption track,
  // regardless of cue count — the caption-ass.ts-generated ASS file already
  // encodes per-cue style/position/karaoke via inline override tags, so this
  // stays a single filter node instead of chaining one drawtext per cue.
  // Renders on top of text/image overlays (CapCut-standard subtitle layering).
  // fontsdir points libass at the same bundled TTF files drawtext resolves
  // via explicit file paths — without it, libass can only resolve fonts by
  // NAME through the OS font system, which won't know about our bundled
  // (not OS-installed) Google Fonts.
  //
  // The `ass` filter rather than `subtitles`: same libass, but it exposes
  // complex shaping, without which Devanagari (Hindi) is drawn unshaped.
  if (captionAssPath) {
    const outLabel = "[vcap]";
    filters.push(`${videoOut}${assFilter(captionAssPath)}${outLabel}`);
    videoOut = outLabel;
  }

  // Template-styled cues: the same engine AutoClip renders with (motion,
  // shapes, colour emoji overlays, glass blur), one chain per template.
  (captionTemplateTracks ?? []).forEach(({ track, assPath }, i) => {
    const out = `vct${i}`;
    filters.push(buildCaptionFilterChain({ track, assPath, inLabel: videoOut.slice(1, -1), outLabel: out, prefix: `ct${i}` }));
    videoOut = `[${out}]`;
  });

  // ── Voice clean-up on the main-lane audio, before music joins it ──
  if (doc.cleanVoice) {
    filters.push(`${baseAudio}${cleanVoiceFilter(doc.cleanVoice)}[avoice]`);
    baseAudio = "[avoice]";
  }

  // ── Music/audio track: adelay + amix over the base audio ──
  let audioOut = baseAudio;
  // Hidden clips are left out, matching the preview (audioClipsAt).
  const audibleClips = doc.tracks.audio.filter((c) => !c.hidden);
  if (audibleClips.length > 0 || overlayAudio.length > 0) {
    const musicLabels: string[] = [...overlayAudio];
    const speech = speechRangesFromCaptions(doc);
    audibleClips.forEach((m, i) => {
      const n = inputIndex.get(m.assetId)!;
      const from = num(m.srcIn);
      const to = num(m.srcIn + m.duration);
      const delayMs = Math.round(m.timelineStart * 1000);
      filters.push(
        `[${n}:a]atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS,` +
          `aformat=sample_rates=44100:channel_layouts=stereo,${musicVolumeFilter(m, clipDuckSegments(m, speech), num)},` +
          `adelay=${delayMs}|${delayMs}[m${i}]`,
      );
      musicLabels.push(`[m${i}]`);
    });
    filters.push(
      `${baseAudio}${musicLabels.join("")}amix=inputs=${1 + musicLabels.length}:duration=first:normalize=0[aout]`,
    );
    audioOut = "[aout]";
  }

  // ── Loudness: one pass of loudnorm to -14 LUFS / -1.5 dBTP when asked ──
  if (doc.normalizeAudio) {
    filters.push(`${audioOut}loudnorm=I=-14:TP=-1.5:LRA=11[anorm]`);
    audioOut = "[anorm]";
  }

  // ── Free-tier treatment: 720p cap + corner watermark (last video node, so
  // it applies over captions and overlays and can't be cropped away) ──
  if (input.watermark) {
    const wmFont = escapeFilterPath(resolveFontFile("Poppins"));
    const outLabel = "[vwm]";
    filters.push(
      `${videoOut}scale=w='if(gt(iw,ih),-2,min(720,iw))':h='if(gt(iw,ih),min(720,ih),-2)',` +
        `drawtext=fontfile='${wmFont}':text='Clipiro':fontsize=h/18:fontcolor=white@0.6:` +
        `borderw=2:bordercolor=black@0.35:x=w-tw-24:y=h-th-24${outLabel}`,
    );
    videoOut = outLabel;
  }

  // ── In/out range (Phase 8): cut the finished picture and mix to it ──
  let outDuration = total;
  const range = doc.exportRange && doc.range ? exportRangeOf(doc.range, total) : null;
  if (range) {
    filters.push(`${videoOut}trim=start=${num(range.start)}:end=${num(range.end)},setpts=PTS-STARTPTS[vrange]`);
    filters.push(`${audioOut}atrim=start=${num(range.start)}:end=${num(range.end)},asetpts=PTS-STARTPTS[arange]`);
    videoOut = "[vrange]";
    audioOut = "[arange]";
    outDuration = range.end - range.start;
  }

  const filterComplex = filters.join(";");

  args.push(
    "-filter_complex", filterComplex,
    "-map", videoOut,
    "-map", audioOut,
    // -threads 1 (SEV-1, P0-2): production's CPU advertises AVX-512 via
    // cpuid and x264 detects it, but x264's default multi-threaded slicing
    // then fails to open the encoder at all ("Error while opening encoder",
    // exit 187) — a known hypervisor/kernel class of bug around AVX-512
    // execution state across x264's thread context switches. Forcing
    // single-threaded encoding (ffmpeg's own -threads, read into x264's
    // thread count by libavcodec's wrapper) sidesteps it. Confirmed against
    // the real production host at this app's actual 1080x1920 export size —
    // see docs/editor-release-gate-stage1-production-verification.md's
    // P0-2 incident section. Mirrors the same fix already applied to the
    // AutoClip pipeline's encodeArgs() in utils/ffmpeg-render.ts, which this
    // file's own filtergraph does NOT route through.
    "-threads", "1",
    "-c:v", "libx264",
    "-preset", "superfast",
    "-crf", String(EXPORT_SIZES[doc.exportSize ?? "balanced"].crf),
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "192k",
    "-t", String(num(outDuration)),
    "-movflags", "+faststart",
    outputPath,
  );

  return { args, filterComplex, durationSec: outDuration };
}

/** The range clamped into the timeline, or null when it leaves nothing. */
export function exportRangeOf(r: { start: number; end: number }, total: number): { start: number; end: number } | null {
  const start = Math.max(0, Math.min(r.start, total));
  const end = Math.max(start, Math.min(r.end, total));
  return end - start >= 0.1 ? { start, end } : null;
}

/**
 * If the filtergraph is very long, write it to a script file and swap
 * -filter_complex for -filter_complex_script (Windows ~8k arg-length limit).
 */
export function maybeUseFilterScript(result: FiltergraphResult, scriptPath: string): string[] {
  if (result.filterComplex.length < 6000) return result.args;
  fs.writeFileSync(scriptPath, result.filterComplex, "utf8");
  const args = [...result.args];
  const i = args.indexOf("-filter_complex");
  args.splice(i, 2, "-filter_complex_script", scriptPath);
  return args;
}

function applyTextTransform(text: string, transform: TextClip["textTransform"]): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase();
    case "lowercase":
      return text.toLowerCase();
    case "capitalize":
      return text.replace(/\b\w/g, (c) => c.toUpperCase());
    default:
      return text;
  }
}

/**
 * Writes what each text clip is drawn from; returns id → path. Plain text goes
 * to a UTF-8 file for drawtext. Text that needs shaping goes to an ASS file,
 * built for the render's frame, so `scale` must be the one buildFilterGraph gets.
 */
export function writeTextFiles(doc: TimelineDoc, dir: string, prefix: string, scale = 1): Map<string, string> {
  const map = new Map<string, string>();
  const groups: ShapedGroup[] = [];
  const base = docDimensions(doc);
  doc.tracks.text.forEach((t, i) => {
    // Named by position, never by t.id: the id comes from the user's saved doc.
    const p = path.join(/*turbopackIgnore: true*/ dir, `${prefix}-text-${i}.txt`);
    // drawtext renders the file contents literally; strip trailing newline noise
    const content = applyTextTransform(t.text.replace(/\r/g, ""), t.textTransform);
    const behind = Boolean(t.behind);
    if (needsShaping(content)) {
      if (t.hidden) return;
      // Each ass filter loads every bundled font, so clips share one where they
      // can: unless a drawtext clip in between is on screen at the same time,
      // and the order they are painted in matters.
      let group = groups.findLast((g) => g.behind === behind);
      if (!group || group.since.some((o) => overlapsInTime(o, t))) {
        group = { behind, path: path.join(/*turbopackIgnore: true*/ dir, `${prefix}-text-${i}.ass`), items: [], since: [] };
        groups.push(group);
      }
      group.items.push({ clip: t, text: content });
      map.set(t.id, group.path);
      return;
    }
    if (!t.hidden) groups.findLast((g) => g.behind === behind)?.since.push(t);
    fs.writeFileSync(p, content, "utf8");
    map.set(t.id, p);
  });
  for (const g of groups) {
    fs.writeFileSync(g.path, buildTextAss(g.items, { w: base.w * scale, h: base.h * scale, scale }), "utf8");
  }
  return map;
}

interface ShapedGroup {
  behind: boolean;
  path: string;
  items: { clip: TextClip; text: string }[];
  /** drawtext clips painted after this group's filter. */
  since: TextClip[];
}

function overlapsInTime(a: TextClip, b: TextClip): boolean {
  return a.timelineStart <= b.timelineStart + b.duration && b.timelineStart <= a.timelineStart + a.duration;
}

/** Main-lane clip has a position/size/orientation/opacity change. */
export function hasClipTransform(c: VideoClip): boolean {
  return (
    (c.scale !== undefined && c.scale !== 1) ||
    !!c.offsetX ||
    !!c.offsetY ||
    !!c.rotationDeg ||
    !!c.flipH ||
    !!c.flipV ||
    (c.opacity !== undefined && c.opacity < 1)
  );
}

/** hflip/vflip and a transparent-cornered rotate, on an rgba stream. */
function orientationFilters(c: { rotationDeg?: number; flipH?: boolean; flipV?: boolean }): string[] {
  const out: string[] = [];
  if (c.flipH) out.push("hflip");
  if (c.flipV) out.push("vflip");
  if (c.rotationDeg) {
    const a = `${num((c.rotationDeg * Math.PI) / 180)}`;
    out.push("format=rgba", `rotate=${a}:ow='rotw(${a})':oh='roth(${a})':c=black@0`);
  }
  return out;
}

/**
 * Draws a framed main-lane clip (W×H, from `inLabel`) scaled, rotated,
 * flipped and offset onto a black W×H frame of the clip's length, then
 * restores the xfade normalization.
 */
function transformStatements(
  c: VideoClip,
  inLabel: string,
  W: number,
  H: number,
  F: number,
  outLabel: string,
  prefix: string,
  xfadeNormalize: string[],
  bg = "black",
): string[] {
  const k = c.scale ?? 1;
  const w = Math.max(2, Math.round((W * k) / 2) * 2);
  const h = Math.max(2, Math.round((H * k) / 2) * 2);
  const fg = [
    `scale=${w}:${h}`,
    "format=rgba",
    ...orientationFilters(c),
    ...(c.opacity !== undefined && c.opacity < 1 ? [`colorchannelmixer=aa=${num(c.opacity)}`] : []),
  ];
  const x = `(main_w-overlay_w)/2+${num((c.offsetX ?? 0) * W)}`;
  const y = `(main_h-overlay_h)/2+${num((c.offsetY ?? 0) * H)}`;
  const tail = ["format=yuv420p", ...xfadeNormalize.filter((f) => f !== "format=yuv420p")];
  return [
    `${inLabel}${fg.join(",")}[${prefix}fg]`,
    `color=c=${bg}:s=${W}x${H}:r=${F}:d=${num(c.duration)}[${prefix}bg]`,
    `[${prefix}bg][${prefix}fg]overlay=x=${x}:y=${y}:shortest=1,${tail.join(",")}${outLabel}`,
  ];
}

/**
 * Size, orientation and opacity filters for an image or overlay clip, static
 * or keyframed (editor Phase 4). `origin` is where clip-local 0 sits on the
 * stream's clock at that point in the chain.
 */
function placedFilters(c: PlacedClip, W: number, origin: number): { size: string[]; look: string[] } {
  const baseW = Math.max(2, Math.round((c.scalePct * W) / 2) * 2);
  const ex = (p: PlaceProp) => placeExpr(c, p, origin, num);
  const scaleAnimates = placeAnimates(c, "scale");
  // rotate (and some others) can't take a frame size that changes mid-stream,
  // so the clip is sized once here and an animated scale runs last, on the
  // finished (rotated) picture.
  const firstScale = c.keyframes?.length ? c.keyframes[0]!.scale : 1;
  const size = [`scale=w=${Math.max(2, Math.round((baseW * (scaleAnimates ? 1 : firstScale)) / 2) * 2)}:h=-2`];
  const look: string[] = [];
  if (c.flipH) look.push("hflip");
  if (c.flipV) look.push("vflip");
  if (placeAnimates(c, "rotation")) {
    // A box that fits any angle, so the frame size never changes mid-stream.
    look.push("format=rgba", `rotate='(${ex("rotation")})*PI/180':ow='hypot(iw,ih)':oh=ow:c=black@0`);
  } else {
    const deg = c.keyframes?.length ? c.keyframes[0]!.rotation : c.rotationDeg ?? 0;
    if (deg) look.push(...orientationFilters({ rotationDeg: deg }));
  }
  if (placeAnimates(c, "opacity")) {
    // geq's clock is T, not t.
    const op = ex("opacity").replace(/\bt\b/g, "T");
    look.push("format=rgba", `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${op})'`);
  } else {
    const o = c.keyframes?.length ? c.keyframes[0]!.opacity : c.opacity ?? 1;
    if (o < 1) look.push("format=rgba", `colorchannelmixer=aa=${num(o)}`);
  }
  if (scaleAnimates) look.push(`scale=w='max(2,trunc(iw*(${ex("scale")})/2)*2)':h=-2:eval=frame`);
  return { size, look };
}

/** Crops an overlay to part of its picture (even pixel sizes for the encoder). */
export function cropFilter(c: { x: number; y: number; w: number; h: number }): string {
  return `crop=w=trunc(iw*${num(c.w)}/2)*2:h=trunc(ih*${num(c.h)}/2)*2:x=iw*${num(c.x)}:y=ih*${num(c.y)}`;
}

/**
 * Voice clean-up chain: rumble cut, FFT noise reduction (stronger for noisy
 * rooms), a little mud out and presence in, then gentle compression. adeclip
 * first when the take was clipping.
 */
export function cleanVoiceFilter(cv: CleanVoice): string {
  const nr = cv.denoise === "strong" ? 18 : 9;
  return [
    ...(cv.declip ? ["adeclip"] : []),
    "highpass=f=80",
    `afftdn=nr=${nr}:nf=-40:tn=1`,
    "equalizer=f=250:t=q:w=1:g=-2",
    "equalizer=f=3500:t=q:w=1.2:g=3",
    "acompressor=threshold=-20dB:ratio=2.5:attack=15:release=250:makeup=2",
  ].join(",");
}

/** overlay x/y for a placed clip; keyframed positions follow the timeline clock. */
function placedPosition(c: PlacedClip): string {
  if (!placeAnimates(c, "x") && !placeAnimates(c, "y")) {
    const x = c.keyframes?.length ? c.keyframes[0]!.x : c.x;
    const y = c.keyframes?.length ? c.keyframes[0]!.y : c.y;
    return `x=(main_w*${num(x)})-(overlay_w/2):y=(main_h*${num(y)})-(overlay_h/2)`;
  }
  const ex = (p: PlaceProp) => placeExpr(c, p, c.timelineStart, num);
  return `x='(main_w*(${ex("x")}))-(overlay_w/2)':y='(main_h*(${ex("y")}))-(overlay_h/2)'`;
}
