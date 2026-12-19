// Puts an editor AI job's result onto a timeline document, as the editor's
// own app/dashboard/editor/hooks/aiVideoJobs.ts does in the browser: a new
// file swapped onto the clip, a camera path written onto it, a dub under it
// with the clip's own sound off, or B-roll over a stretch of time. Pure, so
// Clipiro AI can do the same on the server (PRD S9-2) and it is unit-tested.
// Each throws an Error whose message is said to the person.

import { MAX_OVERLAY_LANES, type FocusKeyframe, type TimelineDoc, type VideoClip } from "./types";

const GONE = "The clip was taken off the timeline while this ran. The result is in your Assets.";

function findVideo(doc: TimelineDoc, clipId: string): VideoClip {
  const clip = doc.tracks.video.find((c) => c.id === clipId);
  if (!clip) throw new Error(GONE);
  return clip;
}

/** Points the clip at the new file, which starts at the clip's old srcIn (minus `srcInOffset`). */
export function swapAssetInDoc(doc: TimelineDoc, clipId: string, assetId: string, srcInOffset = 0): TimelineDoc {
  const clip = findVideo(doc, clipId);
  const srcIn = Math.max(0, Math.round((clip.srcIn - srcInOffset) * 1000) / 1000);
  return { ...doc, tracks: { ...doc.tracks, video: doc.tracks.video.map((c) => (c.id === clipId ? { ...c, assetId, srcIn } : c)) } };
}

/** Smart reframe: the camera path as the clip's moving focus. */
export function reframeInDoc(doc: TimelineDoc, clipId: string, keyframes: FocusKeyframe[]): TimelineDoc {
  findVideo(doc, clipId);
  if (!keyframes.length) throw new Error("No camera path came back. Your credits were refunded.");
  return {
    ...doc,
    tracks: {
      ...doc.tracks,
      video: doc.tracks.video.map((c) => (c.id === clipId ? { ...c, focusKeyframes: keyframes, fit: undefined, focusX: undefined, focusY: undefined } : c)),
    },
  };
}

/** The dubbed voice under the clip, and the clip's own sound off. */
export function dubInDoc(doc: TimelineDoc, clipId: string, assetId: string, label: string, newId: () => string): TimelineDoc {
  const clip = findVideo(doc, clipId);
  return {
    ...doc,
    tracks: {
      ...doc.tracks,
      video: doc.tracks.video.map((c) => (c.id === clipId ? { ...c, muted: true } : c)),
      audio: [
        ...doc.tracks.audio,
        { type: "audio", id: newId(), assetId, timelineStart: clip.timelineStart, duration: clip.duration, srcIn: 0, volume: 1, name: `Dub · ${label}`.trim() },
      ],
    },
  };
}

/** B-roll over [start, start + length], full frame and silent, on the lowest free overlay lane. */
export function brollInDoc(doc: TimelineDoc, assetId: string, start: number, length: number, newId: () => string): TimelineDoc {
  const busy = new Set(doc.tracks.overlay.filter((o) => start < o.timelineStart + o.duration && start + length > o.timelineStart).map((o) => o.lane));
  let lane = 0;
  while (busy.has(lane) && lane < MAX_OVERLAY_LANES) lane++;
  if (lane >= MAX_OVERLAY_LANES) throw new Error("Every overlay lane is busy at that point. The B-roll is in your Assets.");
  return {
    ...doc,
    tracks: {
      ...doc.tracks,
      overlay: [
        ...doc.tracks.overlay,
        { type: "overlay", id: newId(), assetId, timelineStart: start, duration: Math.max(0.05, length), srcIn: 0, volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane, name: "AI B-roll" },
      ],
    },
  };
}
