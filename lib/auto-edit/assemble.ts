// Auto Edit — plan + template + assets → an ordinary editor TimelineDoc
// (PRD stage 4, "Assemble"). The existing editor export renders the result
// and "Open in editor" shows the very same document, so every AI choice is a
// normal clip the user can move, trim or delete.
//
//   * The take minus the plan's cuts becomes main-lane clips (the hook line,
//     when moved, plays first).
//   * Punch-ins are jump-cut zooms: the clip is split and the zoomed piece
//     gets a larger scale — the standard talking-head "punch".
//   * B-roll lands as full-frame, muted overlay clips.
//   * Captions come from the same word timings, remapped through the cuts,
//     so they never drift from speech.
//
// Pure: the caller resolves assets (B-roll images, music) to asset ids first.

import type { WordTiming } from "@/utils/elevenlabs";
import {
  DEFAULT_DOC,
  MIN_CLIP_DURATION,
  type AudioClip,
  type CaptionClip,
  type OverlayClip,
  type TextClip,
  type TimelineDoc,
  type VideoClip,
} from "@/lib/editor/types";
import { normalizeRanges, type TimeRange } from "@/lib/editor/ripple-cut";
import { wordsToCaptionCues } from "@/lib/editor/caption-generation";
import { NON_WORD_FILLERS, type AutoEditPlan } from "./plan";
import type { AutoEditTemplate } from "./templates";

/** A kept piece of the source and where it lands on the timeline. */
export interface Segment {
  srcStart: number;
  srcEnd: number;
  tlStart: number;
}

/** Pieces shorter than this are dropped rather than kept as a flash frame. */
export const MIN_SEGMENT_SEC = 0.12;

/** [0, duration] minus the cuts. */
export function keepRanges(cuts: TimeRange[], durationSec: number): TimeRange[] {
  const out: TimeRange[] = [];
  let t = 0;
  for (const c of normalizeRanges(cuts)) {
    if (c.start > t) out.push({ start: t, end: Math.min(c.start, durationSec) });
    t = Math.max(t, c.end);
  }
  if (t < durationSec) out.push({ start: t, end: durationSec });
  return out.filter((r) => r.end - r.start >= MIN_SEGMENT_SEC);
}

function intersect(ranges: TimeRange[], w: TimeRange): TimeRange[] {
  return ranges
    .map((r) => ({ start: Math.max(r.start, w.start), end: Math.min(r.end, w.end) }))
    .filter((r) => r.end - r.start >= MIN_SEGMENT_SEC);
}

function subtract(ranges: TimeRange[], w: TimeRange): TimeRange[] {
  const out: TimeRange[] = [];
  for (const r of ranges) {
    if (w.end <= r.start || w.start >= r.end) out.push(r);
    else {
      if (w.start > r.start) out.push({ start: r.start, end: w.start });
      if (w.end < r.end) out.push({ start: w.end, end: r.end });
    }
  }
  return out.filter((r) => r.end - r.start >= MIN_SEGMENT_SEC);
}

/** Kept source pieces in play order, laid end to end on the timeline. */
export function buildSegments(plan: Pick<AutoEditPlan, "cuts" | "hook">, durationSec: number): Segment[] {
  const keep = keepRanges(plan.cuts, durationSec);
  const hook = plan.hook.range;
  const ordered = hook ? [...intersect(keep, hook), ...subtract(keep, hook)] : keep;
  const segs: Segment[] = [];
  let tl = 0;
  for (const r of ordered) {
    segs.push({ srcStart: r.start, srcEnd: r.end, tlStart: tl });
    tl += r.end - r.start;
  }
  return segs;
}

export function segmentsDuration(segs: Segment[]): number {
  return segs.reduce((s, g) => s + (g.srcEnd - g.srcStart), 0);
}

/** Where source time t plays on the timeline, or null when it was cut. */
export function sourceToTimeline(segs: Segment[], t: number): { tl: number; seg: Segment } | null {
  for (const seg of segs) if (t >= seg.srcStart && t < seg.srcEnd) return { tl: seg.tlStart + (t - seg.srcStart), seg };
  return null;
}

