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
  MAX_CLIPS_PER_TRACK,
  type AudioClip,
  type CaptionClip,
  type ImageClip,
  type OverlayClip,
  type TextClip,
  type TextKeyframe,
  type TimelineDoc,
  type VideoClip,
} from "@/lib/editor/types";
import { normalizeRanges, type TimeRange } from "@/lib/editor/ripple-cut";
import type { ColorStats } from "@/lib/editor/color-match";
import { isNeutral } from "@/lib/editor/video-look";
import { needsShaping } from "@/lib/editor/text-ass";
import { combineAdjust, correctionAdjust, correctionStrength, voicePlan, type TakeAnalysis } from "./analyze";
import { mainFaceX, shotAt, type TakeVision } from "./vision";
import { COUNTER_STEP_SEC, counterFrames, digitsForCounter } from "./counter";
import { wordsWithFixes, type LineFix } from "./line-fix-core";
import { wordsToCaptionCues } from "@/lib/editor/caption-generation";
import { NON_WORD_FILLERS, type AutoEditPlan } from "./plan";
import { SFX_LIMITS, type SfxKind } from "./sfx";
import { logoPlacement } from "./brand";
import type { AutoEditFormat, AutoEditTemplate, TransitionStyle } from "./templates";
import type { EffectPreset, TransitionPreset } from "@/lib/editor/types";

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
/** The title may use this much of the frame's width. */
const TITLE_WIDTH_FRAC = 0.86;
/** Frame width ÷ height: 9:16 Shorts, 16:9 long-form. */
export const FRAME_ASPECT: Record<AutoEditFormat, number> = { short: 1080 / 1920, long: 1920 / 1080 };

/**
 * Greedy word wrap of a hook title so every line fits the 9:16 width at its
 * font size; at most 3 lines, shrinking the size (down to 75%) when needed.
 * Pure, so it's unit-tested.
 */
