import { assFontSize, measureText, resolveFace } from "@/lib/captions/engine/fonts";
import { NEWS_SHOT_SECONDS, type NewsLanguage } from "@/lib/video-studio/news";

// The words drawn on a news video: headline, source, "AI illustration" and
// plain text cards, as one ASS file. Not FFmpeg's drawtext: that draws Hindi
// letter by letter, without joining them (checked 2027-01-01); libass with
// complex shaping, as the captions use, is right.

/** Latin, Devanagari and ₹ in one file. */
const FACE = () => resolveFace("Mukta", 800);

export interface NewsGraphics {
  W: number;
  H: number;
  seconds: number;
  language: NewsLanguage;
  headline: string;
  source: string;
  /** The brand kit's name, above the headline. */
  brandName: string | null;
  /** #rrggbb, and a colour that reads on it. */
  accent: string;
  onAccent: string;
  shots: readonly { kind: "ai" | "own" | "plain"; text: string }[];
}

const clean = (s: string) => s.replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim();
const bgr = (hex: string) => `&H${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`.toUpperCase();
const time = (sec: number) => {
  const cs = Math.max(0, Math.round(sec * 100));
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};

/** Words into lines no wider than `maxW`, smaller type if it takes more than `maxLines`. */
export function wrap(text: string, em: number, maxW: number, maxLines: number): { lines: string[]; em: number } {
  const face = FACE();
  const words = clean(text).split(" ");
  const fill = (size: number, width: number) => {
    const lines: string[] = [];
    for (const w of words) {
      const last = lines.at(-1);
      if (last !== undefined && measureText(face, `${last} ${w}`, size) <= width) lines[lines.length - 1] = `${last} ${w}`;
      else lines.push(w);
    }
    return lines;
  };
  for (let size = em; ; size *= 0.92) {
    let lines = fill(size, maxW);
    if (!(lines.length <= maxLines && lines.every((l) => measureText(face, l, size) <= maxW)) && size >= em * 0.45) continue;
    // Even lines, so a single word isn't left on the last one.
    for (let width = maxW * 0.95; width > maxW * 0.5; width -= maxW * 0.05) {
      const even = fill(size, width);
      if (even.length > lines.length) break;
      if (even.every((l) => measureText(face, l, size) <= width)) lines = even;
    }
    return { lines, em: size };
  }
}

export function newsAss(g: NewsGraphics): string {
  const { W, H } = g;
  const face = FACE();
  const short = Math.min(W, H);
  const side = Math.round(W * 0.06);
  const events: string[] = [];
  const say = (start: number, end: number, layer: number, tags: string, text: string) => events.push(`Dialogue: ${layer},${time(start)},${time(end)},N,,0,0,0,,{${tags}}${text}`);

  /** Lines on one box. `y` is the box's top, or its bottom when `up`. Returns the other edge. */
  const block = (o: { text: string; em: number; maxW: number; maxLines: number; y: number; up?: boolean; align: "left" | "center" | "right"; box: string; boxAlpha?: string; color: string; start: number; end: number; fade?: boolean }): number => {
    const { lines, em } = wrap(o.text, o.em, o.maxW, o.maxLines);
    const pad = em * 0.42, lineH = em * 1.3;
    const w = Math.max(...lines.map((l) => measureText(face, l, em))) + pad * 2;
    const h = lines.length * lineH + pad;
    const top = Math.round(o.up ? o.y - h : o.y);
    const left = Math.round(o.align === "left" ? side : o.align === "right" ? W - side - w : (W - w) / 2);
    const fade = o.fade === false ? "" : "\\fad(220,200)";
    const box = `m 0 0 l ${Math.round(w)} 0 ${Math.round(w)} ${Math.round(h)} 0 ${Math.round(h)}`;
    say(o.start, o.end, 0, `\\an7\\pos(${left},${top})\\1c${bgr(o.box)}\\1a${o.boxAlpha ?? "&H00&"}${fade}\\p1`, box);
    lines.forEach((l, i) => {
      const cy = Math.round(top + pad / 2 + lineH * (i + 0.5));
      const at = o.align === "center" ? `\\an5\\pos(${Math.round(W / 2)},${cy})` : `\\an4\\pos(${Math.round(left + pad)},${cy})`;
      say(o.start, o.end, 1, `${at}\\fs${assFontSize(face, em).toFixed(1)}\\1c${bgr(o.color)}${fade}`, l);
    });
    return o.up ? top : top + h;
  };

  // The headline, on the opening shot.
  let y = H * 0.13;
  if (g.brandName && clean(g.brandName)) y = block({ text: g.brandName, em: short * 0.036, maxW: W * 0.6, maxLines: 1, y, align: "left", box: "#111111", color: "#ffffff", start: 0.2, end: NEWS_SHOT_SECONDS });
  block({ text: g.headline, em: short * 0.075, maxW: W - side * 2 - short * 0.07, maxLines: 3, y, align: "left", box: g.accent, color: g.onAccent, start: 0.2, end: NEWS_SHOT_SECONDS });

  // The source, for the whole video.
  block({ text: `${g.language === "hi" ? "स्रोत" : "Source"}: ${clean(g.source)}`, em: short * 0.034, maxW: W - side * 2 - short * 0.04, maxLines: 2, y: H * (H > W ? 0.9 : 0.97), up: true, align: "left", box: "#000000", boxAlpha: "&H48&", color: "#ffffff", start: 0, end: g.seconds, fade: false });

  g.shots.forEach((s, i) => {
    const start = i * NEWS_SHOT_SECONDS, end = start + NEWS_SHOT_SECONDS;
    // Under the corner's "AI-generated" mark (lib/video-studio/label.ts).
    if (s.kind === "ai") block({ text: "AI illustration", em: short * 0.03, maxW: W * 0.5, maxLines: 1, y: 16 + Math.max(12, short / 30) * 1.9, align: "right", box: "#000000", boxAlpha: "&H60&", color: "#ffffff", start, end, fade: false });
    if (s.kind === "plain" && clean(s.text)) {
      const { lines, em } = wrap(s.text, short * 0.085, W - side * 2, 5);
      const lineH = em * 1.35, top = H * (H > W ? 0.48 : 0.42) - (lines.length * lineH) / 2;
      lines.forEach((l, n) => say(start, end, 1, `\\an5\\pos(${Math.round(W / 2)},${Math.round(top + lineH * (n + 0.5))})\\fs${assFontSize(face, em).toFixed(1)}\\1c${bgr("#ffffff")}\\fad(200,150)`, l));
    }
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: N,${face.fullName},40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;
}