/**
 * Where a source range [start, end) plays on the timeline, as ONE contiguous
 * span: the kept pieces it overlaps, from the first one on, for as long as
 * they follow each other on the timeline (a moved hook breaks that run).
 * Null when none of it was kept.
 */
export function sourceRangeToTimeline(segs: Segment[], start: number, end: number): { tlStart: number; tlEnd: number } | null {
  const pieces = segs
    .map((g) => ({ g, from: Math.max(start, g.srcStart), to: Math.min(end, g.srcEnd) }))
    .filter((p) => p.to - p.from > 0.001)
    .map((p) => ({ tlStart: p.g.tlStart + (p.from - p.g.srcStart), tlEnd: p.g.tlStart + (p.to - p.g.srcStart) }))
    .sort((a, b) => a.tlStart - b.tlStart);
  if (pieces.length === 0) return null;
  let tlEnd = pieces[0]!.tlEnd;
  for (const p of pieces.slice(1)) {
    if (p.tlStart > tlEnd + 0.01) break;
    tlEnd = Math.max(tlEnd, p.tlEnd);
  }
  return { tlStart: pieces[0]!.tlStart, tlEnd };
}

/** Rough average glyph width per font, as a fraction of the font size. */
const GLYPH_WIDTH: Record<string, number> = { Anton: 0.42, "Bebas Neue": 0.4, Oswald: 0.46, "Playfair Display": 0.52, Montserrat: 0.62, Poppins: 0.6 };
/** The title may use this much of the frame's width (9:16 is 1080 × 1920). */
const TITLE_WIDTH_FRAC = 0.86;
const FRAME_ASPECT = 1080 / 1920;

/**
 * Greedy word wrap of a hook title so every line fits the 9:16 width at its
 * font size; at most 3 lines, shrinking the size (down to 75%) when needed.
 * Pure, so it's unit-tested.
 */
export function fitTitle(title: string, font: string, fontSizePct: number): { lines: string[]; fontSizePct: number } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const glyph = GLYPH_WIDTH[font] ?? 0.58;
  for (let size = fontSizePct; ; size *= 0.9) {
    // width of one character as a fraction of the frame width
    const charW = (size * glyph) / FRAME_ASPECT;
    const maxChars = Math.max(6, Math.floor(TITLE_WIDTH_FRAC / charW));
    const lines: string[] = [];
    for (const w of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && (last + " " + w).length <= maxChars) lines[lines.length - 1] = last + " " + w;
      else lines.push(w);
    }
    if (lines.length <= 3 || size <= fontSizePct * 0.75) {
      // Never drop words: anything past 3 lines joins the last one.
      const kept = lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(" ")] : lines;
      return { lines: kept, fontSizePct: Math.round(size * 10000) / 10000 };
    }
  }
}

