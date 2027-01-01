// Draws text clips that need complex shaping (Devanagari: Hindi, Marathi) as an
// ASS file burned by libass, instead of through drawtext.
//
// drawtext draws one glyph per code point in both ffmpeg builds we run
// (Windows 6.1.1, and the Linux 6.0 production uses), so vowel signs land in
// the wrong place and conjuncts never form. It also takes a single font file,
// so a font without Devanagari glyphs (most of the editor's) drew empty boxes.
//
// Each part of a clip is its own event, in drawtext's paint order: box, shadow,
// text with its stroke, and is placed from measured text. Lines sit where the
// preview's CSS puts them (line boxes centred on y); the box hugs the ink, as
// drawtext's does.

import type { TextClip } from "./types";
import { stateAt } from "./keyframes";
import {
  DEVANAGARI_FALLBACK,
  DEVANAGARI_RE,
  assFontSize,
  baselineDrop,
  fontAscent,
  hasGlyphs,
  isBundledFamily,
  measureInk,
  resolveFace,
  type FontFace,
} from "@/lib/captions/engine/fonts";

/** Text drawtext can't draw correctly. Everything else stays on drawtext. */
export function needsShaping(text: string): boolean {
  return DEVANAGARI_RE.test(text);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function assColor(hex: string): string {
  // Same guard as filtergraph.ts's hex(): a colour must never carry tags.
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error("invalid colour in editor doc");
  return `&H${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`.toUpperCase();
}

const assAlpha = (opacity: number) =>
  `&H${Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255).toString(16).padStart(2, "0").toUpperCase()}&`;

/**
 * User text as literal ASS text. libass has no escape for a backslash, so a
 * word joiner (drawn as nothing) keeps it from starting \N, \h or a brace
 * escape; braces are escaped so they can't open an override block.
 */
export function escapeAssLiteral(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")
    .replace(/\\/g, "\\\u2060")
    .replace(/[{}]/g, "\\$&");
}

function assTime(cs: number): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`;
}

interface Run { face: FontFace; text: string }

/** The clip's own font, and the one for Devanagari it has no glyphs for. */
function clipFaces(clip: TextClip): { own: FontFace; hindi: FontFace } {
  const hindi =
    clip.fontFamily === "Times New Roman"
      ? resolveFace("Tiro Devanagari Hindi", 400)
      : resolveFace(DEVANAGARI_FALLBACK.family, DEVANAGARI_FALLBACK.weight);
  // Arial, Impact and Times come from the OS, which libass may not find in
  // production; those clips use the Devanagari font's own Latin throughout.
  // 700 is the Poppins file drawtext uses, so Hindi and English titles match.
  const own = isBundledFamily(clip.fontFamily) ? resolveFace(clip.fontFamily, 700) : hindi;
  return { own, hindi };
}

/** Splits a line into font runs: the clip's own font where it has the glyphs, the Devanagari font elsewhere. */
function fontRuns(line: string, { own, hindi }: ReturnType<typeof clipFaces>): Run[] {
  const runs: Run[] = [];
  for (const word of line.match(/\s+|[^\s\u0900-\u097f]+|[\u0900-\u097f\u200c\u200d]+/g) ?? []) {
    const last = runs[runs.length - 1];
    const face = /^\s+$/.test(word) && last ? last.face : hasGlyphs(own, word) ? own : hindi;
    if (last?.face === face) last.text += word;
    else runs.push({ face, text: word });
  }
  return runs;
}

interface Line { runs: Run[]; width: number; ascent: number; baseline: number }
interface Block {
  lines: Line[];
  width: number;
  height: number;
  /** From the block's top to the middle of its line boxes, which sits on the clip's y. */
  centre: number;
}

/** Lines placed in a block whose top and bottom are the ink's, at scale 1. */
function layout(clip: TextClip, text: string, fontPx: number): Block {
  const faces = clipFaces(clip);
  const pitch = fontPx * (clip.lineHeight ?? 1.2); // the preview's line-height
  let top = Infinity;
  let bottom = -Infinity;
  const lines = text.split("\n").map((raw, i): Line => {
    const runs = fontRuns(raw.trim(), faces);
    let width = 0;
    let ascent = 0;
    for (const run of runs) {
      const ink = measureInk(run.face, run.text, fontPx);
      width += ink.width;
      ascent = Math.max(ascent, fontAscent(run.face, fontPx));
      if (ink.above === ink.below) continue; // only spaces
      top = Math.min(top, i * pitch - ink.above);
      bottom = Math.max(bottom, i * pitch - ink.below);
    }
    return { runs, width, ascent, baseline: i * pitch };
  });
  for (const l of lines) l.baseline -= top;
  return { lines, width: Math.max(...lines.map((l) => l.width)), height: bottom - top, centre: ((lines.length - 1) / 2) * pitch - baselineDrop(faces.own, fontPx) - top };
}

/** One clip's Dialogue lines. `text` is the clip's text after its case transform. */
function clipEvents(clip: TextClip, text: string, W: number, H: number, scale: number): string[] {
  const fontPx = clip.keyframes?.length ? clip.fontSizePct * H : Math.round(clip.fontSizePct * H);
  const block = layout(clip, text, fontPx);
  if (!(block.height > 0)) return []; // nothing visible
  const stroke = clip.strokeColor ? Math.max(1, Math.round((clip.strokeWidthPct ?? 0.01) * H)) : 0;
  const pad = Math.max(1, Math.round(14 * scale));
  const fauxBold = clip.bold && !clip.strokeColor ? Math.max(1, Math.round(fontPx * 0.02)) : 0;
  const anchor = clip.align === "left" ? 0 : clip.align === "right" ? 1 : 0.5;

  // drawtext shows t in [start, end] inclusive; an event covers [start, end).
  // Rounding both down and adding one tick keeps the same frames.
  const start = Math.floor(clip.timelineStart * 100 + 1e-6);
  const end = Math.floor((clip.timelineStart + clip.duration) * 100 + 1e-6) + 1;
  const cuts = [start, ...(clip.keyframes ?? []).map((k) => Math.round((clip.timelineStart + k.t) * 100)), end]
    .filter((c) => c >= start && c <= end)
    .sort((a, b) => a - b);

  const out: string[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i]!, cuts[i + 1]!];
    if (to <= from) continue;
    const a = stateAt(clip, from / 100 - clip.timelineStart);
    const b = stateAt(clip, to / 100 - clip.timelineStart);
    const ms = (to - from) * 10;

    // Every part's position, scale and opacity are linear in the clip's state,
    // so animating between the two ends follows the keyframes exactly.
    const event = (
      place: (s: typeof a) => { x: number; y: number; sx: number; sy: number },
      opacity: number,
      tags: string,
      body: string,
    ) => {
      const [p, q] = [place(a), place(b)];
      const look = (s: typeof a, at: typeof p) =>
        `\\fscx${r2(at.sx * 100)}\\fscy${r2(at.sy * 100)}\\alpha${assAlpha(opacity * s.opacity)}`;
      const moves = r2(p.x) !== r2(q.x) || r2(p.y) !== r2(q.y);
      const pos = moves ? `\\move(${r2(p.x)},${r2(p.y)},${r2(q.x)},${r2(q.y)},0,${ms})` : `\\pos(${r2(p.x)},${r2(p.y)})`;
      const fade = look(a, p) !== look(b, q) ? `\\t(0,${ms},${look(b, q)})` : "";
      out.push(`Dialogue: 0,${assTime(from)},${assTime(to)},Default,,0,0,0,,{\\an7${pos}${tags}${look(a, p)}${fade}}${body}`);
    };

    // Faux bold repeats the whole drawing a little to the right, first.
    for (const dx of fauxBold ? [fauxBold, 0] : [0]) {
      const left = (s: typeof a) => W * s.x + dx - anchor * block.width * s.scale;
      const top = (s: typeof a) => H * s.y - block.centre * s.scale;

      if (clip.bgColor) {
        const [w, h] = [Math.ceil(block.width + 2 * pad), Math.ceil(block.height + 2 * pad)];
        event(
          (s) => ({
            x: left(s) - pad,
            y: top(s) - pad,
            sx: (block.width * s.scale + 2 * pad) / w,
            sy: (block.height * s.scale + 2 * pad) / h,
          }),
          0.75,
          `\\1c${assColor(clip.bgColor)}\\bord0\\p1`,
          `m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`,
        );
      }

      const drawLines = (offX: number, offY: number, opacity: number, tags: string) => {
        for (const line of block.lines) {
          if (!line.runs.length) continue;
          const body = line.runs
            .map((run) => `{\\fn${run.face.fullName}\\fs${r2(assFontSize(run.face, fontPx))}}${escapeAssLiteral(run.text)}`)
            .join("");
          event(
            (s) => ({
              x: left(s) + anchor * (block.width - line.width) * s.scale + offX,
              y: top(s) + (line.baseline - line.ascent) * s.scale + offY,
              sx: s.scale,
              sy: s.scale,
            }),
            opacity,
            tags,
            body,
          );
        }
      };
      if (clip.shadow) {
        const { color, offsetXPct, offsetYPct, opacity } = clip.shadow;
        drawLines(Math.round(offsetXPct * W), Math.round(offsetYPct * H), opacity, `\\1c${assColor(color)}\\bord0`);
      }
      drawLines(0, 0, 1, `\\1c${assColor(clip.color)}${clip.strokeColor ? `\\3c${assColor(clip.strokeColor)}` : ""}\\bord${stroke}`);
    }
  }
  return out;
}

/** A whole ASS file for these clips, drawn in order, in a W×H frame. */
export function buildTextAss(items: { clip: TextClip; text: string }[], frame: { w: number; h: number; scale: number }): string {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${frame.w}
PlayResY: ${frame.h}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Mukta ExtraBold,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${items.flatMap(({ clip, text }) => clipEvents(clip, text, frame.w, frame.h, frame.scale)).join("\n")}
`;
}