export function fitTitle(title: string, font: string, fontSizePct: number, frameAspect = FRAME_ASPECT.short): { lines: string[]; fontSizePct: number } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const glyph = GLYPH_WIDTH[font] ?? 0.58;
  for (let size = fontSizePct; ; size *= 0.9) {
    // width of one character as a fraction of the frame width
    const charW = (size * glyph) / frameAspect;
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

/**
 * Line spacing of a wrapped title, in font sizes. Hindi vowel signs reach
 * further above and below the line, and at the Latin spacing the next line
 * covered them; its pill, which is padded, needs more room still.
 */
export function titleLineGap(title: string, pill = false): number {
  if (!needsShaping(title)) return 1.18;
  return pill ? 1.65 : 1.45;
}

export interface AssembleInput {
  assetId: string;
  sourceDurationSec: number;
  words: WordTiming[];
  plan: AutoEditPlan;
  template: AutoEditTemplate;
  /** Generated B-roll, one per plan.broll window that succeeded (source seconds). */
  broll?: { startSec: number; endSec: number; assetId: string; colour?: ColorStats | null; crop?: { x: number; y: number; w: number; h: number } }[];
  /** Opt-in line fixes, re-voiced (line-fix.ts): the slip is muted and the fix plays over it. */
  lineFixes?: LineFix[];
  /** Long-form intro: a 55% black frame under the opening title. */
  dimAssetId?: string | null;
  music?: { assetId: string; durationSec: number } | null;
  /** The take's measured audio + colour (analyze.ts): voice clean-up and colour correction. */
  analysis?: TakeAnalysis | null;
  /** The Colour layer (false = no correction, no look, no B-roll shot-match). Default on. */
  colour?: boolean;
  /** Source width / height (callouts map on-screen boxes into the frame; screen recordings are fitted). */
  sourceAspect?: number;
  /** Library image per emoji the plan pops (public/emoji PNGs copied in once). */
  emojiAssets?: Record<string, string>;
  /** Drawn shapes in the template's accent: callout ring + arrow, lower-third bar. */
  shapeAssets?: { ring?: string | null; arrow?: string | null; lowerBar?: string | null };
  /** Beat times (seconds into the music file) for beat-synced B-roll. */
  musicBeats?: number[];
  /** A soft light-leak overlay image (frame-sized), for templates that use them. */
  leakAssetId?: string | null;
  /** Horizontal focus for a landscape take filled into 9:16 (0..1, default centre). */
  focusX?: number;
  /** Short (9:16, default) or long-form (16:9). */
  format?: AutoEditFormat;
  /** The take is taller than wide: in a 16:9 edit it is fitted (pillarboxed), never cropped to a strip. */
  sourcePortrait?: boolean;
  /** The brand kit's logo (one of the user's image assets), shown small top right. */
  logoAssetId?: string | null;
  /** Caption size over the caption template's own (1 = unchanged). */
  captionScale?: number;
  /** The progress bar image (2:1 frame width, accent left half), when the template uses one. */
  progressBarAssetId?: string | null;
  /** A full-frame 9:16 image with black cinema bars top and bottom, when the template uses one. */
  letterboxAssetId?: string | null;
  /** The template's sound effects, copied into the user's library, by the moment they play on. */
  sfx?: Partial<Record<SfxKind, { assetId: string; durationSec: number }>>;
  /** Toggle Reveal's switch, drawn off and on in the template's accent. */
  toggleAssets?: { off: string | null; on: string | null };
  newId: () => string;
}

/** A signature moment of the edit (the hook pack, a transition, a ramp), for the preview labels. */
export interface TrendMoment {
  at: number;
  label: string;
}

// ── Motion graphics (Phase 2) ───────────────────────────────────────────────
// Animated with keyframes because the export renders those; the editor's text
// entrance presets only play in the preview.

const EMPTY_GRAPHICS: AutoEditPlan["graphics"] = { keywords: [], points: [], topic: null, cta: null, reveal: null };

/** In at `delay` with a small overshoot, held, faded out over the last 0.2 s. */
export function popKeyframes(x: number, y: number, dur: number, delay = 0): TextKeyframe[] {
  const d = Math.min(delay, Math.max(0, dur - 0.6));
  const out = Math.max(d + 0.3, dur - 0.2);
  return [
    { t: r3(d), x, y, scale: 0.6, opacity: 0 },
    { t: r3(d + 0.12), x, y, scale: 1.08, opacity: 1 },
    { t: r3(d + 0.22), x, y, scale: 1, opacity: 1 },
    { t: r3(out), x, y, scale: 1, opacity: 1 },
    { t: r3(Math.max(out + 0.01, dur)), x, y, scale: 1, opacity: 0 },
  ];
}

/** Slides in from the left while fading up; fades out at the end. */
export function slideKeyframes(x: number, y: number, dur: number, delay = 0): TextKeyframe[] {
  const d = Math.min(delay, Math.max(0, dur - 0.6));
  const out = Math.max(d + 0.3, dur - 0.2);
  return [
    { t: r3(d), x: r3(Math.max(0, x - 0.08)), y, scale: 1, opacity: 0 },
    { t: r3(d + 0.25), x, y, scale: 1, opacity: 1 },
    { t: r3(out), x, y, scale: 1, opacity: 1 },
    { t: r3(Math.max(out + 0.01, dur)), x, y, scale: 1, opacity: 0 },
  ];
}

/** Fades up, holds, fades out. */
export function fadeKeyframes(x: number, y: number, dur: number, delay = 0): TextKeyframe[] {
  const d = Math.min(delay, Math.max(0, dur - 0.6));
  const out = Math.max(d + 0.3, dur - 0.25);
  return [
    { t: r3(d), x, y, scale: 1, opacity: 0 },
    { t: r3(d + 0.3), x, y, scale: 1, opacity: 1 },
    { t: r3(out), x, y, scale: 1, opacity: 1 },
    { t: r3(Math.max(out + 0.01, dur)), x, y, scale: 1, opacity: 0 },
  ];
}

/** Where on screen each graphic lives (y centres, 0..1), clear of the captions. */
// Point cards start after the hook title has gone, so they take its slot: lower, a
// two-line label ran into the captions (Listicle test, 2026-12-04).
export const GRAPHIC_Y = { bar: 0.004, topic: 0.09, keyword: 0.33, point: 0.19, cta: 0.42, chapter: 0.1 } as const;
export const GRAPHIC_X = { chapter: 0.05 } as const;

/**
 * Text sizes are a share of the frame's HEIGHT, which is 56% as tall in 16:9:
 * long-form scales titles and graphics up so they read like they do in a Short
 * (the first long-form render's hook title was tiny).
 */
export const LONG_FORM_TEXT_SCALE = 1.45;

const overlaps = (a: TimeRange, b: TimeRange) => a.start < b.end && b.start < a.end;

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function assembleAutoEditDoc(input: AssembleInput): { doc: TimelineDoc; durationSec: number; hookSec: number; moments: TrendMoment[] } {
  const { template: t, plan } = input;
  const segs = buildSegments(plan, input.sourceDurationSec);
  const total = r3(segmentsDuration(segs));
  const doc: TimelineDoc = structuredClone(DEFAULT_DOC);
  const format: AutoEditFormat = input.format ?? "short";
  const frame = FRAME_ASPECT[format];
  doc.aspect = format === "long" ? "16:9" : "9:16";
  doc.fps = 30;
  doc.magnet = true;
  doc.normalizeAudio = true;
  doc.cleanVoice = voicePlan(input.analysis?.audio);
  // Colour correction runs under the template's look — unless colour is off for this edit.
  const colourOn = input.colour !== false;
  const vision = input.analysis?.vision ?? null;
  const fix = colourOn ? correctionAdjust(input.analysis?.colour, correctionStrength(vision)) : null;
  // A landscape take cropped into 9:16 follows the speaker's face (the vision pass), not the centre.
  const focusX = input.focusX ?? (format === "short" && !input.sourcePortrait ? mainFaceX(vision) : undefined);
  // A landscape screen recording cropped to 9:16 loses most of the UI: fit it instead.
  const screenTake = format === "short" && !input.sourcePortrait && mostlyScreen(vision);

  const look = {
    ...(t.look.filter !== "none" ? { filter: t.look.filter } : {}),
    ...(t.look.effect ? { effect: t.look.effect, ...(t.look.effectStrength !== undefined ? { effectStrength: t.look.effectStrength } : {}) } : {}),
    adjust: combineAdjust(fix, t.look.adjust),
    fit: (format === "long" && input.sourcePortrait) || screenTake ? ("fit" as const) : ("fill" as const),
    ...(focusX !== undefined ? { focusX: Math.min(1, Math.max(0, focusX)) } : {}),
  };

  // Main lane: each segment, split at punch-in edges (and speaker turns / the reveal where the style uses them).
  const zooms = plan.zooms;
  const follow = t.speakerFollow && vision && Object.keys(vision.speakerFace).length > 0 ? speakerTurnPoints(input.words) : [];
  const reveal = t.revealWipe ? plan.graphics?.reveal ?? null : null;
  const fixes = input.lineFixes ?? [];
  for (const seg of segs) {
    const cutsAt = new Set<number>([seg.srcStart, seg.srcEnd]);
    for (const z of zooms) {
      if (z.start > seg.srcStart && z.start < seg.srcEnd) cutsAt.add(z.start);
      if (z.end > seg.srcStart && z.end < seg.srcEnd) cutsAt.add(z.end);
    }
    for (const p of follow) if (p > seg.srcStart + MIN_SEGMENT_SEC && p < seg.srcEnd - MIN_SEGMENT_SEC) cutsAt.add(p);
    if (reveal !== null && reveal > seg.srcStart + 0.6 && reveal < seg.srcEnd - 0.6) cutsAt.add(reveal);
    for (const f of fixes) {
      if (f.startSec > seg.srcStart + MIN_SEGMENT_SEC && f.startSec < seg.srcEnd) cutsAt.add(f.startSec);
      if (f.endSec > seg.srcStart && f.endSec < seg.srcEnd - MIN_SEGMENT_SEC) cutsAt.add(f.endSec);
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
      // No punch-in on a screen recording: zooming crops the UI the viewer needs to read.
      const zoomed = zooms.some((z) => mid >= z.start && mid < z.end) && shotAt(vision, mid)?.type !== "screen";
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
        ...(zoomed ? { scale: t.zoom.scale, ...(t.zoom.effect ? { effect: t.zoom.effect, effectStrength: 1 } : {}) } : {}),
      };
      // A re-voiced slip: the take's own sound is muted under the fix.
      if (fixes.some((f) => mid > f.startSec && mid < f.endSec)) clip.volume = 0;
      // Speaker follow: the crop centres on whoever talks most in this piece.
      if (follow.length && vision && !input.sourcePortrait) {
        const fx = speakerFaceX(input.words, vision, a, b);
        if (fx !== null) clip.focusX = fx;
      }
      doc.tracks.video.push(clip);
      a = b;
    }
  }

  // Captions: from the kept words only, one pass per segment.
  const spoken = wordsWithFixes(input.words, fixes);
  const words = t.cut.removeFillers ? spoken.filter((w) => !NON_WORD_FILLERS.has(w.word.toLowerCase().replace(/[^a-z']/g, ""))) : spoken;
  const cues: CaptionClip[] = [];
  // An empty captionTemplateId = captions switched off for this run.
  for (const seg of t.captionTemplateId ? segs : []) {
    const pseudo: VideoClip = {
      type: "video", id: "seg", assetId: input.assetId, srcIn: seg.srcStart, timelineStart: seg.tlStart,
      duration: seg.srcEnd - seg.srcStart, volume: 1, muted: false,
    };
    // A word belongs to the piece its middle plays in: one that only touches a
    // cut's edge was cut, and must not flash up as a caption.
    const heard = words.filter((w) => {
      const mid = (w.start + w.end) / 2000;
      return mid >= seg.srcStart && mid < seg.srcEnd;
    });
    cues.push(...wordsToCaptionCues(heard, pseudo, { templateId: t.captionTemplateId }).map((c) => ({ ...c, id: input.newId() })));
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
      // The user's own clip in another shape is cropped to fill the frame.
      ...(b.crop ? { crop: b.crop } : {}),
    };
    // Shot-match: the cutaway is pulled to the same target as the take, then
    // gets the same look, so it doesn't jump out of the edit.
    if (colourOn) {
      const shotAdjust = combineAdjust(correctionAdjust(b.colour), t.look.adjust);
      if (!isNeutral(shotAdjust)) overlay.adjust = shotAdjust;
    }
    doc.tracks.overlay.push(overlay);
  }
  // Style extras on the picture (each a no-op unless the template asks for it).
  if (t.beatSync && input.musicBeats?.length && input.music) beatSyncBroll(doc, input.musicBeats, input.music.durationSec, total);
  if (t.speedRamps) rampBroll(doc, input.newId);
  if (t.revealWipe && reveal !== null) revealWipe(doc, segs, reveal);
  if (t.splitScreen && vision && format === "short" && (input.sourceAspect ?? 0) > 1.2) addSplitScreen(doc, input, vision, input.sourceAspect!);
  if (t.lightLeaks && input.leakAssetId) addLightLeaks(doc, input.leakAssetId, total, input.newId);
  doc.tracks.overlay.sort((a, b) => a.timelineStart - b.timelineStart);

  // Trend packs: speed ramps on held beats, then the transition pack on the shot changes.
  const moments: TrendMoment[] = [];
  const trendSfx: { kind: SfxKind; at: number }[] = [];
  if (t.velocity) {
    for (const at of rampHeldBeats(doc, input.words, input.newId)) moments.push({ at, label: "Speed ramp" });
  }
  if (t.transitions) {
    const pointTimes = (plan.graphics?.points ?? []).map((p) => sourceToTimeline(segs, p.sec)?.tl).filter((x): x is number => x !== undefined);
    for (const tr of applyTransitionPack(doc, t.transitions, pointTimes, Math.max(1, t.hookTitle.enabled ? Math.min(t.hookTitle.maxSec, 2.5) : 1))) {
      moments.push({ at: tr.at, label: TRANSITION_LABEL[t.transitions.style] });
      if (tr.sfx) trendSfx.push({ kind: tr.sfx, at: tr.at - (tr.sfx === "whoosh" ? 0.12 : 0) });
    }
  }

  // Hook title over the opening seconds, wrapped to fit the 9:16 width. drawtext
  // neither wraps nor centres lines inside a block, so each line is its own
  // centred text clip, stacked and grouped (they move together in the editor).
  // A one-line title ran off both edges in the first Hinglish test.
  if (plan.hook.title && t.hookTitle.enabled && total > 1) {
    // Long-form opens YouTube-style: the title big and centred over a dimmed first shot.
    const intro = format === "long" && Boolean(input.dimAssetId);
    const h = intro ? { ...t.hookTitle, y: 0.5, maxSec: Math.max(t.hookTitle.maxSec, 2.5), fontSizePct: t.hookTitle.fontSizePct * 1.3 } : t.hookTitle;
    if (intro) {
      const d = r3(Math.min(h.maxSec, total));
      doc.tracks.image.push({
        type: "image", id: input.newId(), name: "Intro", assetId: input.dimAssetId!, timelineStart: 0, duration: d, x: 0.5, y: 0.5, scalePct: 1, opacity: 1,
        keyframes: [placeKf(0, 0.5, 0.5, 1, 1), placeKf(Math.max(0.1, d - 0.35), 0.5, 0.5, 1, 1), placeKf(d, 0.5, 0.5, 1, 0)],
      } satisfies ImageClip);
    }
    const { lines, fontSizePct } = fitTitle(plan.hook.title, h.fontFamily, h.fontSizePct * (format === "long" ? LONG_FORM_TEXT_SCALE : 1), frame);
    const groupId = lines.length > 1 ? input.newId() : undefined;
    const gap = fontSizePct * titleLineGap(plan.hook.title, Boolean(h.bgColor));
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
        keyframes: (h.entrance === "pop" ? popKeyframes : fadeKeyframes)(0.5, r3(h.y + (i - (lines.length - 1) / 2) * gap), r3(Math.min(h.maxSec, total)), 0.06 * i),
      };
      doc.tracks.text.push(title);
    });
    const hook = applyHookPack(doc, input, total);
    if (hook) {
      moments.unshift({ at: 0, label: hook.label });
      if (hook.sfx) trendSfx.push(hook.sfx);
    }
  }

  addGraphics(doc, input, segs, total);
  if (input.logoAssetId && total > 1) {
    const at = logoPlacement(format);
    doc.tracks.image.push({
      type: "image", id: input.newId(), name: "Brand logo", assetId: input.logoAssetId,
      timelineStart: 0, duration: total, x: at.x, y: at.y, scalePct: at.scalePct, opacity: 0.9,
    } satisfies ImageClip);
  }
  addSoundEffects(doc, input, total, trendSfx);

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

  // Re-voiced line fixes play over their (muted) slip.
  for (const f of input.lineFixes ?? []) {
    const at = sourceToTimeline(segs, f.startSec)?.tl;
    if (at === undefined) continue;
    const dur = Math.min(f.durationSec, total - at);
    if (dur < 0.2) continue;
    doc.tracks.audio.push({ type: "audio", id: input.newId(), name: "Line fix", assetId: f.assetId, srcIn: 0, timelineStart: r3(at), duration: r3(dur), volume: 1 } as AudioClip);
  }

  // The moved hook plays first: its pieces are the segments inside its range.
  const hook = plan.hook.range;
  const hookSec = hook
    ? r3(segs.filter((g) => g.srcStart >= hook.start - 0.001 && g.srcEnd <= hook.end + 0.001 && g.tlStart < 10).reduce((n, g) => n + (g.srcEnd - g.srcStart), 0))
    : 0;
  // Velocity's hook: a held frame of the speaker under the title, then a flash snaps into speed.
  if (t.hookStyle === "freezeSnap" && plan.hook.title && t.hookTitle.enabled && doc.tracks.video.length > 0 && total > 2) {
    const held = prependFreeze(doc, input, FREEZE_SEC);
    if (held) {
      moments.unshift({ at: 0, label: "Freeze, then snap" });
      return { doc, durationSec: r3(total + FREEZE_SEC), hookSec: r3(hookSec + FREEZE_SEC), moments: moments.map((m, i) => (i === 0 ? m : { ...m, at: r3(m.at + FREEZE_SEC) })) };
    }
  }
  return { doc, durationSec: total, hookSec, moments };
}