export interface AssembleInput {
  assetId: string;
  sourceDurationSec: number;
  words: WordTiming[];
  plan: AutoEditPlan;
  template: AutoEditTemplate;
  /** Generated B-roll, one per plan.broll window that succeeded (source seconds). */
  broll?: { startSec: number; endSec: number; assetId: string }[];
  music?: { assetId: string; durationSec: number } | null;
  /** Horizontal focus for a landscape take filled into 9:16 (0..1, default centre). */
  focusX?: number;
  /** Caption size over the caption template's own (1 = unchanged). */
  captionScale?: number;
  newId: () => string;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function assembleAutoEditDoc(input: AssembleInput): { doc: TimelineDoc; durationSec: number; hookSec: number } {
  const { template: t, plan } = input;
  const segs = buildSegments(plan, input.sourceDurationSec);
  const total = r3(segmentsDuration(segs));
  const doc: TimelineDoc = structuredClone(DEFAULT_DOC);
  doc.aspect = "9:16";
  doc.fps = 30;
  doc.magnet = true;
  doc.normalizeAudio = true;

  const look = {
    ...(t.look.filter !== "none" ? { filter: t.look.filter } : {}),
    adjust: structuredClone(t.look.adjust),
    fit: "fill" as const,
    ...(input.focusX !== undefined ? { focusX: Math.min(1, Math.max(0, input.focusX)) } : {}),
  };

  // Main lane: each segment, split at punch-in edges.
  const zooms = plan.zooms;
  for (const seg of segs) {
    const cutsAt = new Set<number>([seg.srcStart, seg.srcEnd]);
    for (const z of zooms) {
      if (z.start > seg.srcStart && z.start < seg.srcEnd) cutsAt.add(z.start);
      if (z.end > seg.srcStart && z.end < seg.srcEnd) cutsAt.add(z.end);
    }
    const points = [...cutsAt].sort((a, b) => a - b);
    let a = points[0]!;
    for (let i = 1; i < points.length; i++) {
      const b = points[i]!;
      const last = i === points.length - 1;
      // A sliver too short to be its own clip joins its neighbour.
      if (b - a < MIN_SEGMENT_SEC) {
        if (!last) continue;
        const prev = doc.tracks.video[doc.tracks.video.length - 1];
        const sameSeg = prev && Math.abs(prev.srcIn + prev.duration - a) < 0.002 && Math.abs(prev.timelineStart + prev.duration - (seg.tlStart + (a - seg.srcStart))) < 0.002;
        if (prev && sameSeg) {
          prev.duration = r3(r3(seg.tlStart + (b - seg.srcStart)) - prev.timelineStart);
          break;
        }
      }
      const mid = (a + b) / 2;
      const zoomed = zooms.some((z) => mid >= z.start && mid < z.end);
      const clip: VideoClip = {
        type: "video",
        id: input.newId(),
        assetId: input.assetId,
        srcIn: r3(a),
        // Both edges rounded first, so neighbours meet exactly.
        timelineStart: r3(seg.tlStart + (a - seg.srcStart)),
        duration: r3(r3(seg.tlStart + (b - seg.srcStart)) - r3(seg.tlStart + (a - seg.srcStart))),
        volume: 1,
        muted: false,
        ...structuredClone(look),
        ...(zoomed ? { scale: t.zoom.scale } : {}),
      };
      doc.tracks.video.push(clip);
      a = b;
    }
  }

  // Captions: from the kept words only, one pass per segment.
  const words = t.cut.removeFillers ? input.words.filter((w) => !NON_WORD_FILLERS.has(w.word.toLowerCase().replace(/[^a-z']/g, ""))) : input.words;
  const cues: CaptionClip[] = [];
  // An empty captionTemplateId = captions switched off for this run.
  for (const seg of t.captionTemplateId ? segs : []) {
    const pseudo: VideoClip = {
      type: "video", id: "seg", assetId: input.assetId, srcIn: seg.srcStart, timelineStart: seg.tlStart,
      duration: seg.srcEnd - seg.srcStart, volume: 1, muted: false,
    };
    cues.push(...wordsToCaptionCues(words, pseudo, { templateId: t.captionTemplateId }).map((c) => ({ ...c, id: input.newId() })));
  }
  cues.sort((a, b) => a.timelineStart - b.timelineStart);
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    const next = cues[i + 1];
    let end = Math.min(c.timelineStart + c.duration, total);
    if (next && next.timelineStart < end) end = next.timelineStart;
    c.timelineStart = r3(c.timelineStart);
    c.duration = r3(end - c.timelineStart);
    const maxMs = c.duration * 1000;
    if (c.words) c.words = c.words.map((w) => ({ ...w, startMs: Math.min(w.startMs, maxMs), endMs: Math.min(w.endMs, maxMs) }));
  }
  doc.tracks.caption = cues.filter((c) => c.duration >= MIN_CLIP_DURATION);
  if (doc.tracks.caption.length > 0 && input.captionScale && Math.abs(input.captionScale - 1) > 0.01) {
    doc.captionStyle = { size: Math.round(Math.min(2, Math.max(0.5, input.captionScale)) * 100) / 100 };
  }

  // B-roll: full-frame, muted overlays while their phrase now plays. The
  // phrase's source range is mapped through the cuts as a whole — in a fast
  // style it spans several short kept pieces, and stopping at the end of the
  // first one dropped almost every cutaway (found in the first live run).
  const MIN_BROLL_SEC = 1;
  for (const b of input.broll ?? []) {
    const span = sourceRangeToTimeline(segs, b.startSec, b.endSec + 1.5);
    if (!span) continue;
    const want = Math.max(MIN_BROLL_SEC, Math.min(4, b.endSec - b.startSec));
    const dur = Math.min(want, span.tlEnd - span.tlStart, total - span.tlStart);
    if (dur < MIN_BROLL_SEC) continue;
    const at = { tl: span.tlStart };
    const overlay: OverlayClip = {
      type: "overlay",
      id: input.newId(),
      assetId: b.assetId,
      srcIn: 0,
      timelineStart: r3(at.tl),
      duration: r3(dur),
      volume: 0,
      muted: true,
      x: 0.5,
      y: 0.5,
      scalePct: 1,
      lane: 0,
      fadeIn: 0.15,
      fadeOut: 0.15,
    };
    doc.tracks.overlay.push(overlay);
  }
  doc.tracks.overlay.sort((a, b) => a.timelineStart - b.timelineStart);

  // Hook title over the opening seconds, wrapped to fit the 9:16 width. drawtext
  // neither wraps nor centres lines inside a block, so each line is its own
  // centred text clip, stacked and grouped (they move together in the editor).
  // A one-line title ran off both edges in the first Hinglish test.
  if (plan.hook.title && t.hookTitle.enabled && total > 1) {
    const h = t.hookTitle;
    const { lines, fontSizePct } = fitTitle(plan.hook.title, h.fontFamily, h.fontSizePct);
    const groupId = lines.length > 1 ? input.newId() : undefined;
    const gap = fontSizePct * 1.18;
    lines.forEach((line, i) => {
      const title: TextClip = {
        type: "text",
        id: input.newId(),
        ...(groupId ? { groupId } : {}),
        timelineStart: 0,
        duration: r3(Math.min(h.maxSec, total)),
        text: line,
        fontFamily: h.fontFamily,
        fontSizePct,
        color: h.color,
        bold: true,
        align: "center",
        x: 0.5,
        y: r3(h.y + (i - (lines.length - 1) / 2) * gap),
        bgColor: h.bgColor,
        ...(h.bgColor ? {} : { strokeColor: "#000000", strokeWidthPct: 0.004 }),
        entrance: { type: h.entrance, duration: 0.35, delay: 0.06 * i },
      };
      doc.tracks.text.push(title);
    });
  }

  // Music bed, ducked under speech, looped back to back when the edit runs
  // longer than the track (the generated beds are about a minute long).
  if (input.music && t.music.mood !== "none" && input.music.durationSec > 1) {
    const len = input.music.durationSec;
    const pieces: { at: number; dur: number }[] = [];
    for (let at = 0; at < total - 0.5; at += len) pieces.push({ at, dur: Math.min(len, total - at) });
    pieces.forEach((p, i) => {
      const bed: AudioClip = {
        type: "audio",
        id: input.newId(),
        assetId: input.music!.assetId,
        srcIn: 0,
        timelineStart: r3(p.at),
        duration: r3(p.dur),
        volume: t.music.volume,
        duck: true,
        ...(i === 0 ? { fadeIn: Math.min(0.5, p.dur / 4) } : {}),
        ...(i === pieces.length - 1 ? { fadeOut: Math.min(1.5, p.dur / 4) } : {}),
      };
      doc.tracks.audio.push(bed);
    });
  }

  // The moved hook plays first: its pieces are the segments inside its range.
  const hook = plan.hook.range;
  const hookSec = hook
    ? r3(segs.filter((g) => g.srcStart >= hook.start - 0.001 && g.srcEnd <= hook.end + 0.001 && g.tlStart < 10).reduce((n, g) => n + (g.srcEnd - g.srcStart), 0))
    : 0;
  return { doc, durationSec: total, hookSec };
}
