// "Pin to object" (editor Phase 9): makes an image or overlay follow
// whatever is under it in the main video. Frames are decoded in the browser
// from a hidden CORS-enabled <video>, framed exactly as the preview places
// the clip (fill/fit, position, scale, rotation, flips), shrunk to greyscale, tracked (lib/editor/tracker.ts), and
// the path is written as the clip's position keyframes (size, rotation and
// opacity keep whatever they had at each moment).

import type { ImageClip, OverlayClip, TimelineDoc, VideoClip } from "@/lib/editor/types";
import { docDimensions, focusAt, MAX_PLACE_KEYFRAMES } from "@/lib/editor/types";
import { placeStateAt, videoClipAt } from "@/lib/editor/doc-utils";
import { keyframeIndexes, trackPoint, type GrayFrame } from "@/lib/editor/tracker";
import type { PlaceKeyframe } from "@/lib/editor/types";

const SAMPLE_FPS = 8;
const MAX_TRACK_SEC = 30;
const WIDTH = 160;

/**
 * Draws the main clip's frame the way the preview and export place it:
 * fill (cover, cropped around the focus point) or fit (contained), then the
 * clip's own position, scale, rotation and flips, over the canvas colour —
 * so tracked points line up with what the viewer sees.
 */
function drawFramed(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, c: VideoClip, cw: number, ch: number, background: string, local = 0) {
  ctx.save();
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cw, ch);
  ctx.translate(cw / 2 + (c.offsetX ?? 0) * cw, ch / 2 + (c.offsetY ?? 0) * ch);
  ctx.rotate(((c.rotationDeg ?? 0) * Math.PI) / 180);
  const k = c.scale ?? 1;
  ctx.scale(k * (c.flipH ? -1 : 1), k * (c.flipV ? -1 : 1));
  // Clip to the clip's own frame (the export overlays a W×H picture).
  ctx.beginPath();
  ctx.rect(-cw / 2, -ch / 2, cw, ch);
  ctx.clip();
  const fit = c.fit === "fit";
  const s = fit ? Math.min(cw / v.videoWidth, ch / v.videoHeight) : Math.max(cw / v.videoWidth, ch / v.videoHeight);
  const dw = v.videoWidth * s;
  const dh = v.videoHeight * s;
  const focus = focusAt(c, local);
  const fx = fit ? 0.5 : focus.x;
  const fy = fit ? 0.5 : focus.y;
  ctx.drawImage(v, -cw / 2 + (cw - dw) * fx, -ch / 2 + (ch - dh) * fy, dw, dh);
  ctx.restore();
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "auto";
    v.src = url;
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("Couldn't load the video to track"));
  });
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener("seeked", done);
      resolve();
    };
    v.addEventListener("seeked", done);
    v.currentTime = t;
  });
}

/**
 * Tracks the point under `clip` (at its start) through the main video and
 * returns position keyframes. `onProgress` gets 0..1.
 */
export async function trackClipMotion(
  doc: TimelineDoc,
  clip: ImageClip | OverlayClip,
  videoUrl: (assetId: string) => string | undefined,
  onProgress?: (p: number) => void,
): Promise<PlaceKeyframe[]> {
  const main = videoClipAt(doc, clip.timelineStart + 0.01);
  if (!main) throw new Error("Put this clip over a video clip on the main track first.");
  const url = videoUrl(main.assetId);
  if (!url) throw new Error("The video isn't loaded yet.");
  const end = Math.min(clip.timelineStart + clip.duration, main.timelineStart + main.duration, clip.timelineStart + MAX_TRACK_SEC);
  const steps = Math.max(2, Math.floor((end - clip.timelineStart) * SAMPLE_FPS) + 1);

  const dims = docDimensions(doc);
  const cw = WIDTH;
  const ch = Math.max(8, Math.round((WIDTH * dims.h) / dims.w));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");

  const v = await loadVideo(url);
  const speed = main.speed ?? 1;
  const frames: GrayFrame[] = [];
  const times: number[] = [];
  try {
    for (let i = 0; i < steps; i++) {
      const t = Math.min(end, clip.timelineStart + i / SAMPLE_FPS);
      await seek(v, main.srcIn + (t - main.timelineStart) * speed);
      drawFramed(ctx, v, main, cw, ch, doc.background ?? "#000000", t - main.timelineStart);
      let rgba: Uint8ClampedArray;
      try {
        rgba = ctx.getImageData(0, 0, cw, ch).data;
      } catch {
        throw new Error("This video can't be read for tracking (the file doesn't allow it).");
      }
      const g = new Uint8Array(cw * ch);
      for (let p = 0; p < g.length; p++) g[p] = (rgba[p * 4]! * 77 + rgba[p * 4 + 1]! * 150 + rgba[p * 4 + 2]! * 29) >> 8;
      frames.push({ data: g, width: cw, height: ch });
      times.push(t);
      onProgress?.((i + 1) / steps);
    }
  } finally {
    v.removeAttribute("src");
    v.load();
  }

  const start = placeStateAt(clip, 0);
  const pts = trackPoint(frames, start.x * cw, start.y * ch, { radius: 7, search: 10 });
  return keyframeIndexes(pts.length, MAX_PLACE_KEYFRAMES).map((i) => {
    const local = Math.min(clip.duration, Math.max(0, times[i]! - clip.timelineStart));
    const st = placeStateAt(clip, local);
    return {
      t: Math.round(local * 1000) / 1000,
      x: Math.min(1, Math.max(0, pts[i]!.x / cw)),
      y: Math.min(1, Math.max(0, pts[i]!.y / ch)),
      scale: st.scale,
      opacity: st.opacity,
      rotation: st.rotation,
    };
  });
}
