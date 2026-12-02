// Timeline geometry (UI overhaul U1). Second 0 sits TIMELINE_ORIGIN_PX in
// from the lanes' left edge, so the first clip, the 0s label and the playhead
// handle no longer touch the track-header column. Every time↔pixel
// conversion goes through xOf / tOf.

import type { TrackKind } from "@/lib/editor/types";

/** Lead-in gutter before second 0, in px. */
export const TIMELINE_ORIGIN_PX = 16;
/** Width of the sticky track-header column, in px. */
export const TRACK_HEADER_PX = 96;
/** Lane well heights in px. The main video lane is the tallest, as in CapCut. */
export const TRACK_HEIGHT_PX: Record<TrackKind, number> = {
  video: 64,
  overlay: 44,
  image: 36,
  text: 36,
  audio: 44,
  caption: 32,
};
/** Height of the sticky ruler, in px. */
export const RULER_PX = 28;

/** Pixel offset inside the lane area (past the header column) of time `t`. */
export const xOf = (t: number, zoom: number) => TIMELINE_ORIGIN_PX + t * zoom;

/** Time at pixel offset `x` inside the lane area; never negative. */
export const tOf = (x: number, zoom: number) => Math.max(0, (x - TIMELINE_ORIGIN_PX) / zoom);

/**
 * Time under a pointer, given the timeline scroller (whose content starts
 * with the sticky header column).
 */
export function timeAtClientX(clientX: number, scroller: HTMLElement, zoom: number): number {
  const rect = scroller.getBoundingClientRect();
  return tOf(clientX - rect.left + scroller.scrollLeft - TRACK_HEADER_PX, zoom);
}

/** px/second that fits `duration` into a lane area `widthPx` wide. */
export function fitZoom(duration: number, widthPx: number): number {
  const usable = widthPx - TIMELINE_ORIGIN_PX - 48;
  return usable / Math.max(duration, 1);
}

/** Window event that asks the timeline to fit the whole edit in view (Shift+Z). */
export const ZOOM_FIT_EVENT = "clipiro:timeline-zoom-fit";
