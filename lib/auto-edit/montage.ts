// Autopilot "Trend montage" (trend templates, Release 3, 2026-12-11): the
// Reels trends that are made from SEVERAL clips rather than one talking take —
// year recaps, then vs now, a transformation snap, look transitions and a
// timestamps vlog. The user drops 2-20 clips or photos and picks a format;
// the clips are cut to the music's beats with the format's labels and
// transitions. No transcript and no planner: the format is the plan.
//
// Pure: run.ts resolves the media (photos become short still clips), the
// music bed and its beats, then calls assembleMontageDoc. The result is an
// ordinary editor doc, so every cut stays editable. The formats themselves
// (client-safe) live in montage-formats.ts.

import { DEFAULT_DOC, type AudioClip, type TextClip, type TimelineDoc, type VideoClip } from "@/lib/editor/types";
import type { SfxKind } from "./sfx";
import { fitTitle, FRAME_ASPECT, popKeyframes, slideKeyframes, titleLineGap, TRANSITION_LABEL, TRANSITION_RECIPE, type TrendMoment } from "./assemble";
import { montageClipLabel, MONTAGE_LABEL_MAX, MONTAGE_MAX_SEC, MONTAGE_TITLE_MAX, type MontageFormat } from "./montage-formats";

export * from "./montage-formats";

export interface MontageItem {
  assetId: string;
  durationSec: number;
  /** The user's own label (else the format's default). */
  label?: string | null;
}

