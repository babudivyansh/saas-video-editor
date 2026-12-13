// Autopilot animated graphics — which of an assembled edit's texts become
// animated clips, and the swap itself. The edit is built exactly as before;
// this only replaces finished text afterwards, so a graphic that can't be made
// simply leaves the text that was there.
//
//   * the hook title, where the style has no title move of its own
//   * number counters (today a run of text clips)
//
// The replaced text stays in the doc, hidden: in the editor, deleting the
// animated clip and unhiding the text gets an editable title back.

import { MAX_OVERLAY_LANES, type OverlayClip, type TextClip, type TimelineDoc } from "@/lib/editor/types";
import type { HookStyle } from "../templates";
import type { Graphic } from "./page";

/** Hook styles whose title just pops or fades in. The others are the style's signature move. */
const ANIMATED_HOOKS: ReadonlySet<HookStyle> = new Set(["plain", "pill", "freezeSnap"]);
/** Per edit, title included: each is a render on the graphics worker. */
export const MAX_GRAPHICS = 4;
/** A rolling number needs longer on screen than a pop did, when nothing else is waiting. */
const COUNTER_SEC = 2.2;

/** Scripts the two bundled fonts cover between them; anything else keeps its text clip. */
const DRAWABLE = /^[\p{Script=Latin}\p{Script=Devanagari}\p{N}\p{M}\s₹$€£%.,!?'"“”‘’…:;&+\-–—/()#@*=°×~|।]+$/u;

export interface GraphicJob {
  graphic: Graphic;
  fontFamily: string;
  /** Puts the rendered clip in the edit. False = no free lane, the text stays. */
  place: (assetId: string, newId: () => string) => boolean;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const even = (x: number) => 2 * Math.ceil(x / 2);

/** The word worth a highlight: one with a number in it, else the longest (the later of two). */
export function keyWord(title: string): string | null {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const size = (w: string) => w.replace(/[^\p{L}\p{N}\p{M}]/gu, "").length;
  const num = words.find((w) => /\d/.test(w));
  if (num) return num;
  const best = words.reduce((a, b) => (size(b) >= size(a) ? b : a));
  return size(best) >= 4 ? best : null;
}

/** Lays the clip over [start, start + duration), above any overlay it meets. */
function placeClip(doc: TimelineDoc, clip: Omit<OverlayClip, "lane">): boolean {
  const end = clip.timelineStart + clip.duration;
  const under = doc.tracks.overlay.filter((o) => o.timelineStart < end && clip.timelineStart < o.timelineStart + o.duration);
  const lane = Math.max(-1, ...under.map((o) => o.lane)) + 1;
  if (lane >= MAX_OVERLAY_LANES) return false;
  doc.tracks.overlay.push({ ...clip, lane });
  return true;
}

export function graphicJobs(doc: TimelineDoc, opts: { hookStyle: HookStyle; accent: string; totalSec: number }): GraphicJob[] {
  const long = doc.aspect === "16:9";
  const [W, H] = long ? [1920, 1080] : [1080, 1920];
  const jobs: GraphicJob[] = [];

  const titles = doc.tracks.text.filter((c) => !c.name && c.timelineStart === 0 && !c.behind && !c.hidden);
  const first = titles[0];
  if (first && ANIMATED_HOOKS.has(opts.hookStyle) && titles.every((c) => DRAWABLE.test(c.text))) {
    const fontPx = Math.round(first.fontSizePct * H);
    jobs.push({
      fontFamily: first.fontFamily,
      graphic: {
        kind: "title", lines: titles.map((c) => c.text), highlight: keyWord(titles.map((c) => c.text).join(" ")), pill: first.bgColor ?? null,
        width: W, height: Math.min(even(titles.length * fontPx * 1.35 + 120), H), fontPx, durationSec: first.duration,
        color: first.color, accent: opts.accent,
      },
      place: (assetId, newId) => {
        const y = titles.reduce((n, c) => n + c.y, 0) / titles.length;
        const ok = placeClip(doc, {
          type: "overlay", id: newId(), name: "Animated title", assetId, srcIn: 0, volume: 0, muted: true,
          timelineStart: 0, duration: first.duration, x: 0.5, y: r3(y), scalePct: 1,
        });
        if (ok) for (const c of titles) c.hidden = true;
        return ok;
      },
    });
  }

  const groups = new Map<string, TextClip[]>();
  for (const c of doc.tracks.text) if (c.name === "Counter" && c.groupId && !c.hidden) groups.set(c.groupId, [...(groups.get(c.groupId) ?? []), c]);
  for (const clips of groups.values()) {
    if (jobs.length >= MAX_GRAPHICS) break;
    const last = clips[clips.length - 1]!; // the real figure; the rest are the count-up
    if (!DRAWABLE.test(last.text)) continue;
    const start = clips[0]!.timelineStart;
    const ends = last.timelineStart + last.duration;
    const next = Math.min(opts.totalSec, ...[...doc.tracks.text, ...doc.tracks.image].filter((c) => !c.hidden && c.timelineStart >= ends - 0.001).map((c) => c.timelineStart - 0.1));
    const duration = r3(Math.max(ends, Math.min(start + COUNTER_SEC, next)) - start);
    const fontPx = Math.round(last.fontSizePct * H * 1.2);
    const width = even(W * (long ? 0.6 : 1));
    jobs.push({
      fontFamily: last.fontFamily,
      graphic: { kind: "counter", text: last.text, width, height: even(fontPx * 1.5 + 80), fontPx, durationSec: duration, color: last.color, accent: last.color },
      place: (assetId, newId) => {
        const ok = placeClip(doc, {
          type: "overlay", id: newId(), name: "Animated counter", assetId, srcIn: 0, volume: 0, muted: true,
          timelineStart: start, duration, x: 0.5, y: last.y, scalePct: r3(width / W),
        });
        if (!ok) return false;
        doc.tracks.text = doc.tracks.text.filter((c) => c === last || !clips.includes(c));
        Object.assign(last, { timelineStart: start, duration, hidden: true, groupId: undefined, keyframes: undefined });
        return true;
      },
    });
  }
  return jobs;
}