/**
 * Sound effects on the edit's own moments: a whoosh as each B-roll cutaway
 * comes in, a pop as each motion graphic appears, a hit on each punch-in, and
 * a riser that lands on the last big punch-in (the reveal). Placed by
 * priority — riser, pops, whooshes, hits — and capped at SFX_LIMITS.per10Sec
 * in any 10 s, so a busy edit doesn't turn into a sound board.
 */
export function addSoundEffects(doc: TimelineDoc, input: AssembleInput, total: number, trend: { kind: SfxKind; at: number }[] = []) {
  const fx = input.sfx ?? {};
  const want: { kind: SfxKind; at: number }[] = [];
  // The trend packs' own moments (the hook drop, each transition) come first.
  for (const m of trend) if (fx[m.kind]) want.push(m);

  // Punch-ins start where a scaled clip follows an unscaled one.
  const zoomStarts = doc.tracks.video
    .filter((c, i, all) => (c.scale ?? 1) > 1 && (all[i - 1]?.scale ?? 1) <= 1)
    .map((c) => c.timelineStart);
  if (fx.riser) {
    const reveal = [...zoomStarts].reverse().find((t) => t >= total * 0.4 && t >= fx.riser!.durationSec);
    if (reveal !== undefined) want.push({ kind: "riser", at: reveal - fx.riser.durationSec });
  }
  if (fx.pop) {
    // One pop per graphic: grouped lines appear together.
    const seen = new Set<string>();
    for (const t of doc.tracks.text) {
      if (!t.name) continue; // the hook title opens on the first frame — no pop over the first word
      const key = t.groupId ?? t.id;
      if (seen.has(key)) continue;
      seen.add(key);
      want.push({ kind: "pop", at: t.timelineStart });
    }
  }
  if (fx.whoosh) for (const o of doc.tracks.overlay) want.push({ kind: "whoosh", at: o.timelineStart - 0.15 });
  if (fx.hit) for (const z of zoomStarts) want.push({ kind: "hit", at: z });

  const placed: { kind: SfxKind; at: number; dur: number }[] = [];
  for (const w of want) {
    const track = fx[w.kind]!;
    const at = Math.max(0, w.at);
    if (at > total - 0.3) continue;
    if (placed.some((p) => Math.abs(p.at - at) < SFX_LIMITS.minGapSec)) continue;
    if (placed.filter((p) => Math.abs(p.at - at) < 10).length >= SFX_LIMITS.per10Sec) continue;
    placed.push({ kind: w.kind, at, dur: Math.min(track.durationSec, total - at) });
  }
  for (const p of placed.sort((a, b) => a.at - b.at)) {
    if (p.dur < MIN_CLIP_DURATION) continue;
    doc.tracks.audio.push({
      type: "audio",
      id: input.newId(),
      name: `SFX · ${p.kind}`,
      assetId: fx[p.kind]!.assetId,
      srcIn: 0,
      timelineStart: r3(p.at),
      duration: r3(p.dur),
      volume: input.template.sfx.volume,
    } satisfies AudioClip);
  }
}

/**
 * Keyword pops, numbered point cards, the topic tag, the CTA end card and the
 * progress bar. Each kind has its own screen zone; a graphic that would land
 * on another in the same zone (or on the hook title) is dropped, not stacked.
 */
