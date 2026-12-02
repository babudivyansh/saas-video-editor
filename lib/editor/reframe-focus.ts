// Smart reframe for the editor (Phase 7): AutoClip's crop path (lib/reframe.ts
// computeCropKeyframesForClip, smoothed by lib/autoclip-ai/camera-path.ts)
// turned into the editor's focus keyframes. Pure, so it is unit-tested.
//
// AutoClip crops a window of the output's shape out of the source; the
// editor's "fill" framing does the same with a window whose position is
// focusX/focusY (crop x = (in_w - out_w) * focusX). So the focus is the crop
// window's left/top edge as a fraction of the room it has to move in.

import type { CropKeyframe } from "@/lib/reframe";
import { MAX_FOCUS_KEYFRAMES, type FocusKeyframe } from "./types";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * crop: keyframes in source seconds from the clip's srcIn, as fractions of
 * the source frame. win: the editor's fill window (cropSizeFrac for the doc
 * aspect). speed: the clip's playback rate (clip-local t = source t / speed).
 */
export function cropToFocusKeyframes(crop: CropKeyframe[], win: { w: number; h: number }, speed = 1): FocusKeyframe[] {
  const axis = (pos: number, size: number, frameSize: number) => {
    const room = 1 - frameSize;
    if (room < 0.001) return 0.5; // no room to move on this axis
    const centre = pos + size / 2;
    return r3(clamp01((centre - frameSize / 2) / room));
  };
  const out: FocusKeyframe[] = [];
  for (const k of crop) {
    const t = r3(Math.max(0, k.tSec / Math.max(0.25, speed)));
    if (out.length && t <= out[out.length - 1]!.t) continue;
    out.push({ t, x: axis(k.x, k.w, win.w), y: axis(k.y, k.h, win.h) });
  }
  // An operator's path holds still a lot: drop points that sit on a straight
  // line between their neighbours (a hold included), keeping both ends.
  const kept = out.filter((k, i) => {
    if (i === 0 || i === out.length - 1) return true;
    const a = out[i - 1]!, b = out[i + 1]!;
    const f = (k.t - a.t) / (b.t - a.t || 1);
    return Math.abs(a.x + (b.x - a.x) * f - k.x) > 0.002 || Math.abs(a.y + (b.y - a.y) * f - k.y) > 0.002;
  });
  return kept.slice(0, MAX_FOCUS_KEYFRAMES);
}