export interface MontageInput {
  format: MontageFormat;
  items: MontageItem[];
  /** The hook line (else the format's). */
  title?: string | null;
  music?: { assetId: string; durationSec: number } | null;
  /** Beat times (seconds into the music file). */
  musicBeats?: number[];
  sfx?: Partial<Record<SfxKind, { assetId: string; durationSec: number }>>;
  newId: () => string;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Beat times on the timeline, the bed repeated back to back. */
function beatGrid(beats: number[] | undefined, musicLen: number | undefined, until: number): number[] {
  if (!beats?.length || !musicLen || musicLen <= 1) return [];
  const out: number[] = [];
  for (let at = 0; at < until; at += musicLen) for (const b of beats) if (b < musicLen && at + b <= until) out.push(r3(at + b));
  return out.sort((a, b) => a - b);
}

/** `t` moved onto the nearest beat within 0.25 s, else left alone. */
function snap(t: number, grid: number[]): number {
  let best = t;
  let d = 0.25;
  for (const g of grid) {
    if (Math.abs(g - t) < d) { d = Math.abs(g - t); best = g; }
    if (g > t + 0.25) break;
  }
  return best;
}

export function assembleMontageDoc(input: MontageInput): { doc: TimelineDoc; durationSec: number; moments: TrendMoment[] } {
  const f = input.format;
  const doc: TimelineDoc = structuredClone(DEFAULT_DOC);
  doc.aspect = "9:16";
  doc.fps = 30;
  doc.magnet = true;
  doc.normalizeAudio = true;
  const grid = beatGrid(input.musicBeats, input.music?.durationSec, MONTAGE_MAX_SEC + 1);
  const items = input.items.filter((x) => x.durationSec > 0.3).slice(0, f.maxItems);
  const n = items.length;
  const moments: TrendMoment[] = [{ at: 0, label: "Text hook" }];

  // ── The cut: one slot per clip, the first held under the hook, each edge on a beat ──
  let t = 0;
  items.forEach((it, i) => {
    if (t >= MONTAGE_MAX_SEC - 0.4) return;
    const want = i === 0 ? f.openerSec : f.slotSec;
    let end = snap(t + want, grid);
    if (end - t < 0.4) end = t + want;
    // A clip shorter than its slot shortens the slot.
    const srcIn = it.durationSec > end - t + 0.8 ? 0.4 : 0;
    end = Math.min(end, t + (it.durationSec - srcIn), MONTAGE_MAX_SEC);
    const dur = r3(end - t);
    if (dur < 0.4) return;
    doc.tracks.video.push({
      type: "video", id: input.newId(), assetId: it.assetId, srcIn, timelineStart: r3(t), duration: dur,
      volume: 0, muted: true, fit: "fill",
      ...(f.look.filter !== "none" ? { filter: f.look.filter } : {}),
      adjust: f.look.adjust,
    } satisfies VideoClip);
    t = r3(t + dur);
  });
  const total = t;
  const v = doc.tracks.video;

  // ── Transitions on every cut (the then→now / before→after switch flashes) ──
  const rec = TRANSITION_RECIPE[f.transition];
  const switchAt = f.labels === "thenNow" || f.labels === "beforeAfter" ? Math.ceil(n / 2) : -1;
  for (let i = 0; i < v.length - 1; i++) {
    const a = v[i]!;
    const b = v[i + 1]!;
    if (a.duration < 0.45 || b.duration < 0.45) continue;
    const flip = i + 1 === switchAt;
    const r = flip ? TRANSITION_RECIPE.flash : rec;
    a.transitionOut = r.preset;
    a.transitionDurationSec = Math.min(r.sec, Math.max(0.2, b.duration - 0.05));
    if (r.next && !b.effect) {
      b.effect = r.next.effect;
      b.effectStart = 0;
      b.effectEnd = r3(Math.min(r.next.sec, b.duration));
      b.effectStrength = 1;
    }
    moments.push({ at: b.timelineStart, label: flip ? (f.labels === "thenNow" ? "Flash to NOW" : "The snap") : TRANSITION_LABEL[f.transition] });
  }

  // ── The hook line over the opening clip ──
  const frame = FRAME_ASPECT.short;
  const title = (input.title?.trim() || f.hookTitle).slice(0, MONTAGE_TITLE_MAX);
  const first = v[0];
  if (first && title) {
    const { lines, fontSizePct } = fitTitle(title, f.font, 0.052, frame);
    const gap = fontSizePct * titleLineGap(title);
    const groupId = lines.length > 1 ? input.newId() : undefined;
    lines.forEach((line, i) => {
      const y = r3(0.42 + (i - (lines.length - 1) / 2) * gap);
      doc.tracks.text.push({
        type: "text", id: input.newId(), ...(groupId ? { groupId } : {}), timelineStart: 0, duration: first.duration,
        text: line, fontFamily: f.font, fontSizePct, color: "#ffffff", bold: true, align: "center", x: 0.5, y,
        bgColor: null, strokeColor: "#000000", strokeWidthPct: 0.004,
        keyframes: popKeyframes(0.5, y, first.duration, 0.06 * i),
      } satisfies TextClip);
    });
  }

  // ── A label on every clip after the opener ──
  const labelled = f.labels !== "none" || items.some((x) => x.label?.trim());
  if (labelled) {
    v.forEach((c, i) => {
      if (i === 0 && title) return;
      const own = items[i]?.label?.trim();
      const text = (own || montageClipLabel(f, i, v.length) || "").slice(0, MONTAGE_LABEL_MAX);
      if (!text) return;
      const corner = f.labels === "timestamps";
      const x = corner ? 0.06 : 0.5;
      const y = corner ? 0.1 : 0.17;
      doc.tracks.text.push({
        type: "text", id: input.newId(), name: "Montage label", timelineStart: c.timelineStart, duration: c.duration,
        text, fontFamily: f.font, fontSizePct: corner ? 0.03 : 0.05, color: corner ? "#ffffff" : f.accent, bold: true,
        align: corner ? "left" : "center", x, y, bgColor: corner ? "#000000" : null,
        ...(corner ? {} : { strokeColor: "#000000", strokeWidthPct: 0.004 }),
        keyframes: corner ? slideKeyframes(x, y, c.duration) : popKeyframes(x, y, c.duration),
      } satisfies TextClip);
    });
    moments.push({ at: v[1]?.timelineStart ?? 0, label: f.labels === "months" ? "Month labels" : f.labels === "timestamps" ? "Time stamps" : f.labels === "none" ? "Labels" : v.length > 1 ? (f.labels === "thenNow" ? "THEN" : "Before") : "Labels" });
  }

  // ── Sound: the bed, looped and faded, and an effect on the transitions (capped) ──
  if (input.music && input.music.durationSec > 1 && total > 0.5) {
    const len = input.music.durationSec;
    const pieces: { at: number; dur: number }[] = [];
    for (let at = 0; at < total - 0.3; at += len) pieces.push({ at, dur: Math.min(len, total - at) });
    pieces.forEach((p, i) => doc.tracks.audio.push({
      type: "audio", id: input.newId(), assetId: input.music!.assetId, srcIn: 0, timelineStart: r3(p.at), duration: r3(p.dur), volume: 0.7,
      ...(i === 0 ? { fadeIn: Math.min(0.3, p.dur / 4) } : {}),
      ...(i === pieces.length - 1 ? { fadeOut: Math.min(1.2, p.dur / 4) } : {}),
    } satisfies AudioClip));
  }
  const fx = input.sfx ?? {};
  const placed: number[] = [];
  for (const c of v.slice(1)) {
    const kind = c.effect === "shake" || c.timelineStart === v[switchAt]?.timelineStart ? f.sfx.hit ?? f.sfx.transition : f.sfx.transition;
    const s = kind ? fx[kind] : undefined;
    if (!s) continue;
    const at = r3(Math.max(0, c.timelineStart - (kind === "whoosh" ? 0.12 : 0)));
    if (placed.some((p) => at - p < 0.6) || placed.filter((p) => at - p < 10).length >= 4) continue;
    if (at > total - 0.3) continue;
    placed.push(at);
    doc.tracks.audio.push({ type: "audio", id: input.newId(), name: `SFX · ${kind}`, assetId: s.assetId, srcIn: 0, timelineStart: at, duration: r3(Math.min(s.durationSec, total - at)), volume: 0.5 } satisfies AudioClip);
  }

  doc.tracks.text.sort((a, b) => a.timelineStart - b.timelineStart);
  return { doc, durationSec: total, moments: moments.sort((a, b) => a.at - b.at) };
}