function addGraphics(doc: TimelineDoc, input: AssembleInput, segs: Segment[], total: number) {
  const { template: t } = input;
  const g = t.graphics;
  const plan = input.plan.graphics ?? EMPTY_GRAPHICS;
  const frame = FRAME_ASPECT[input.format ?? "short"];
  const k = input.format === "long" ? LONG_FORM_TEXT_SCALE : 1;
  const hookEnd = doc.tracks.text.reduce((m, c) => Math.max(m, c.timelineStart + c.duration), 0);
  const upper: TimeRange[] = hookEnd > 0 ? [{ start: 0, end: hookEnd }] : [];
  const stroke = { strokeColor: "#000000", strokeWidthPct: 0.004 };
  // Outlined pops (keywords, counters, price) in the accent — unless it's too dark to read
  // over footage (a navy brand kit vanished on a dark background in testing): then white.
  const popInk = readableInk(g.accent);
  const text = (over: Partial<TextClip> & Pick<TextClip, "text" | "timelineStart" | "duration" | "fontSizePct" | "y">): TextClip => ({
    type: "text",
    id: input.newId(),
    fontFamily: g.fontFamily,
    color: "#ffffff",
    bold: true,
    align: "center",
    x: 0.5,
    bgColor: null,
    ...over,
    timelineStart: r3(over.timelineStart),
    duration: r3(over.duration),
  });

  // CTA end card: claimed first, so nothing else lands on the closing seconds.
  let ctaStart = total;
  if (plan.cta && g.cta && total >= 6) {
    const dur = Math.min(2.5, total * 0.25);
    ctaStart = total - dur;
    // Product Showcase: the price, as said, sits big above the call to action.
    if (g.priceCard && plan.price) {
      const py = r3(GRAPHIC_Y.cta - 0.1 * k);
      doc.tracks.text.push(text({
        name: "Price", text: plan.price, timelineStart: ctaStart, duration: dur, fontSizePct: 0.085 * k, y: py,
        color: popInk, ...stroke,
        keyframes: popKeyframes(0.5, py, r3(dur)),
      }));
    }
    const { lines, fontSizePct } = fitTitle(plan.cta, g.fontFamily, 0.05 * k, frame);
    const groupId = lines.length > 1 ? input.newId() : undefined;
    const gap = fontSizePct * Math.max(1.5, titleLineGap(plan.cta, true));
    lines.forEach((line, i) => {
      const y = r3(GRAPHIC_Y.cta + (i - (lines.length - 1) / 2) * gap);
      doc.tracks.text.push(text({
        ...(groupId ? { groupId } : {}),
        name: "Call to action",
        text: line, timelineStart: ctaStart, duration: dur, fontSizePct, y,
        color: g.onAccent, bgColor: g.accent,
        keyframes: popKeyframes(0.5, y, r3(dur), 0.05 * i),
      }));
    });
  }

  // Topic tag, just after the hook title.
  if (plan.topic && g.topic) {
    const start = hookEnd > 0 ? hookEnd + 0.3 : 0.5;
    const dur = Math.min(3, ctaStart - start);
    if (dur >= 1.5) {
      doc.tracks.text.push(text({
        name: "Topic",
        text: plan.topic, timelineStart: start, duration: dur, fontSizePct: 0.032 * k, y: GRAPHIC_Y.topic,
        color: g.onAccent, bgColor: g.accent, bold: false,
        keyframes: slideKeyframes(0.5, GRAPHIC_Y.topic, r3(dur)),
      }));
    }
  }

  // Numbered point cards: from where the point starts until the next one.
  const pts = plan.points
    .map((p) => ({ ...p, at: sourceToTimeline(segs, p.sec)?.tl ?? null }))
    .filter((p): p is typeof p & { at: number } => p.at !== null && p.at >= hookEnd && p.at < ctaStart - 1)
    .sort((a, b) => a.at - b.at);
  pts.forEach((p, i) => {
    const next = pts[i + 1]?.at ?? ctaStart;
    const dur = Math.min(3.5, next - p.at - 0.15, ctaStart - p.at);
    if (dur < 1.2) return;
    const groupId = input.newId();
    const numY = GRAPHIC_Y.point;
    doc.tracks.text.push(text({
      groupId, name: `Point ${p.number}`,
      text: String(p.number), timelineStart: p.at, duration: dur, fontSizePct: 0.075 * k, y: numY,
      color: g.onAccent, bgColor: g.accent,
      keyframes: popKeyframes(0.5, numY, r3(dur)),
    }));
    // The label sits on a dark pill: readable over any B-roll, and (unlike an
    // outline) it keeps the export's faux-bold.
    const { lines, fontSizePct } = fitTitle(p.label, g.fontFamily, 0.045 * k, frame);
    lines.forEach((line, j) => {
      const y = r3(numY + 0.08 * k + j * fontSizePct * 1.5);
      doc.tracks.text.push(text({
        groupId, name: `Point ${p.number}`,
        text: line, timelineStart: p.at, duration: dur, fontSizePct, y, bgColor: "#000000",
        keyframes: slideKeyframes(0.5, y, r3(dur), 0.08 + 0.04 * j),
      }));
    });
    upper.push({ start: p.at, end: p.at + dur });
  });

  // Keyword pops, wherever the upper zone is free.
  for (const kw of plan.keywords) {
    const at = sourceToTimeline(segs, kw.sec)?.tl;
    if (at === undefined) continue;
    const dur = Math.min(1.2, ctaStart - at);
    if (dur < 0.7) continue;
    const win = { start: at, end: at + dur };
    if (upper.some((u) => overlaps(u, win))) continue;
    upper.push(win);
    // A single number counts up instead of just appearing.
    const frames = counterFrames(digitsForCounter(kw.text).toUpperCase());
    if (frames) {
      const { fontSizePct } = fitTitle(frames[frames.length - 1]!, g.fontFamily, 0.07 * k, frame);
      const y = GRAPHIC_Y.keyword;
      const groupId = input.newId();
      frames.forEach((f, i) => {
        const last = i === frames.length - 1;
        const start = at + i * COUNTER_STEP_SEC;
        const d = last ? at + dur - start : COUNTER_STEP_SEC;
        if (d <= 0.02) return;
        const s = counterScale(i * COUNTER_STEP_SEC);
        doc.tracks.text.push(text({
          groupId, name: "Counter", text: f, timelineStart: start, duration: d, fontSizePct, y,
          color: popInk, ...stroke,
          keyframes: last
            ? [{ t: 0, x: 0.5, y, scale: s, opacity: 1 }, { t: r3(Math.min(0.1, d / 2)), x: 0.5, y, scale: 1, opacity: 1 }, { t: r3(Math.max(0.12, d - 0.2)), x: 0.5, y, scale: 1, opacity: 1 }, { t: r3(d), x: 0.5, y, scale: 1, opacity: 0 }]
            : [{ t: 0, x: 0.5, y, scale: s, opacity: i === 0 ? 0.4 : 1 }],
        }));
      });
      continue;
    }
    const { lines, fontSizePct } = fitTitle(kw.text.toUpperCase(), g.fontFamily, 0.07 * k, frame);
    const groupId = lines.length > 1 ? input.newId() : undefined;
    lines.forEach((line, i) => {
      const y = r3(GRAPHIC_Y.keyword + (i - (lines.length - 1) / 2) * fontSizePct * 1.15);
      doc.tracks.text.push(text({
        ...(groupId ? { groupId } : {}),
        name: "Keyword",
        text: line, timelineStart: at, duration: dur, fontSizePct, y,
        color: popInk, ...stroke,
        keyframes: popKeyframes(0.5, y, r3(dur)),
      }));
    });
  }
  addExtras(doc, input, segs, total, { ctaStart, hookEnd, upper, text, k });
  doc.tracks.text.sort((a, b) => a.timelineStart - b.timelineStart);

  // Long-form chapter cards: top left, YouTube-style, 3 s each.
  for (const c of g.chapters ? plan.chapters ?? [] : []) {
    const at = sourceToTimeline(segs, c.sec)?.tl;
    if (at === undefined || at < hookEnd) continue;
    const dur = Math.min(3, ctaStart - at);
    if (dur < 1.5) continue;
    doc.tracks.text.push(text({
      name: "Chapter",
      text: c.title, timelineStart: at, duration: dur, fontSizePct: 0.04 * k, x: GRAPHIC_X.chapter, y: GRAPHIC_Y.chapter, align: "left",
      color: "#ffffff", bgColor: "#000000",
      keyframes: slideKeyframes(GRAPHIC_X.chapter, GRAPHIC_Y.chapter, r3(dur)),
    }));
  }

  // Before / After: a BEFORE tag up to the reveal, AFTER from it.
  const reveal = plan.reveal !== null && plan.reveal !== undefined ? sourceToTimeline(segs, plan.reveal)?.tl ?? null : null;
  if (g.beforeAfter && reveal !== null) {
    const beforeStart = Math.max(hookEnd, 0.3);
    const tag = (label: string, start: number, dur: number, fill: string, ink: string) => {
      if (dur < 1) return;
      doc.tracks.text.push(text({
        name: label === "BEFORE" ? "Before tag" : "After tag",
        text: label, timelineStart: start, duration: dur, fontSizePct: 0.04 * k, y: GRAPHIC_Y.topic,
        color: ink, bgColor: fill,
        keyframes: popKeyframes(0.5, GRAPHIC_Y.topic, r3(dur)),
      }));
    };
    tag("BEFORE", beforeStart, Math.min(reveal, ctaStart) - beforeStart - 0.05, "#111111", "#ffffff");
    tag("AFTER", reveal, Math.min(4, ctaStart - reveal), g.accent, g.onAccent);
  }

  // Progress bar: an image twice the frame width whose left half is the bar;
  // sliding its centre from 0 to 1 moves the bar's edge across the frame.
  if (g.progressBar && input.progressBarAssetId && total > 2) {
    const bar: ImageClip = {
      type: "image",
      id: input.newId(),
      name: "Progress bar",
      assetId: input.progressBarAssetId,
      timelineStart: 0,
      duration: total,
      x: 0,
      y: GRAPHIC_Y.bar,
      scalePct: 2,
      opacity: 0.95,
      keyframes: [
        { t: 0, x: 0, y: GRAPHIC_Y.bar, scale: 1, opacity: 0.95, rotation: 0 },
        { t: total, x: 1, y: GRAPHIC_Y.bar, scale: 1, opacity: 0.95, rotation: 0 },
      ],
    };
    doc.tracks.image.push(bar);
  }

  // Letterbox: black bars over the whole edit (Cinematic Vlog), under the text.
  if (t.look.letterbox && input.letterboxAssetId && total > 1) {
    doc.tracks.image.unshift({
      type: "image",
      id: input.newId(),
      name: "Letterbox",
      assetId: input.letterboxAssetId,
      timelineStart: 0,
      duration: total,
      x: 0.5,
      y: 0.5,
      scalePct: 1,
      opacity: 1,
    } satisfies ImageClip);
  }
}

