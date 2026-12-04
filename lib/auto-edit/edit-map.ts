// The result screen's "Edit map": where the hook, B-roll, zooms and cuts sit
// on the finished video, read straight from the saved editor doc — so it
// stays true after the user edits the project in the editor. Pure.

import type { TimelineDoc } from "@/lib/editor/types";
import { docDuration } from "@/lib/editor/doc-utils";

export interface EditMap {
  durationSec: number;
  hook: { start: number; end: number } | null;
  broll: { start: number; end: number }[];
  zooms: { start: number; end: number }[];
  /** Output times where the take jumps (a pause, filler or retake was cut). */
  cuts: number[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function buildEditMap(doc: TimelineDoc, hookSec = 0): EditMap {
  const durationSec = docDuration(doc);
  const vids = [...doc.tracks.video].sort((a, b) => a.timelineStart - b.timelineStart);
  const zooms: EditMap["zooms"] = [];
  const cuts: number[] = [];
  for (let i = 0; i < vids.length; i++) {
    const c = vids[i]!;
    if ((c.scale ?? 1) > 1.01) {
      const last = zooms[zooms.length - 1];
      const start = c.timelineStart, end = c.timelineStart + c.duration;
      if (last && Math.abs(last.end - start) < 0.01) last.end = r2(end);
      else zooms.push({ start: r2(start), end: r2(end) });
    }
    const prev = vids[i - 1];
    if (prev && prev.assetId === c.assetId) {
      const prevSrcEnd = prev.srcIn + prev.duration * (prev.speed ?? 1);
      // A zoom split continues the source; anything else is a cut.
      if (Math.abs(prevSrcEnd - c.srcIn) > 0.02) cuts.push(r2(c.timelineStart));
    }
  }
  return {
    durationSec: r2(durationSec),
    hook: hookSec > 0 ? { start: 0, end: r2(Math.min(hookSec, durationSec)) } : null,
    broll: doc.tracks.overlay.map((o) => ({ start: r2(o.timelineStart), end: r2(o.timelineStart + o.duration) })),
    zooms,
    cuts,
  };
}