/** An accent dark enough to vanish over footage reads as white instead (black-outlined text). */
export function readableInk(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(n)) return "#ffffff";
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 90 ? "#ffffff" : hex;
}

/** The counter's size along the usual pop curve (it grows in while counting). */
export function counterScale(tau: number): number {
  if (tau < 0.12) return r3(0.6 + (0.48 * tau) / 0.12);
  if (tau < 0.22) return r3(1.08 - (0.08 * (tau - 0.12)) / 0.1);
  return 1;
}

/** Most of the take is a screen recording (by the vision pass). */
export function mostlyScreen(vision: TakeVision | null | undefined): boolean {
  const shots = vision?.shots ?? [];
  const total = shots.reduce((a, s) => a + (s.endSec - s.startSec), 0);
  const screen = shots.filter((s) => s.type === "screen").reduce((a, s) => a + (s.endSec - s.startSec), 0);
  return total > 0 && screen / total >= 0.6;
}

/**
 * A box on the source picture → where it lands in the output frame, given how
 * the take is framed (filled and cropped around focusX, or fitted). Centre and
 * width in frame fractions; null when it falls outside the frame.
 */
export function mapBoxToFrame(
  box: { x: number; y: number; w: number; h: number },
  srcAspect: number,
  frameAspect: number,
  fit: "fill" | "fit",
  focusX = 0.5,
): { cx: number; cy: number; w: number } | null {
  const bx = box.x + box.w / 2, by = box.y + box.h / 2;
  let cx = bx, cy = by, w = box.w;
  if (fit === "fill") {
    if (srcAspect > frameAspect) {
      const v = frameAspect / srcAspect;
      const left = Math.min(1 - v, Math.max(0, focusX - v / 2));
      cx = (bx - left) / v; w = box.w / v;
    } else if (srcAspect < frameAspect) {
      const v = srcAspect / frameAspect;
      cy = (by - (1 - v) / 2) / v;
    }
  } else if (srcAspect > frameAspect) {
    const v = frameAspect / srcAspect;
    cy = (1 - v) / 2 + by * v;
  } else if (srcAspect < frameAspect) {
    const v = srcAspect / frameAspect;
    cx = (1 - v) / 2 + bx * v; w = box.w * v;
  }
  if (cx < 0.03 || cx > 0.97 || cy < 0.03 || cy > 0.97) return null;
  return { cx: r3(cx), cy: r3(cy), w: r3(w) };
}

const placeKf = (t: number, x: number, y: number, scale: number, opacity: number, rotation = 0) =>
  ({ t: r3(t), x: r3(Math.min(1, Math.max(0, x))), y: r3(Math.min(1, Math.max(0, y))), scale, opacity, rotation });

/** Pops an image in and out (image keyframes: scale is a multiplier on scalePct). */
function imagePop(x: number, y: number, dur: number, rotation = 0) {
  const out = Math.max(0.35, dur - 0.2);
  return [placeKf(0, x, y, 0.3, 0, rotation), placeKf(0.12, x, y, 1.12, 1, rotation), placeKf(0.22, x, y, 1, 1, rotation), placeKf(out, x, y, 1, 1, rotation), placeKf(Math.max(out + 0.01, dur), x, y, 1, 0, rotation)];
}

const MAX_CALLOUTS = 6;

/**
 * PRD follow-up graphics: the name lower third, emoji pops, news source cards
 * and on-screen callouts (a drawn ring + arrow on what the speaker points at).
 */
function addExtras(
  doc: TimelineDoc,
  input: AssembleInput,
  segs: Segment[],
  total: number,
  ctx: {
    ctaStart: number;
    hookEnd: number;
    upper: TimeRange[];
    text: (over: Partial<TextClip> & Pick<TextClip, "text" | "timelineStart" | "duration" | "fontSizePct" | "y">) => TextClip;
    k: number;
  },
) {
  const { template: t } = input;
  const g = t.graphics;
  const plan = input.plan.graphics ?? EMPTY_GRAPHICS;
  const format = input.format ?? "short";
  const FA = FRAME_ASPECT[format];
  const { ctaStart, hookEnd, upper, text, k } = ctx;
  const brollWindows = doc.tracks.overlay.map((o) => ({ start: o.timelineStart, end: o.timelineStart + o.duration }));

  // Name lower third: a dark bar with the accent edge, name over role, sliding in.
  if (g.lowerThird && plan.name) {
    // Said during the hook title (people introduce themselves first): it follows the title.
    const said = sourceToTimeline(segs, plan.name.sec)?.tl;
    const at = said === undefined ? undefined : Math.max(said, hookEnd > 0 ? hookEnd + 0.2 : 0.5);
    const dur = at === undefined ? 0 : Math.min(3.2, ctaStart - at);
    if (at !== undefined && dur >= 1.5) {
      const barW = format === "long" ? 0.36 : 0.66;
      const barH = barW * (200 / 900) * FA;
      const x = format === "long" ? 0.05 + barW / 2 : 0.5;
      const y = format === "long" ? 0.8 : 0.6;
      const left = x - barW / 2;
      if (input.shapeAssets?.lowerBar) {
        doc.tracks.image.push({
          type: "image", id: input.newId(), name: "Lower third", assetId: input.shapeAssets.lowerBar,
          timelineStart: r3(at), duration: r3(dur), x: r3(x), y, scalePct: barW, opacity: 1,
          keyframes: [placeKf(0, x - 0.06, y, 1, 0), placeKf(0.25, x, y, 1, 1), placeKf(dur - 0.25, x, y, 1, 1), placeKf(dur, x, y, 1, 0)],
        } satisfies ImageClip);
      }
      const groupId = input.newId();
      const tx = r3(left + barW * 0.07);
      const nameY = r3(plan.name.role ? y - barH * 0.16 : y);
      doc.tracks.text.push(text({
        groupId, name: "Lower third", text: plan.name.name, timelineStart: at, duration: dur,
        fontSizePct: r3(barH * (plan.name.role ? 0.34 : 0.42)), x: tx, y: nameY, align: "left", color: "#ffffff",
        keyframes: slideKeyframes(tx, nameY, r3(dur), 0.08),
      }));
      if (plan.name.role) {
        const roleY = r3(y + barH * 0.2);
        doc.tracks.text.push(text({
          groupId, name: "Lower third", text: plan.name.role, timelineStart: at, duration: dur,
          fontSizePct: r3(barH * 0.24), x: tx, y: roleY, align: "left", color: "#d1d5db", bold: false,
          keyframes: slideKeyframes(tx, roleY, r3(dur), 0.14),
        }));
      }
    }
  }

  // Emoji pops in the upper zone, alternating sides, wherever it's free.
  let side = 0;
  for (const e of plan.emoji ?? []) {
    const assetId = input.emojiAssets?.[e.emoji];
    const at = sourceToTimeline(segs, e.sec)?.tl;
    if (!assetId || at === undefined) continue;
    const dur = Math.min(1.1, ctaStart - at);
    const win = { start: at, end: at + dur };
    if (dur < 0.7 || upper.some((u) => overlaps(u, win))) continue;
    upper.push(win);
    const x = side++ % 2 === 0 ? 0.28 : 0.72;
    const y = 0.3;
    const rot = side % 2 === 0 ? 8 : -8;
    doc.tracks.image.push({
      type: "image", id: input.newId(), name: "Emoji", assetId,
      timelineStart: r3(at), duration: r3(dur), x, y, scalePct: format === "long" ? 0.09 : 0.18, opacity: 1,
      keyframes: imagePop(x, y, r3(dur), rot),
    } satisfies ImageClip);
  }

  // News source cards, small, bottom left.
  for (const s of g.sourceCards ? plan.sources ?? [] : []) {
    const at = sourceToTimeline(segs, s.sec)?.tl;
    if (at === undefined || at < hookEnd) continue;
    const dur = Math.min(3, ctaStart - at);
    if (dur < 1.2) continue;
    const x = 0.05, y = format === "long" ? 0.86 : 0.64;
    doc.tracks.text.push(text({
      name: "Source", text: s.text, timelineStart: at, duration: dur, fontSizePct: r3(0.026 * k), x, y, align: "left",
      color: "#ffffff", bgColor: "#000000", bold: false,
      keyframes: slideKeyframes(x, y, r3(dur)),
    }));
  }

  // Callouts: a drawn ring on what the speaker points at, with an arrow sliding toward it.
  const pointers = g.callouts ? input.analysis?.vision?.pointers ?? [] : [];
  const ringId = input.shapeAssets?.ring;
  if (pointers.length && ringId && input.sourceAspect) {
    const main = doc.tracks.video[0];
    const fit = main?.fit === "fit" ? "fit" : "fill";
    let last = -Infinity;
    let made = 0;
    for (const p of [...pointers].sort((a, b) => a.t - b.t)) {
      if (made >= MAX_CALLOUTS) break;
      const at = sourceToTimeline(segs, p.t)?.tl;
      if (at === undefined || at < hookEnd || at - last < 2.5) continue;
      const dur = Math.min(2, ctaStart - at);
      if (dur < 1) continue;
      const win = { start: at, end: at + dur };
      if (brollWindows.some((b) => overlaps(b, win))) continue;
      const clip = doc.tracks.video.find((c) => at >= c.timelineStart && at < c.timelineStart + c.duration);
      if (!clip || (clip.scale ?? 1) > 1.001) continue;
      const m = mapBoxToFrame(p.box, input.sourceAspect, FA, fit, clip.focusX ?? 0.5);
      if (!m) continue;
      const ringW = Math.min(0.8, Math.max(0.12, m.w * 1.6));
      doc.tracks.image.push({
        type: "image", id: input.newId(), name: `Callout · ${p.label}`, assetId: ringId,
        timelineStart: r3(at), duration: r3(dur), x: m.cx, y: m.cy, scalePct: r3(ringW), opacity: 1,
        keyframes: imagePop(m.cx, m.cy, r3(dur)),
      } satisfies ImageClip);
      const arrowId = input.shapeAssets?.arrow;
      if (arrowId) {
        const arrowW = Math.min(0.3, Math.max(0.1, ringW * 0.55));
        const leftX = m.cx - ringW / 2 - arrowW / 2 - 0.01;
        const onLeft = leftX - arrowW / 2 > 0.02;
        const ax = r3(onLeft ? leftX : Math.min(0.98, m.cx + ringW / 2 + arrowW / 2 + 0.01));
        const rot = onLeft ? 0 : 180;
        const from = onLeft ? ax - 0.06 : ax + 0.06;
        doc.tracks.image.push({
          type: "image", id: input.newId(), name: "Callout arrow", assetId: arrowId,
          timelineStart: r3(at + 0.1), duration: r3(dur - 0.1), x: ax, y: m.cy, scalePct: r3(arrowW), opacity: 1, rotationDeg: rot,
          keyframes: [placeKf(0, from, m.cy, 1, 0, rot), placeKf(0.25, ax, m.cy, 1, 1, rot), placeKf(dur - 0.35, ax, m.cy, 1, 1, rot), placeKf(dur - 0.1, ax, m.cy, 1, 0, rot)],
        } satisfies ImageClip);
      }
      last = at;
      made++;
    }
  }
}

// ── Template extras on the picture (PRD template gaps) ─────────────────────

/** Source seconds where the talking passes from one diarized speaker to another. */
export function speakerTurnPoints(words: WordTiming[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1]!, b = words[i]!;
    if (a.speaker && b.speaker && a.speaker !== b.speaker) out.push(r3((a.end + b.start) / 2000));
  }
  return out;
}

/** Horizontal centre of the face of whoever talks most between two source seconds (null = unknown). */
export function speakerFaceX(words: WordTiming[], vision: TakeVision, from: number, to: number): number | null {
  const talk = new Map<string, number>();
  for (const w of words) {
    if (!w.speaker) continue;
    const ov = Math.min(to, w.end / 1000) - Math.max(from, w.start / 1000);
    if (ov > 0) talk.set(w.speaker, (talk.get(w.speaker) ?? 0) + ov);
  }
  const top = [...talk.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  if (!top) return null;
  const idx = vision.speakerFace[top];
  const face = idx === undefined ? undefined : shotAt(vision, (from + to) / 2)?.faces[idx];
  return face ? r3(face.x + face.w / 2) : null;
}

/** B-roll inserts move (at most 0.3 s) onto the nearest beat of the music bed. */
function beatSyncBroll(doc: TimelineDoc, beats: number[], musicLen: number, total: number) {
  const onTimeline: number[] = [];
  for (let at = 0; at < total; at += musicLen) for (const b of beats) if (b < musicLen && at + b < total) onTimeline.push(at + b);
  for (const o of doc.tracks.overlay) {
    const near = onTimeline.reduce((best, b) => (Math.abs(b - o.timelineStart) < Math.abs(best - o.timelineStart) ? b : best), Infinity);
    if (!Number.isFinite(near) || Math.abs(near - o.timelineStart) > 0.3) continue;
    const start = r3(Math.max(0, near));
    o.duration = r3(Math.min(o.duration, total - start));
    o.timelineStart = start;
  }
}

/** Each B-roll shot of 1.6 s or more: real time, then a slow-motion tail (0.5×). */
function rampBroll(doc: TimelineDoc, newId: () => string) {
  const out: OverlayClip[] = [];
  for (const o of doc.tracks.overlay) {
    if (o.duration < 1.6 || (o.speed ?? 1) !== 1) { out.push(o); continue; }
    const d1 = r3(o.duration * 0.55);
    const d2 = r3(o.duration - d1);
    out.push({ ...o, duration: d1, fadeOut: 0 });
    out.push({ ...structuredClone(o), id: newId(), timelineStart: r3(o.timelineStart + d1), duration: d2, srcIn: r3(o.srcIn + d1), speed: 0.5, fadeIn: 0 });
  }
  doc.tracks.overlay = out;
}

/** Before / After: the clip that ends on the reveal wipes into it. */
function revealWipe(doc: TimelineDoc, segs: Segment[], reveal: number) {
  const at = sourceToTimeline(segs, reveal)?.tl;
  if (at === undefined) return;
  // The cut at the reveal, or the nearest one within 0.7 s (a reveal right after a cut isn't split again).
  let i = -1;
  let best = 0.7;
  doc.tracks.video.forEach((c, k) => {
    const d = Math.abs(c.timelineStart + c.duration - at);
    if (d < best && k < doc.tracks.video.length - 1) { best = d; i = k; }
  });
  const before = doc.tracks.video[i], after = doc.tracks.video[i + 1];
  if (!before || !after || before.duration < 0.8 || after.duration < 0.8) return;
  before.transitionOut = "wipe";
  before.transitionDurationSec = 0.5;
}

/**
 * Podcast split screen: while two people share the frame, one face fills each
 * half of the 9:16 picture — two cropped copies of the same take over the
 * main lane — with each speaker's name when the planner heard it.
 */
function addSplitScreen(doc: TimelineDoc, input: AssembleInput, vision: TakeVision, srcAspect: number) {
  const halfAspect = 1080 / 960;
  const cropW = Math.min(1, r3(halfAspect / srcAspect));
  const names = input.plan.graphics?.speakers ?? {};
  const faceName = new Map<number, string>();
  for (const [spk, idx] of Object.entries(vision.speakerFace)) if (names[spk]) faceName.set(idx, names[spk]);
  let lanesUsed = false;
  const g = input.template.graphics;
  for (const c of doc.tracks.video) {
    const mid = c.srcIn + c.duration / 2;
    const shot = shotAt(vision, mid);
    if (!shot || shot.type !== "two_people" || shot.faces.length < 2) continue;
    if (doc.tracks.overlay.length > MAX_CLIPS_PER_TRACK - 4) break;
    const faces = [shot.faces[0]!, shot.faces[shot.faces.length - 1]!];
    faces.forEach((f, half) => {
      const cx = f.x + f.w / 2;
      const x = r3(Math.min(1 - cropW, Math.max(0, cx - cropW / 2)));
      doc.tracks.overlay.push({
        type: "overlay", id: input.newId(), assetId: c.assetId, srcIn: c.srcIn, timelineStart: c.timelineStart, duration: c.duration,
        volume: 0, muted: true, x: 0.5, y: half === 0 ? 0.25 : 0.75, scalePct: 1, lane: half,
        crop: { x, y: 0, w: cropW, h: 1 },
        ...(c.adjust ? { adjust: structuredClone(c.adjust) } : {}),
      });
      const name = faceName.get(half === 0 ? 0 : shot.faces.length - 1);
      if (name) {
        const y = half === 0 ? 0.455 : 0.955;
        doc.tracks.text.push({
          type: "text", id: input.newId(), name: "Speaker label", text: name, timelineStart: c.timelineStart, duration: c.duration,
          fontFamily: g.fontFamily, fontSizePct: 0.026, color: g.onAccent, bgColor: g.accent, bold: true, align: "left", x: 0.04, y,
        });
      }
    });
    lanesUsed = true;
  }
  // Cutaways stay above the split halves.
  if (lanesUsed) for (const o of doc.tracks.overlay) if (!o.crop) o.lane = 2;
}

/** Aesthetic: a warm light leak drifts through every ~6 s (and as B-roll comes in), at most 5. */
function addLightLeaks(doc: TimelineDoc, assetId: string, total: number, newId: () => string) {
  const moments = new Set<number>();
  for (let t = 3; t < total - 2; t += 6) moments.add(r3(t));
  for (const o of doc.tracks.overlay) if (o.timelineStart > 1 && o.timelineStart < total - 2) moments.add(r3(o.timelineStart - 0.3));
  const picked = [...moments].sort((a, b) => a - b).filter((t, i, arr) => i === 0 || t - arr[i - 1]! >= 3).slice(0, 5);
  picked.forEach((at, i) => {
    const dur = Math.min(1.8, total - at);
    if (dur < 1) return;
    const x = i % 2 === 0 ? 0.5 : 0.5;
    doc.tracks.image.push({
      type: "image", id: newId(), name: "Light leak", assetId, timelineStart: at, duration: r3(dur), x, y: 0.5, scalePct: 1, opacity: 0,
      ...(i % 2 === 1 ? { flipH: true } : {}),
      keyframes: [placeKf(0, x, 0.5, 1, 0), placeKf(dur * 0.4, x, 0.5, 1, 0.55), placeKf(dur, x, 0.5, 1, 0)],
    } satisfies ImageClip);
  });
}

// ── Trend packs (2026-12-11) ────────────────────────────────────────────────
// Hook packs (how the first seconds land), transition packs (what happens
// between shots) and Velocity's speed ramps. All of it is ordinary editor
// clips and settings, so every choice stays editable in the editor.

/** The frame Velocity holds before it snaps into speed (seconds). */
export const FREEZE_SEC = 0.6;
/** More transitions than this in one edit read as a gimmick. */
export const MAX_TRANSITIONS = 14;
/** At most this many speed ramps per edit, this far apart. */
export const MAX_RAMPS = 4;
export const RAMP_SPACING_SEC = 4;
/** A held beat this long (no words) can ramp; the slow piece plays at RAMP_SPEED. */
export const RAMP_MIN_GAP_SEC = 0.3;
export const RAMP_SPEED = 0.5;

/**
 * Each transition style as editor settings: the xfade preset on the outgoing
 * clip, an effect over the start of the incoming one (and the end of the
 * outgoing one, for a whip), and the sound it plays.
 */
export const TRANSITION_RECIPE: Record<TransitionStyle, {
  preset: TransitionPreset;
  sec: number;
  next?: { effect: EffectPreset; sec: number };
  prevTail?: { effect: EffectPreset; sec: number };
  sfx: SfxKind | null;
}> = {
  flash: { preset: "dipToWhite", sec: 0.2, next: { effect: "shake", sec: 0.3 }, sfx: "hit" },
  whip: { preset: "smoothLeft", sec: 0.22, next: { effect: "whipBlur", sec: 0.16 }, prevTail: { effect: "whipBlur", sec: 0.14 }, sfx: "whoosh" },
  glitch: { preset: "pixelize", sec: 0.2, next: { effect: "glitch", sec: 0.35 }, sfx: "hit" },
  zoom: { preset: "zoomIn", sec: 0.22, sfx: "whoosh" },
  dissolve: { preset: "dissolve", sec: 0.35, sfx: null },
  slide: { preset: "slideUp", sec: 0.25, sfx: "whoosh" },
  dip: { preset: "dipToBlack", sec: 0.3, sfx: null },
};

export const TRANSITION_LABEL: Record<TransitionStyle, string> = {
  flash: "Flash cut",
  whip: "Whip-pan",
  glitch: "Glitch cut",
  zoom: "Zoom cut",
  dissolve: "Dissolve",
  slide: "Slide",
  dip: "Dip to black",
};

/** A real cut in the take (or a speed ramp snapping back), not a punch-in split of continuous footage. */
export function isRealCut(a: VideoClip, b: VideoClip): boolean {
  return a.assetId !== b.assetId || Math.abs(a.srcIn + a.duration * (a.speed ?? 1) - b.srcIn) > 0.05;
}

/**
 * Puts the template's transition on the shot changes it asks for ("cuts":
 * every real cut; "points": where a punch-in or a new point starts), at
 * least `minSpacingSec` apart, never inside the hook. Short pieces are
 * skipped: an xfade can't run longer than the incoming clip. Returns where
 * each one landed and the sound it plays.
 */
export function applyTransitionPack(
  doc: TimelineDoc,
  pack: NonNullable<AutoEditTemplate["transitions"]>,
  pointTimes: number[],
  notBefore: number,
): { at: number; sfx: SfxKind | null }[] {
  const rec = TRANSITION_RECIPE[pack.style];
  const v = doc.tracks.video;
  const out: { at: number; sfx: SfxKind | null }[] = [];
  let last = -Infinity;
  for (let i = 0; i < v.length - 1 && out.length < MAX_TRANSITIONS; i++) {
    const a = v[i]!;
    const b = v[i + 1]!;
    const at = b.timelineStart;
    if (at < notBefore || a.transitionOut || a.freeze || b.freeze) continue;
    if (a.duration < 0.6 || b.duration < 0.6) continue;
    const punchIn = (b.scale ?? 1) > 1 && (a.scale ?? 1) <= 1;
    const point = pointTimes.some((p) => Math.abs(p - at) < 0.6);
    const wanted = pack.at === "cuts" ? isRealCut(a, b) : punchIn || point;
    if (!wanted || at - last < pack.minSpacingSec) continue;
    a.transitionOut = rec.preset;
    a.transitionDurationSec = rec.sec;
    if (rec.next && !b.effect) {
      b.effect = rec.next.effect;
      b.effectStart = 0;
      b.effectEnd = r3(Math.min(rec.next.sec, b.duration));
      b.effectStrength = 1;
    }
    if (rec.prevTail && !a.effect) {
      a.effect = rec.prevTail.effect;
      a.effectStart = r3(Math.max(0, a.duration - rec.prevTail.sec));
      a.effectEnd = r3(a.duration);
      a.effectStrength = 1;
    }
    out.push({ at: r3(at), sfx: rec.sfx });
    last = at;
  }
  return out;
}

/**
 * Velocity: a held beat inside a kept piece (no words for RAMP_MIN_GAP_SEC or
 * more) is split out and played at RAMP_SPEED, muted, so the picture eases
 * into slow motion; the next piece snaps back to speed (and the flash cut
 * lands there). Timeline timing never moves: the slow piece just shows less
 * of the silence. Returns where each ramp starts.
 */
export function rampHeldBeats(doc: TimelineDoc, words: WordTiming[], newId: () => string): number[] {
  // Word timings are in milliseconds; clips are in seconds.
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const gaps: TimeRange[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const g = { start: sorted[i - 1]!.end / 1000, end: sorted[i]!.start / 1000 };
    if (g.end - g.start >= RAMP_MIN_GAP_SEC) gaps.push(g);
  }
  const out: VideoClip[] = [];
  const at: number[] = [];
  for (const c of doc.tracks.video) {
    const srcEnd = c.srcIn + c.duration;
    const g = at.length < MAX_RAMPS && !c.freeze && (c.speed ?? 1) === 1
      ? gaps.find((x) => x.start >= c.srcIn + 0.2 && x.end <= srcEnd - 0.05)
      : undefined;
    const tl = c.timelineStart + (g ? g.start - c.srcIn : 0);
    if (!g || (at.length > 0 && tl - at[at.length - 1]! < RAMP_SPACING_SEC)) { out.push(c); continue; }
    const head: VideoClip = { ...c, duration: r3(g.start - c.srcIn) };
    delete head.transitionOut;
    delete head.transitionDurationSec;
    const slow: VideoClip = { ...structuredClone(c), id: newId(), srcIn: r3(g.start), timelineStart: r3(tl), duration: r3(g.end - g.start), speed: RAMP_SPEED, volume: 0 };
    delete slow.transitionOut;
    delete slow.transitionDurationSec;
    const tail: VideoClip = { ...structuredClone(c), id: newId(), srcIn: r3(g.end), timelineStart: r3(tl + (g.end - g.start)), duration: r3(srcEnd - g.end) };
    out.push(head, slow, tail);
    at.push(r3(tl));
  }
  doc.tracks.video = out.filter((c) => c.duration >= MIN_SEGMENT_SEC);
  return at;
}

/**
 * The hook pack, on top of the hook title the assembler just placed (its
 * clips are the text clips that start at 0 with no name). Returns the
 * label for the preview and a sound to land with it.
 */
function applyHookPack(doc: TimelineDoc, input: AssembleInput, total: number): { label: string; sfx: { kind: SfxKind; at: number } | null } | null {
  const t = input.template;
  const style = t.hookStyle ?? "plain";
  const titles = doc.tracks.text.filter((c) => !c.name && c.timelineStart === 0);
  if (titles.length === 0) return null;
  const dur = titles[0]!.duration;
  const first = doc.tracks.video[0];
  switch (style) {
    case "pill":
      return { label: "Pill hook", sfx: null };
    case "behindHead":
      // The speaker's cut-out (run.ts → addBehindCutout) stands in front of these.
      for (const c of titles) c.behind = true;
      return { label: "Text behind you", sfx: { kind: "whoosh", at: Math.max(0, dur - 0.3) } };
    case "textZoom": {
      // Tiny, then grows to fill the frame on the drop.
      const drop = r3(Math.min(1.2, dur * 0.5));
      for (const c of titles) {
        c.keyframes = [
          { t: 0, x: c.x, y: c.y, scale: 0.2, opacity: 1 },
          { t: r3(drop * 0.75), x: c.x, y: c.y, scale: 0.32, opacity: 1 },
          { t: drop, x: c.x, y: c.y, scale: 1.08, opacity: 1 },
          { t: r3(drop + 0.12), x: c.x, y: c.y, scale: 1, opacity: 1 },
          { t: r3(Math.max(drop + 0.2, dur - 0.2)), x: c.x, y: c.y, scale: 1, opacity: 1 },
          { t: dur, x: c.x, y: c.y, scale: 1, opacity: 0 },
        ];
      }
      return { label: "Small text zoom", sfx: { kind: "hit", at: drop } };
    }
    case "toggle": {
      const art = input.toggleAssets;
      if (!art?.off || !art.on || dur < 1.2) return { label: "Toggle on", sfx: null };
      const flip = 0.5;
      const y = r3(Math.max(0.08, titles[0]!.y - 0.075));
      doc.tracks.image.push(
        { type: "image", id: input.newId(), name: "Toggle off", assetId: art.off, timelineStart: 0, duration: flip, x: 0.5, y, scalePct: 0.24, opacity: 1, keyframes: imagePop(0.5, y, flip) },
        { type: "image", id: input.newId(), name: "Toggle on", assetId: art.on, timelineStart: flip, duration: r3(dur - flip), x: 0.5, y, scalePct: 0.24, opacity: 1, keyframes: [placeKf(0, 0.5, y, 1, 1), placeKf(Math.max(0.1, dur - flip - 0.2), 0.5, y, 1, 1), placeKf(r3(dur - flip), 0.5, y, 1, 0)] },
      );
      // The topic slides out of the switch once it's on.
      titles.forEach((c, i) => { c.keyframes = slideKeyframes(c.x, c.y, c.duration, flip + 0.08 + 0.06 * i); });
      return { label: "Toggle on", sfx: { kind: "pop", at: flip } };
    }
    case "glitchTitle": {
      // Red and cyan ghosts of the title, offset, for the first half second.
      const ghostSec = r3(Math.min(0.6, dur));
      for (const c of titles) {
        for (const [color, dx] of [["#ff2d55", 0.007], ["#22d3ee", -0.007]] as const) {
          doc.tracks.text.push({ ...structuredClone(c), id: input.newId(), name: "Glitch ghost", color, x: r3(c.x + dx), duration: ghostSec, opacity: 0.7, keyframes: undefined, groupId: undefined });
        }
      }
      if (first && !first.effect) {
        first.effect = "glitch";
        first.effectStart = 0;
        first.effectEnd = r3(Math.min(0.8, first.duration));
        first.effectStrength = 1;
      }
      return { label: "Glitch title", sfx: { kind: "hit", at: 0.05 } };
    }
    case "letterboxTitle":
      if (first && !first.fadeIn) first.fadeIn = Math.min(0.5, first.duration / 3);
      return { label: "Film title", sfx: null };
    case "freezeSnap":
      // Placed last (prependFreeze), once everything else has its time.
      return null;
    default:
      return total > 0 ? { label: "Hook title", sfx: null } : null;
  }
}

/**
 * Velocity: every clip moves `sec` later and a held frame of the opening shot
 * fills the gap, under the hook title, then flashes into the edit. Returns
 * false (and changes nothing) when there's no hook title to hold under.
 */
function prependFreeze(doc: TimelineDoc, input: AssembleInput, sec: number): boolean {
  const first = doc.tracks.video[0];
  if (!first) return false;
  const titles = doc.tracks.text.filter((c) => !c.name && c.timelineStart === 0);
  if (titles.length === 0) return false;
  for (const kind of ["video", "overlay", "image", "text", "caption", "audio"] as const) {
    for (const c of doc.tracks[kind]) c.timelineStart = r3(c.timelineStart + sec);
  }
  // The title is up from the first frame, over the held one too.
  for (const c of titles) {
    c.timelineStart = 0;
    c.duration = r3(c.duration + sec);
    if (c.keyframes?.length) c.keyframes = c.keyframes.map((k, i) => (i === 0 ? k : { ...k, t: r3(k.t + sec) }));
  }
  const held: VideoClip = {
    ...structuredClone(first),
    id: input.newId(),
    timelineStart: 0,
    duration: sec,
    freeze: true,
    volume: 0,
    muted: true,
    scale: Math.max(first.scale ?? 1, 1.12),
    transitionOut: "dipToWhite",
    transitionDurationSec: 0.2,
  };
  delete held.effect;
  delete held.effectStart;
  delete held.effectEnd;
  delete held.speed;
  delete held.fadeIn;
  doc.tracks.video.unshift(held);
  const hit = input.sfx?.hit;
  if (hit) {
    doc.tracks.audio.push({ type: "audio", id: input.newId(), name: "SFX · hit", assetId: hit.assetId, srcIn: 0, timelineStart: r3(Math.max(0, sec - 0.05)), duration: r3(hit.durationSec), volume: input.template.sfx.volume } satisfies AudioClip);
  }
  return true;
}

/**
 * Behind the Head: the speaker's cut-out (an alpha WebM of the opening
 * seconds, rendered exactly like the main lane and matted) laid over the
 * title, so the title reads as standing behind them.
 */
export function addBehindCutout(doc: TimelineDoc, cutout: { assetId: string; durationSec: number }, newId: () => string): void {
  const titles = doc.tracks.text.filter((c) => c.behind);
  if (titles.length === 0) return;
  const dur = r3(Math.min(cutout.durationSec, titles[0]!.duration));
  if (dur < 0.5) return;
  for (const c of titles) c.duration = Math.min(c.duration, dur);
  doc.tracks.overlay.push({
    type: "overlay", id: newId(), name: "Speaker cut-out", assetId: cutout.assetId, srcIn: 0, timelineStart: 0, duration: dur,
    volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane: 0,
  });
  doc.tracks.overlay.sort((a, b) => a.timelineStart - b.timelineStart);
}

/** No cut-out could be made: the title goes back in front, like any hook title. */
export function dropBehind(doc: TimelineDoc): void {
  for (const c of doc.tracks.text) if (c.behind) delete c.behind;
}

/** How long the opening shot a cut-out is made from can run (the title's time, inside the first clip). */
export function behindCutoutRange(doc: TimelineDoc): { clip: VideoClip; durationSec: number } | null {
  const titles = doc.tracks.text.filter((c) => c.behind);
  const first = doc.tracks.video[0];
  if (!titles.length || !first || first.timelineStart > 0.01) return null;
  const d = r3(Math.min(titles[0]!.duration, first.duration));
  return d >= 0.8 ? { clip: first, durationSec: d } : null;
}
