// TimelineDoc: the single JSON document that describes an editor project.
// Stored in Project.editorDoc, edited by the Zustand store on the client, and
// re-validated server-side before rendering. Keep this file dependency-free —
// it is imported by both client components and the render job.

import { isKnownTemplateId } from "../captions/templates";
import { validateCaptionStyle, validateWordStyle, type CaptionStyleOverride, type CaptionWordStyle } from "../captions/style";

/** A preset frame shape. "original" (below) is the one aspect without a fixed size. */
export type FixedAspect = "9:16" | "1:1" | "16:9" | "4:5";
/** "original" keeps the source video's own shape; its frame lives in doc.size. */
export type Aspect = FixedAspect | "original";

export const ASPECT_DIMENSIONS: Record<FixedAspect, { w: number; h: number }> = {
  "9:16": { w: 1080, h: 1920 },
  "1:1": { w: 1080, h: 1080 },
  "16:9": { w: 1920, h: 1080 },
  "4:5": { w: 1080, h: 1350 },
};

// Bounds for an "original" frame. Even sides (yuv420p needs them), long side
// at most 1920 like the presets, and nothing thinner than 1:4 so captions and
// text still have room.
export const ORIGINAL_MAX_SIDE = 1920;
export const ORIGINAL_MIN_SIDE = 240;
const ORIGINAL_MAX_RATIO = 4;

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

/**
 * The output frame for a source of srcW×srcH kept in its own shape: scaled so
 * the long side is ORIGINAL_MAX_SIDE (never upscaled past it, never below
 * ORIGINAL_MIN_SIDE), sides even, ratio clamped to 1:4..4:1.
 */
export function originalFrame(srcW: number, srcH: number): { w: number; h: number } {
  let w = srcW > 0 ? srcW : 1080;
  let h = srcH > 0 ? srcH : 1920;
  if (w / h > ORIGINAL_MAX_RATIO) w = h * ORIGINAL_MAX_RATIO;
  if (h / w > ORIGINAL_MAX_RATIO) h = w * ORIGINAL_MAX_RATIO;
  const scale = ORIGINAL_MAX_SIDE / Math.max(w, h);
  w *= scale;
  h *= scale;
  const short = Math.min(w, h);
  if (short < ORIGINAL_MIN_SIDE) {
    w *= ORIGINAL_MIN_SIDE / short;
    h *= ORIGINAL_MIN_SIDE / short;
  }
  return { w: even(w), h: even(h) };
}

function isValidOriginalSize(size: unknown): size is { w: number; h: number } {
  if (!size || typeof size !== "object") return false;
  const { w, h } = size as { w: unknown; h: unknown };
  const side = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n % 2 === 0 && n >= ORIGINAL_MIN_SIDE && n <= ORIGINAL_MAX_SIDE;
  if (!side(w) || !side(h)) return false;
  return Math.max(w, h) / Math.min(w, h) <= ORIGINAL_MAX_RATIO + 0.01;
}

/** The output frame of a doc: the preset's size, or doc.size for "original". */
export function docDimensions(doc: Pick<TimelineDoc, "aspect" | "size">): { w: number; h: number } {
  if (doc.aspect === "original") return isValidOriginalSize(doc.size) ? doc.size : ASPECT_DIMENSIONS["9:16"];
  return ASPECT_DIMENSIONS[doc.aspect] ?? ASPECT_DIMENSIONS["9:16"];
}

/** How a video fills the frame when its shape differs from the frame's. */
export type VideoFit = "fill" | "fit";

// Fonts available in the text panel. Client previews with the same family the
// server burns in, so the whitelist is the parity contract between the two.
// The first three are OS-installed system fonts; the rest are Google Fonts
// bundled as static files under public/fonts (see filtergraph.ts's FONT_FILES
// and app/layout.tsx's @font-face block) so preview and export stay in sync
// without depending on any font being present on the machine.
export const FONT_WHITELIST = [
  "Arial",
  "Impact",
  "Times New Roman",
  "Poppins",
  "Montserrat",
  "Bebas Neue",
  "Oswald",
  "Playfair Display",
  "Anton",
] as const;
export type FontFamily = (typeof FONT_WHITELIST)[number];

export interface ClipBase {
  id: string; // uuid
  timelineStart: number; // seconds on the timeline
  duration: number; // seconds on the timeline
  locked?: boolean; // when true, timeline drag/trim is disabled (still selectable)
  hidden?: boolean; // when true, excluded from live preview AND export
  name?: string; // user-set label; falls back to clip content when unset
  /** Clips sharing a groupId select, move and delete together (Ctrl+G). */
  groupId?: string;
}

/**
 * Position, size and orientation of a clip in the frame (Phase 1). Every
 * field is optional and defaults to "untouched", so older docs are unchanged.
 * Used by the main video lane; overlay and image clips keep their own
 * x/y/scalePct placement and share only rotation/flip/opacity.
 */
export interface ClipTransform {
  /** 0.1..4, 1 = the clip fills the frame as framed by fit/fill. */
  scale?: number;
  /** Centre offset as a fraction of the frame, -1..1 (0 = centred). */
  offsetX?: number;
  offsetY?: number;
  /** Clockwise degrees, -180..180. */
  rotationDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
  /** 0..1 (1 = opaque). Below 1, black shows through. */
  opacity?: number;
}

export const TRANSFORM_LIMITS = { scale: [0.1, 4], offset: [-1, 1], rotation: [-180, 180] } as const;

// Structural stand-in for Lexical's SerializedEditorState. Deliberately not
// importing from `lexical` here — this file must stay dependency-free (see
// header comment), since it's shared by both client components and the
// server render job. Only shallow-shape validated by validateDoc(); the real
// reader/writer lives in Lexical-aware client code under components/text/ and
// properties/text/.
export type RichTextState = { root: unknown; [k: string]: unknown };

// Color-filter presets. Preview uses the css value; export uses the ffmpeg
// filter expression — both tuned to look as close as practical.
export const FILTER_PRESETS = {
  none: { label: "None", css: "none", ffmpeg: null },
  warm: { label: "Warm", css: "sepia(0.25) saturate(1.25)", ffmpeg: "colorbalance=rs=0.12:gs=0.02:bs=-0.12,eq=saturation=1.2" },
  cool: { label: "Cool", css: "saturate(1.1) hue-rotate(-8deg) brightness(1.02)", ffmpeg: "colorbalance=rs=-0.1:bs=0.12,eq=saturation=1.1:brightness=0.01" },
  mono: { label: "Mono", css: "grayscale(1) contrast(1.05)", ffmpeg: "hue=s=0,eq=contrast=1.05" },
  vivid: { label: "Vivid", css: "saturate(1.5) contrast(1.1)", ffmpeg: "eq=saturation=1.5:contrast=1.1" },
  fade: { label: "Fade", css: "contrast(0.85) saturate(0.85) brightness(1.05)", ffmpeg: "eq=contrast=0.85:saturation=0.85:brightness=0.03" },
  noir: { label: "Noir", css: "grayscale(1) contrast(1.3) brightness(0.95)", ffmpeg: "hue=s=0,eq=contrast=1.3:brightness=-0.03" },
  sunset: { label: "Sunset", css: "sepia(0.35) saturate(1.4) hue-rotate(-10deg)", ffmpeg: "colorbalance=rs=0.18:gs=0.05:bs=-0.15,eq=saturation=1.3" },
  tealOrange: { label: "Teal & Orange", css: "saturate(1.3) hue-rotate(8deg) contrast(1.08)", ffmpeg: "colorbalance=rs=0.08:bs=0.1:gs=-0.02,eq=saturation=1.25:contrast=1.08" },
  softGlow: { label: "Soft glow", css: "brightness(1.08) contrast(0.9) saturate(1.05)", ffmpeg: "eq=brightness=0.05:contrast=0.9:saturation=1.05" },
  // Editor Phase 5 additions. Colour steps only (eq / colorbalance / hue=s=0)
  // so the GPU preview runs the exact export chain (lib/editor/gl-look.ts).
  cinematic: { label: "Cinematic", css: "contrast(1.15) saturate(0.85) brightness(0.96)", ffmpeg: "colorbalance=rs=-0.08:bs=0.1:rh=0.08:bh=-0.06,eq=contrast=1.15:saturation=0.85:brightness=-0.02" },
  moody: { label: "Moody", css: "contrast(1.2) saturate(0.7) brightness(0.9)", ffmpeg: "eq=contrast=1.2:saturation=0.7:brightness=-0.05,colorbalance=bs=0.06" },
  pastel: { label: "Pastel", css: "contrast(0.85) saturate(0.75) brightness(1.1)", ffmpeg: "eq=contrast=0.85:saturation=0.75:brightness=0.06,colorbalance=rh=0.04:bh=0.04" },
  retro: { label: "Retro", css: "sepia(0.3) contrast(0.95) saturate(1.1)", ffmpeg: "colorbalance=rs=0.1:gs=0.05:bs=-0.1:rm=0.06,eq=contrast=0.95:saturation=1.1" },
  golden: { label: "Golden hour", css: "sepia(0.25) saturate(1.35) brightness(1.04)", ffmpeg: "colorbalance=rm=0.12:gm=0.05:bm=-0.12,eq=saturation=1.3:brightness=0.02" },
  arctic: { label: "Arctic", css: "saturate(0.8) hue-rotate(-12deg) brightness(1.06)", ffmpeg: "colorbalance=rs=-0.12:bs=0.14:bm=0.08,eq=saturation=0.8:brightness=0.03" },
  forest: { label: "Forest", css: "saturate(1.2) hue-rotate(10deg) contrast(1.05)", ffmpeg: "colorbalance=gm=0.08:rm=-0.04,eq=saturation=1.2:contrast=1.05" },
  rose: { label: "Rose", css: "sepia(0.15) saturate(1.2) hue-rotate(-20deg)", ffmpeg: "colorbalance=rm=0.1:bm=0.06:gm=-0.05,eq=saturation=1.15" },
  matte: { label: "Matte", css: "contrast(0.8) brightness(1.06) saturate(0.9)", ffmpeg: "eq=contrast=0.8:brightness=0.04:saturation=0.9" },
  bleach: { label: "Bleach bypass", css: "grayscale(0.5) contrast(1.3)", ffmpeg: "eq=saturation=0.45:contrast=1.3" },
  cyber: { label: "Cyber", css: "saturate(1.5) hue-rotate(25deg) contrast(1.1)", ffmpeg: "colorbalance=rs=0.1:bs=0.18:gm=-0.08,eq=saturation=1.45:contrast=1.1" },
  desert: { label: "Desert", css: "sepia(0.4) saturate(1.2) contrast(1.05)", ffmpeg: "colorbalance=rm=0.14:gm=0.08:bm=-0.16,eq=contrast=1.05:saturation=1.1" },
  night: { label: "Night", css: "brightness(0.8) saturate(0.7) hue-rotate(-15deg)", ffmpeg: "colorbalance=bs=0.15:bm=0.1:rm=-0.06,eq=brightness=-0.1:saturation=0.7" },
  polaroid: { label: "Polaroid", css: "sepia(0.2) contrast(0.9) brightness(1.08) saturate(1.1)", ffmpeg: "colorbalance=rh=0.06:gh=0.04:bs=0.05,eq=contrast=0.9:brightness=0.05:saturation=1.1" },
  vintage: { label: "Vintage", css: "sepia(0.5) contrast(0.9) saturate(0.85)", ffmpeg: "colorbalance=rm=0.12:gm=0.06:bm=-0.1,eq=contrast=0.9:saturation=0.75" },
  punch: { label: "Punch", css: "saturate(1.6) contrast(1.2)", ffmpeg: "eq=saturation=1.6:contrast=1.2" },
} as const;

/** Picker groups for the filter presets (Phase 5). */
export const FILTER_CATEGORIES: { label: string; keys: FilterPreset[] }[] = [
  { label: "Essentials", keys: ["none", "vivid", "punch", "matte", "softGlow", "fade"] },
  { label: "Film", keys: ["cinematic", "tealOrange", "bleach", "vintage", "retro", "polaroid"] },
  { label: "Mood", keys: ["moody", "night", "noir", "mono", "pastel", "rose"] },
  { label: "Colour", keys: ["warm", "cool", "golden", "sunset", "arctic", "forest", "desert", "cyber"] },
];
export type FilterPreset = keyof typeof FILTER_PRESETS;

export const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4] as const;
export const MAX_FADE_SEC = 3;

export interface VideoClip extends ClipBase, ClipTransform {
  type: "video";
  assetId: string; // Asset.id — server re-resolves the S3 key, never trusts URLs
  srcIn: number; // trim-in inside the source file, seconds
  volume: number; // 0..1
  muted: boolean;
  // Phase 2 fields — all optional so v1 docs stay valid.
  speed?: number; // playback rate 0.25..4 (default 1). Source consumed = duration * speed.
  fadeIn?: number; // fade-from-black seconds at clip start (0..MAX_FADE_SEC)
  fadeOut?: number; // fade-to-black seconds at clip end
  filter?: FilterPreset; // color preset (default "none")
  // Applied at export by filtergraph.ts (see EFFECT_PRESETS/TRANSITION_PRESETS).
  effect?: EffectPreset;
  /** Effect only between these clip-local seconds (both unset = whole clip). */
  effectStart?: number;
  effectEnd?: number;
  /** How strongly the effect shows, 0.1..1 (default 1) — a blend with the untouched picture. */
  effectStrength?: number;
  /** Colour fine-tune on top of the filter preset. */
  adjust?: VideoAdjust;
  transitionOut?: TransitionPreset;
  /** Length of transitionOut in seconds, MIN..MAX_TRANSITION_SEC (default TRANSITION_DURATION_SEC). */
  transitionDurationSec?: number;
  /** Freeze frame: the frame at srcIn held for the whole clip (no sound). */
  freeze?: boolean;
  /** Plays the trimmed range backwards (picture and sound). */
  reverse?: boolean;
  /**
   * "fill" (default) crops the video to cover the frame; "fit" shows all of it
   * over a blurred, zoomed copy of itself. Applied by filtergraph.ts and
   * previewed by usePlayback.ts.
   */
  fit?: VideoFit;
  /** Fill only: which part of an over-sized video stays in frame, 0..1 (0.5 = centre). */
  focusX?: number;
  focusY?: number;
  /**
   * Fill only: an animated focus point (Smart reframe, editor Phase 7), sorted
   * by t in clip-local seconds. Overrides focusX/focusY; linear in between.
   */
  focusKeyframes?: FocusKeyframe[];
}

/** Where a filled video's focus point is at clip-local time t (both 0..1). */
export interface FocusKeyframe {
  t: number;
  x: number;
  y: number;
}
/** Smart reframe simplifies its camera path to at most this many points. */
export const MAX_FOCUS_KEYFRAMES = 60;

/** The focus point of a video clip at clip-local time `local` (preview and export share this curve). */
export function focusAt(clip: Pick<VideoClip, "focusX" | "focusY" | "focusKeyframes">, local: number): { x: number; y: number } {
  const kfs = clip.focusKeyframes;
  if (!kfs || kfs.length === 0) return { x: clip.focusX ?? 0.5, y: clip.focusY ?? 0.5 };
  if (local <= kfs[0]!.t) return { x: kfs[0]!.x, y: kfs[0]!.y };
  const last = kfs[kfs.length - 1]!;
  if (local >= last.t) return { x: last.x, y: last.y };
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]!;
    const b = kfs[i + 1]!;
    if (local >= a.t && local <= b.t) {
      const f = b.t > a.t ? (local - a.t) / (b.t - a.t) : 0;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
  }
  return { x: last.x, y: last.y };
}

export interface VideoAdjust {
  brightness: number; // -0.3..0.3 (0 = unchanged)
  contrast: number; // 0.5..1.5 (1 = unchanged)
  saturation: number; // 0..2 (1 = unchanged)
  warmth: number; // -1..1 (0 = unchanged; + warmer, - cooler)
  /** 0..1 edge sharpening (export: unsharp). */
  sharpen?: number;
  /** 0..1 darkened corners (export: vignette). */
  vignette?: number;
  /** Colour wheels (Phase 9): a hue (0..360°) and strength (0..1) per tone range. */
  grade?: ColorGrade;
}

export interface GradeWheel {
  hue: number; // 0..360, the colour the range is pushed toward
  amount: number; // 0..1
}
export interface ColorGrade {
  shadows?: GradeWheel;
  mids?: GradeWheel;
  highlights?: GradeWheel;
}
/** How far a full-strength wheel pushes a channel (colorbalance units). */
export const GRADE_MAX_SHIFT = 0.3;

/** A wheel as per-channel colorbalance shifts (r, g, b), each -GRADE_MAX_SHIFT..+GRADE_MAX_SHIFT. */
export function wheelToRgb(w: GradeWheel | undefined): [number, number, number] {
  if (!w || !w.amount) return [0, 0, 0];
  const h = (w.hue * Math.PI) / 180;
  // The three primaries sit 120° apart; a push toward hue h lifts the
  // channels near it and lowers the ones opposite, keeping brightness even.
  const k = w.amount * GRADE_MAX_SHIFT;
  const r = Math.round(k * Math.cos(h) * 1000) / 1000;
  const g = Math.round(k * Math.cos(h - (2 * Math.PI) / 3) * 1000) / 1000;
  const b = Math.round(k * Math.cos(h + (2 * Math.PI) / 3) * 1000) / 1000;
  return [r, g, b];
}
export const NEUTRAL_ADJUST: VideoAdjust = { brightness: 0, contrast: 1, saturation: 1, warmth: 0 };

export interface TextClip extends ClipBase {
  type: "text";
  text: string; // flat plain-text projection, auto-synced from richText — what drawtext/export consumes. Never hand-edited once richText exists.
  richText?: RichTextState; // Lexical SerializedEditorState — source of truth for rich editing/preview. Undefined = legacy clip, falls back to `text`.
  fontFamily: FontFamily;
  fontSizePct: number; // % of canvas HEIGHT (0..1) — resolution independent
  color: string; // #rrggbb
  bold: boolean; // whole-clip base/dominant bold — also the export-flattening fallback for mixed-run bold set via the rich editor
  align: "left" | "center" | "right"; // wired into real export (filtergraph.ts) — see x/y semantics note there
  x: number; // 0..1 normalized position — center point when align="center", left/right anchor otherwise
  y: number; // 0..1 normalized center position
  bgColor: string | null; // optional pill background behind the text

  // ── Exported for real (filtergraph.ts honors these via native drawtext options) ──
  strokeColor?: string | null; // #rrggbb; null/undefined = no stroke
  strokeWidthPct?: number; // 0..0.05, % of canvas height (resolution-independent, mirrors fontSizePct)
  shadow?: {
    color: string; // #rrggbb
    offsetXPct: number; // signed, % of canvas width
    offsetYPct: number; // signed, % of canvas height
    opacity: number; // 0..1
    blurPx?: number; // PREVIEW-ONLY softening (CSS text-shadow blur) — drawtext has no blur, ignored at export
  } | null;
  opacity?: number; // 0..1, default 1 when unset (backward-compat with pre-existing docs) — drawtext `alpha`
  lineHeight?: number; // multiplier, default 1.2; 0.8..3 — approximated via drawtext `line_spacing`
  textTransform?: "none" | "uppercase" | "lowercase" | "capitalize"; // default "none" — real string transform before export
  /**
   * Drawn on the main lane, UNDER the overlay lanes (default false = above them).
   * Autopilot's "text behind the speaker" hook: the title sits here and a
   * cut-out of the speaker (an alpha overlay) stands in front of it.
   */
  behind?: boolean;

  // ── Preview-only (validated for shape/range, ignored by filtergraph.ts) ──
  gradient?: { from: string; to: string; angleDeg: number } | null; // CSS background-clip:text; export falls back to flat `color`
  letterSpacingPx?: number; // -5..30
  rotationDeg?: number; // -180..180
  entrance?: { type: TextEntrancePreset; duration: number; delay: number } | null;
  loop?: { type: TextLoopPreset; speed: number } | null;
  exit?: { type: TextExitPreset; duration: number; delay: number } | null;
  /**
   * Keyframes (sorted by t, clip-local seconds). When present they drive x, y,
   * size and opacity over time in preview AND export, overriding the static
   * values; values are interpolated linearly between keyframes.
   */
  keyframes?: TextKeyframe[];
}

export interface TextKeyframe {
  t: number; // seconds from the clip start
  x: number; // 0..1
  y: number; // 0..1
  scale: number; // multiplier on fontSizePct, 0.2..5
  opacity: number; // 0..1
}
export const MAX_TEXT_KEYFRAMES = 20;

export interface AudioClip extends ClipBase {
  type: "audio";
  assetId: string;
  srcIn: number;
  volume: number; // 0..1
  fadeIn?: number; // seconds of fade-up at the clip start (0..MAX_FADE_SEC)
  fadeOut?: number; // seconds of fade-down at the clip end
  /** Music bed: dip under speech (speech = caption word timings). */
  duck?: boolean;
  /** Level while ducked, as a fraction of `volume` (0.05..1, default 0.3). */
  duckLevel?: number;
}

// Image overlay clip. Also used for stickers (same shape, just a smaller
// default scalePct) — both are "a positioned image on top of the frame" so
// they share one track/type rather than a fourth near-duplicate one.
export interface ImageClip extends ClipBase {
  type: "image";
  assetId: string;
  x: number; // 0..1 normalized center position
  y: number; // 0..1 normalized center position
  scalePct: number; // relative to canvas width; 1 = fills the frame width
  opacity: number; // 0..1
  fadeIn?: number;
  fadeOut?: number;
  rotationDeg?: number; // -180..180, clockwise
  flipH?: boolean;
  flipV?: boolean;
  /** Animated placement; overrides x/y/opacity/rotationDeg and multiplies scalePct. */
  keyframes?: PlaceKeyframe[];
}

/** A placed clip's position, size, opacity and rotation at clip-local time t (Phase 4). */
export interface PlaceKeyframe {
  t: number; // seconds from the clip start
  x: number; // 0..1 centre
  y: number; // 0..1 centre
  scale: number; // multiplier on scalePct, 0.1..5
  opacity: number; // 0..1
  rotation: number; // degrees, -180..180
}
export const MAX_PLACE_KEYFRAMES = 20;

/** How many overlay (picture-in-picture) video lanes a doc may use. */
export const MAX_OVERLAY_LANES = 4;

/**
 * A video layered above the main lane: picture-in-picture, a reaction cam,
 * a B-roll cutaway (Phase 1). Placed like an image (centre x/y, width as a
 * fraction of the frame); `lane` orders overlays, 0 lowest. Its audio is
 * mixed in unless muted.
 */
export interface OverlayClip extends ClipBase {
  type: "overlay";
  assetId: string;
  srcIn: number;
  volume: number; // 0..1
  muted: boolean;
  speed?: number; // 0.25..4
  x: number; // 0..1 centre
  y: number; // 0..1 centre
  scalePct: number; // width as a fraction of the frame width, 0..3
  opacity?: number; // 0..1
  rotationDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  lane: number; // 0..MAX_OVERLAY_LANES-1
  /** Animated placement, as on image clips. */
  keyframes?: PlaceKeyframe[];
  /** Colour fine-tune, as on main-lane clips (Auto Edit shot-matches B-roll with it). */
  adjust?: VideoAdjust;
  /** Show only this part of the source picture (fractions 0..1), e.g. one face for a split screen. */
  crop?: { x: number; y: number; w: number; h: number };
}

/** A named point on the timeline (M). */
export interface Marker {
  id: string;
  t: number; // seconds
  label?: string;
  color?: string; // #rrggbb
}
export const MAX_MARKERS = 200;

/** Per-track switches in the track header. */
export interface TrackState {
  /** Audio from this track is left out of preview and export. */
  muted?: boolean;
  /** Clips on this track can't be moved, trimmed or deleted. */
  locked?: boolean;
  /** Clips on this track are left out of preview and export. */
  hidden?: boolean;
}

export const EXPORT_SIZES = { small: { label: "Smaller file", crf: 28 }, balanced: { label: "Balanced", crf: 23 }, best: { label: "Best quality", crf: 19 } } as const;
export type ExportSize = keyof typeof EXPORT_SIZES;

export const FRAME_RATES = [24, 25, 30, 60] as const;
export type FrameRate = (typeof FRAME_RATES)[number];

// Effect presets — applied for real at export. `ffmpeg` builds the filter
// string for the render pipeline (a function because several effects need the
// concrete output dimensions, which vary by aspect); `css` is the preview
// approximation applied by PreviewStage (an animation class where a static
// filter can't convey motion). The chain runs after each clip is normalized
// to fps=30 / W×H / setsar=1, so expressions may rely on those dimensions.
type EffectDef = { label: string; ffmpeg: ((w: number, h: number) => string) | null; previewClass?: string };
export const EFFECT_PRESETS = {
  none: { label: "None", ffmpeg: null, previewClass: undefined },
  shake: {
    label: "Shake",
    ffmpeg: (w, h) =>
      `scale=iw*1.04:ih*1.04,crop=${w}:${h}:x='(iw-${w})/2+(iw-${w})/2*sin(t*13)':y='(ih-${h})/2+(ih-${h})/2*cos(t*19)'`,
    previewClass: "fx-shake",
  },
  zoomPulse: {
    label: "Zoom pulse",
    ffmpeg: (w, h) =>
      `zoompan=z='1.03+0.03*sin(in/15)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${w}x${h}:fps=30`,
    previewClass: "fx-zoom-pulse",
  },
  glitch: {
    label: "Glitch",
    ffmpeg: () =>
      `rgbashift=rh=6:bh=-6:enable='lt(mod(t,0.7),0.12)',noise=alls=18:allf=t:enable='lt(mod(t,0.7),0.12)'`,
    previewClass: "fx-glitch",
  },
  filmGrain: { label: "Film grain", ffmpeg: () => `noise=alls=12:allf=t+u`, previewClass: "fx-film-grain" },
  bounce: {
    label: "Bounce",
    ffmpeg: (w, h) =>
      `scale=iw*1.04:ih*1.04,crop=${w}:${h}:x='(iw-${w})/2':y='(ih-${h})/2+(ih-${h})/2*abs(sin(t*5))'`,
    previewClass: "fx-bounce",
  },
  flicker: {
    label: "Flicker",
    ffmpeg: () => `eq=eval=frame:brightness='0.06*sin(t*10)'`,
    previewClass: "fx-flicker",
  },
  vignettePulse: {
    label: "Vignette pulse",
    ffmpeg: () => `vignette=angle='PI/4+PI/20*sin(t*3)':eval=frame`,
    previewClass: "fx-vignette-pulse",
  },
  chromaticAberration: {
    label: "Chromatic aberration",
    ffmpeg: () => `rgbashift=rh=4:bh=-4`,
    previewClass: "fx-chromatic",
  },
  oldFilm: {
    label: "Old film",
    ffmpeg: () => `hue=s=0.35,eq=contrast=1.1:brightness=0.02,noise=alls=14:allf=t+u,vignette`,
    previewClass: "fx-old-film",
  },
  // Editor Phase 5 additions.
  blurPulse: {
    label: "Blur pulse",
    ffmpeg: () => `gblur=sigma=6:enable='lt(mod(t,1.2),0.25)'`,
    previewClass: "fx-blur-pulse",
  },
  strobe: {
    label: "Strobe",
    ffmpeg: () => `eq=eval=frame:brightness='if(lt(mod(t,0.4),0.08),0.35,0)'`,
    previewClass: "fx-strobe",
  },
  rgbSplit: {
    label: "RGB split",
    ffmpeg: () => `rgbashift=rh='-8':bh=8:gv=4`,
    previewClass: "fx-rgb-split",
  },
  dreamy: {
    label: "Dreamy",
    ffmpeg: () => `gblur=sigma=2.5,eq=brightness=0.05:contrast=0.9:saturation=1.1`,
    previewClass: "fx-dreamy",
  },
  /** A hard horizontal smear: each side of a whip-pan transition (Autopilot's Whip Reset). */
  whipBlur: {
    label: "Whip blur",
    ffmpeg: () => `gblur=sigma=26:sigmaV=0.6`,
    previewClass: "fx-whip-blur",
  },
  vhs: {
    label: "VHS",
    ffmpeg: () => `rgbashift=rh=3:bh=-3,noise=alls=10:allf=t,eq=saturation=1.2:contrast=1.05,vignette=angle=PI/5`,
    previewClass: "fx-vhs",
  },
} satisfies Record<string, EffectDef>;

/** Picker groups for the effect presets (Phase 5). */
export const EFFECT_CATEGORIES: { label: string; keys: EffectPreset[] }[] = [
  { label: "Motion", keys: ["shake", "zoomPulse", "bounce"] },
  { label: "Glitch", keys: ["glitch", "rgbSplit", "chromaticAberration", "strobe"] },
  { label: "Retro", keys: ["oldFilm", "vhs", "filmGrain", "flicker"] },
  { label: "Light", keys: ["blurPulse", "dreamy", "vignettePulse", "whipBlur"] },
];
export type EffectPreset = keyof typeof EFFECT_PRESETS;

// Transition presets — applied for real at export via ffmpeg `xfade`. The
// outgoing clip is extended with a freeze-frame (`tpad`) so the crossfade
// never eats into either clip's timeline duration (overlay/caption/music
// timings stay valid). `xfade: null` = not yet supported by the pipeline
// (hidden in the picker).
export const TRANSITION_DURATION_SEC = 0.5;
export const MIN_TRANSITION_SEC = 0.2;
export const MAX_TRANSITION_SEC = 2;
/** Reversing holds the whole range in memory at export; longer clips are refused. */
export const MAX_REVERSE_SEC = 60;

/** A clip's transition length, clamped to the allowed range. */
export function transitionDuration(c: { transitionDurationSec?: number }): number {
  const d = c.transitionDurationSec ?? TRANSITION_DURATION_SEC;
  return Math.min(MAX_TRANSITION_SEC, Math.max(MIN_TRANSITION_SEC, d));
}
export const TRANSITION_PRESETS = {
  none: { label: "Cut (none)", xfade: null },
  fade: { label: "Fade", xfade: "fade" },
  slideLeft: { label: "Slide left", xfade: "slideleft" },
  slideUp: { label: "Slide up", xfade: "slideup" },
  zoomIn: { label: "Zoom in", xfade: "zoomin" },
  slideRight: { label: "Slide right", xfade: "slideright" },
  slideDown: { label: "Slide down", xfade: "slidedown" },
  zoomOut: { label: "Zoom out", xfade: null },
  wipe: { label: "Wipe", xfade: "wipeleft" },
  dipToBlack: { label: "Dip to black", xfade: "fadeblack" },
  // Editor Phase 5 additions (all ffmpeg xfade built-ins).
  dipToWhite: { label: "Flash white", xfade: "fadewhite" },
  dissolve: { label: "Dissolve", xfade: "dissolve" },
  circleOpen: { label: "Circle open", xfade: "circleopen" },
  circleClose: { label: "Circle close", xfade: "circleclose" },
  radial: { label: "Radial", xfade: "radial" },
  pixelize: { label: "Pixelize", xfade: "pixelize" },
  blurDissolve: { label: "Blur", xfade: "hblur" },
  grayFade: { label: "Fade to grey", xfade: "fadegrays" },
  wipeRight: { label: "Wipe right", xfade: "wiperight" },
  wipeUp: { label: "Wipe up", xfade: "wipeup" },
  diagonal: { label: "Diagonal", xfade: "diagtl" },
  smoothLeft: { label: "Smooth left", xfade: "smoothleft" },
  squeeze: { label: "Squeeze", xfade: "squeezeh" },
  slice: { label: "Slices", xfade: "hlslice" },
  doorsOpen: { label: "Doors open", xfade: "horzopen" },
} satisfies Record<string, { label: string; xfade: string | null }>;
export type TransitionPreset = keyof typeof TRANSITION_PRESETS;

// Text animation presets — PREVIEW-ONLY (see TextClip.entrance/loop/exit).
// Live preview drives these via components/text/textAnimations.ts; the
// render pipeline (filtergraph.ts) does not apply them.
export const TEXT_ENTRANCE_PRESETS = {
  none: { label: "None" },
  fade: { label: "Fade" },
  pop: { label: "Pop" },
  slideUp: { label: "Slide up" },
  slideDown: { label: "Slide down" },
  zoom: { label: "Zoom" },
  bounce: { label: "Bounce" },
  blur: { label: "Blur" },
  typewriter: { label: "Typewriter" },
} as const;
export type TextEntrancePreset = keyof typeof TEXT_ENTRANCE_PRESETS;

export const TEXT_LOOP_PRESETS = {
  none: { label: "None" },
  float: { label: "Float" },
  pulse: { label: "Pulse" },
  wiggle: { label: "Wiggle" },
  glow: { label: "Glow" },
} as const;
export type TextLoopPreset = keyof typeof TEXT_LOOP_PRESETS;

export const TEXT_EXIT_PRESETS = {
  none: { label: "None" },
  fade: { label: "Fade" },
  slide: { label: "Slide" },
  zoom: { label: "Zoom" },
} as const;
export type TextExitPreset = keyof typeof TEXT_EXIT_PRESETS;

// ── Captions — timeline-synced subtitles, deliberately NOT TextClip/Lexical.
// A caption "cue" is a short flat string (optionally with word-level timing
// for karaoke), styled/positioned/animated much like TextClip, but edited via
// a dedicated timeline-based panel, not rich text editing. See CaptionClip.

export interface CaptionWord {
  word: string;
  startMs: number; // CLIP-RELATIVE: 0 = this cue's own timelineStart
  endMs: number;
  /** Diarized speaker label, when the transcript has one (speaker-coloured templates). */
  speaker?: string;
  /** This word's own look over the template (template cues only). */
  style?: CaptionWordStyle;
}

export const CAPTION_HIGHLIGHT_MODES = {
  none: { label: "None" },
  word: { label: "Word" }, // hard-cut per-word color switch
  phrase: { label: "Phrase" }, // whole cue highlights together
  karaoke: { label: "Karaoke" }, // progressive per-word fill sweep
} as const;
export type CaptionHighlightMode = keyof typeof CAPTION_HIGHLIGHT_MODES;

export const CAPTION_POSITION_PRESETS = {
  top: { label: "Top" },
  center: { label: "Center" },
  bottom: { label: "Bottom" },
  custom: { label: "Custom" },
} as const;
export type CaptionPositionPreset = keyof typeof CAPTION_POSITION_PRESETS;

export interface CaptionClip extends ClipBase {
  type: "caption";
  text: string;
  words?: CaptionWord[]; // absent = manually-typed cue, no karaoke data; highlightMode should be "none" for these
  /**
   * A Clipiro caption template (packages/shared/src/captions/templates.ts).
   * When set, the template owns the whole look: the preview draws it with
   * CaptionTemplateRender and the export burns it with lib/captions/engine,
   * and the per-cue style fields below are ignored.
   */
  templateId?: string;
  /** Template accent override, #rrggbb. */
  templateAccent?: string;

  fontFamily: FontFamily;
  fontSizePct: number;
  color: string; // #rrggbb
  bold: boolean;
  bgColor: string | null; // PREVIEW-ONLY — ASS has no simple per-line background-box override tag; ignored by caption-ass.ts

  // ── Exported for real (caption-ass.ts honors these via ASS override tags) ──
  strokeColor?: string | null;
  strokeWidthPct?: number;
  shadow?: {
    color: string;
    offsetXPct: number;
    offsetYPct: number;
    opacity: number;
    blurPx?: number; // PREVIEW-ONLY, same as TextClip.shadow
  } | null;
  opacity?: number;
  lineHeight?: number;
  textTransform?: "none" | "uppercase" | "lowercase" | "capitalize";

  // ── Preview-only ──
  letterSpacingPx?: number;

  x: number; // 0..1 normalized center position — same semantics as TextClip
  y: number;
  positionPreset?: CaptionPositionPreset; // UI convenience; picking one writes derived x/y
  safeMarginPct?: number; // 0..0.2, used by top/bottom presets

  highlightMode: CaptionHighlightMode;
  highlightColor?: string; // #rrggbb
  activeWordScale?: number; // 1..2, PREVIEW-ONLY
  activeWordOpacity?: number; // 0..1, PREVIEW-ONLY
  highlightSpeed?: number; // 0.25..3, REAL — scales exported \k/\kf durations too

  // Reuses TextClip's animation presets — preview-only, same as TextClip.
  entrance?: { type: TextEntrancePreset; duration: number; delay: number } | null;
  loop?: { type: TextLoopPreset; speed: number } | null;
  exit?: { type: TextExitPreset; duration: number; delay: number } | null;
}

export type AnyClip = VideoClip | TextClip | AudioClip | ImageClip | CaptionClip | OverlayClip;
export type TrackKind = "video" | "text" | "audio" | "image" | "caption" | "overlay";
export const TRACK_KINDS: readonly TrackKind[] = ["video", "overlay", "image", "text", "caption", "audio"];

/** An in/out range on the timeline (I / O). */
export interface TimeRangeMark {
  start: number;
  end: number;
}

/** Voice clean-up strength (Auto Edit picks it from a noise-floor measurement). */
export interface CleanVoice {
  denoise: "light" | "strong";
  /** Repair clipped peaks (adeclip) — only when the take was measured clipping. */
  declip?: boolean;
}

export interface TimelineDoc {
  version: 1;
  aspect: Aspect;
  /** The frame when aspect is "original" (see originalFrame); ignored otherwise. */
  size?: { w: number; h: number };
  /** The project's caption look over every template cue (captions/style.ts). */
  captionStyle?: CaptionStyleOverride;
  /** Export frame rate (Phase 1); older docs are 30. */
  fps: FrameRate;
  /** Main-track magnet: deleting a main-lane clip closes the gap. */
  magnet?: boolean;
  markers?: Marker[];
  /** Export only doc.range instead of the whole timeline (Phase 8). */
  exportRange?: boolean;
  /** Export file size vs quality (x264 CRF 28 / 23 / 19); default balanced. */
  exportSize?: ExportSize;
  /** Normalise the exported mix to -14 LUFS (social platforms' target). */
  normalizeAudio?: boolean;
  /** Voice clean-up on the main-lane audio: noise removal, voice EQ, light compression, optional de-clip. */
  cleanVoice?: CleanVoice;
  /** Canvas colour behind everything (gaps, letterboxing, shrunk clips); default black. */
  background?: string;
  /** In/out range (I/O keys): loop playback (Phase 3) and export a part (Phase 8). */
  range?: TimeRangeMark;
  trackState?: Partial<Record<TrackKind, TrackState>>;
  tracks: {
    video: VideoClip[]; // sorted by timelineStart, non-overlapping
    text: TextClip[];
    audio: AudioClip[];
    image: ImageClip[]; // free-form overlay track, like text
    caption: CaptionClip[]; // sorted by timelineStart, non-overlapping — like video, real subtitle cues don't overlap
    overlay: OverlayClip[]; // picture-in-picture video lanes above the main lane, free-form by lane
  };
}

export const DEFAULT_DOC: TimelineDoc = {
  version: 1,
  aspect: "9:16",
  fps: 30,
  tracks: { video: [], text: [], audio: [], image: [], caption: [], overlay: [] },
};

export const MIN_CLIP_DURATION = 0.05; // seconds
export const MAX_CLIPS_PER_TRACK = 200; // was 50 until editor Phase 1
// Cues (grouped lines), not words — a video generates roughly one cue per
// 2-4s of speech, so even a very long video stays well under this.
export const MAX_CAPTION_CLIPS_PER_TRACK = 1000;
// Was 200_000 — captions carry a words[] sub-array per cue (~450-500 bytes/cue
// including style fields), so up to 1000 cues alone can reach ~450-500KB;
// this gives ~2x headroom over that realistic worst case.
export const MAX_DOC_BYTES = 1_000_000;

/** Backfills any track arrays missing from an older saved doc (e.g. one
 *  predating the caption track) so validateDoc()/every downstream reader can
 *  assume all five track arrays always exist. `doc.tracks` is treated as
 *  possibly-partial here even though TimelineDoc's own type claims it's always
 *  complete — that claim is exactly what old, pre-caption-track saved JSON
 *  violates at runtime, which is the whole reason this function exists. */
export function normalizeDoc(doc: TimelineDoc): TimelineDoc {
  const tracks = doc.tracks as Partial<TimelineDoc["tracks"]> | undefined;
  return { ...doc, tracks: { video: [], text: [], audio: [], image: [], caption: [], overlay: [], ...tracks } };
}

// ── Validation (shared client/server; server calls this before rendering) ──

function isFiniteNonNeg(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

// Clip ids are uuids (web, newClipId) or short base36 strings (mobile). The
// exporter once built temp-file paths from them, so anything path-like ("/",
// "..") must never validate.
const CLIP_ID = /^[A-Za-z0-9_-]{1,64}$/;

function validateBase(c: ClipBase): string | null {
  if (typeof c.id !== "string" || !c.id) return "clip missing id";
  if (!CLIP_ID.test(c.id)) return "invalid clip id";
  if (!isFiniteNonNeg(c.timelineStart)) return "invalid timelineStart";
  if (!isFiniteNonNeg(c.duration) || c.duration < MIN_CLIP_DURATION) return "invalid duration";
  if (c.locked !== undefined && typeof c.locked !== "boolean") return "invalid locked";
  if (c.hidden !== undefined && typeof c.hidden !== "boolean") return "invalid hidden";
  if (c.name !== undefined && (typeof c.name !== "string" || c.name.length > 200)) return "invalid name";
  if (c.groupId !== undefined && (typeof c.groupId !== "string" || !CLIP_ID.test(c.groupId))) return "invalid groupId";
  return null;
}

function validatePlaceKeyframes(kfs: unknown, duration: number): string | null {
  if (kfs === undefined) return null;
  if (!Array.isArray(kfs) || kfs.length > MAX_PLACE_KEYFRAMES) return "invalid keyframes";
  let prev = -1;
  for (const k of kfs as PlaceKeyframe[]) {
    if (
      typeof k !== "object" || k === null ||
      !isFiniteNonNeg(k.t) || k.t > duration + 0.01 || k.t < prev ||
      !isFiniteInRange(k.x, 0, 1) || !isFiniteInRange(k.y, 0, 1) ||
      !isFiniteInRange(k.scale, 0.1, 5) || !isFiniteInRange(k.opacity, 0, 1) || !isFiniteInRange(k.rotation, -180, 180)
    )
      return "invalid keyframe";
    prev = k.t;
  }
  return null;
}

/** Rotation/flip/opacity shared by video, overlay and image clips. */
function validateOrientation(c: { rotationDeg?: number; flipH?: boolean; flipV?: boolean; opacity?: number }): string | null {
  if (c.rotationDeg !== undefined && !isFiniteInRange(c.rotationDeg, -180, 180)) return "invalid rotationDeg";
  if (c.flipH !== undefined && typeof c.flipH !== "boolean") return "invalid flipH";
  if (c.flipV !== undefined && typeof c.flipV !== "boolean") return "invalid flipV";
  if (c.opacity !== undefined && !isFiniteInRange(c.opacity, 0, 1)) return "invalid opacity";
  return null;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function isFiniteInRange(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
}

/** Returns null if valid, otherwise a human-readable error string. */
/** A clip's colour fine-tune; null when valid. */
function validateAdjust(a: VideoAdjust): string | null {
  if (typeof a !== "object" || a === null || !isFiniteInRange(a.brightness, -0.3, 0.3) || !isFiniteInRange(a.contrast, 0.5, 1.5) || !isFiniteInRange(a.saturation, 0, 2) || !isFiniteInRange(a.warmth, -1, 1))
    return "invalid adjust";
  if ((a.sharpen !== undefined && !isFiniteInRange(a.sharpen, 0, 1)) || (a.vignette !== undefined && !isFiniteInRange(a.vignette, 0, 1)))
    return "invalid adjust";
  if (a.grade !== undefined) {
    if (typeof a.grade !== "object" || a.grade === null) return "invalid grade";
    for (const k of ["shadows", "mids", "highlights"] as const) {
      const w = a.grade[k];
      if (w !== undefined && (typeof w !== "object" || w === null || !isFiniteInRange(w.hue, 0, 360) || !isFiniteInRange(w.amount, 0, 1)))
        return "invalid grade";
    }
  }
  return null;
}

export function validateDoc(doc: unknown): string | null {
  if (!doc || typeof doc !== "object") return "doc is not an object";
  if ((doc as TimelineDoc).version !== 1) return "unsupported version";
  const fps = (doc as TimelineDoc).fps;
  if (fps !== undefined && !FRAME_RATES.includes(fps)) return "invalid fps";
  const d = normalizeDoc(doc as TimelineDoc); // backfills missing track arrays (e.g. pre-caption-track saved docs)
  if (d.aspect === "original") {
    if (!isValidOriginalSize(d.size)) return "invalid size";
  } else if (!Object.prototype.hasOwnProperty.call(ASPECT_DIMENSIONS, d.aspect)) return "invalid aspect";
  if (!d.tracks || typeof d.tracks !== "object") return "missing tracks";
  const captionStyleErr = validateCaptionStyle(d.captionStyle);
  if (captionStyleErr) return captionStyleErr;

  if (d.magnet !== undefined && typeof d.magnet !== "boolean") return "invalid magnet";
  if (d.background !== undefined && !HEX_COLOR.test(d.background)) return "invalid background";
  if (d.normalizeAudio !== undefined && typeof d.normalizeAudio !== "boolean") return "invalid normalizeAudio";
  if (d.cleanVoice !== undefined) {
    const cv = d.cleanVoice;
    if (typeof cv !== "object" || cv === null || (cv.denoise !== "light" && cv.denoise !== "strong") || (cv.declip !== undefined && typeof cv.declip !== "boolean"))
      return "invalid cleanVoice";
  }
  if (d.exportRange !== undefined && typeof d.exportRange !== "boolean") return "invalid exportRange";
  if (d.exportSize !== undefined && !(d.exportSize in EXPORT_SIZES)) return "invalid exportSize";
  if (d.range !== undefined) {
    const r = d.range;
    if (typeof r !== "object" || r === null || !isFiniteNonNeg(r.start) || !isFiniteNonNeg(r.end) || r.end <= r.start) return "invalid range";
  }
  if (d.markers !== undefined) {
    if (!Array.isArray(d.markers) || d.markers.length > MAX_MARKERS) return "invalid markers";
    for (const m of d.markers) {
      if (typeof m !== "object" || m === null || typeof m.id !== "string" || !CLIP_ID.test(m.id) || !isFiniteNonNeg(m.t)) return "invalid marker";
      if (m.label !== undefined && (typeof m.label !== "string" || m.label.length > 80)) return "invalid marker label";
      if (m.color !== undefined && !HEX_COLOR.test(m.color)) return "invalid marker color";
    }
  }
  if (d.trackState !== undefined) {
    if (typeof d.trackState !== "object" || d.trackState === null) return "invalid trackState";
    for (const [k, v] of Object.entries(d.trackState)) {
      if (!TRACK_KINDS.includes(k as TrackKind)) return "invalid trackState track";
      if (typeof v !== "object" || v === null) return "invalid trackState";
      for (const f of ["muted", "locked", "hidden"] as const) {
        if (v[f] !== undefined && typeof v[f] !== "boolean") return `invalid trackState ${f}`;
      }
    }
  }

  for (const kind of ["video", "text", "audio", "image", "caption", "overlay"] as const) {
    const track = d.tracks[kind];
    if (!Array.isArray(track)) return `track ${kind} is not an array`;
    const cap = kind === "caption" ? MAX_CAPTION_CLIPS_PER_TRACK : MAX_CLIPS_PER_TRACK;
    if (track.length > cap) return `too many clips on ${kind} track`;
    for (const clip of track) {
      const baseErr = validateBase(clip);
      if (baseErr) return `${kind}: ${baseErr}`;
      if (clip.type !== kind) return `${kind}: wrong clip type`;
    }
  }

  // Video track must be sorted and non-overlapping (small float tolerance).
  const vids = d.tracks.video;
  for (let i = 1; i < vids.length; i++) {
    const prevEnd = vids[i - 1]!.timelineStart + vids[i - 1]!.duration;
    if (vids[i]!.timelineStart < prevEnd - 0.001) return "video clips overlap or are unsorted";
  }

  // Caption cues, like video clips, model real (non-overlapping) subtitle timing.
  const caps = d.tracks.caption;
  for (let i = 1; i < caps.length; i++) {
    const prevEnd = caps[i - 1]!.timelineStart + caps[i - 1]!.duration;
    if (caps[i]!.timelineStart < prevEnd - 0.001) return "caption clips overlap or are unsorted";
  }

  for (const v of d.tracks.video) {
    if (typeof v.assetId !== "string" || !v.assetId) return "video clip missing assetId";
    if (!isFiniteNonNeg(v.srcIn)) return "video clip invalid srcIn";
    if (typeof v.volume !== "number" || v.volume < 0 || v.volume > 1) return "video clip invalid volume";
    if (v.speed !== undefined && (typeof v.speed !== "number" || v.speed < 0.25 || v.speed > 4)) return "video clip invalid speed";
    if (v.fadeIn !== undefined && (!isFiniteNonNeg(v.fadeIn) || v.fadeIn > MAX_FADE_SEC)) return "video clip invalid fadeIn";
    if (v.fadeOut !== undefined && (!isFiniteNonNeg(v.fadeOut) || v.fadeOut > MAX_FADE_SEC)) return "video clip invalid fadeOut";
    if (v.filter !== undefined && !(v.filter in FILTER_PRESETS)) return "video clip invalid filter";
    if (v.effect !== undefined && !(v.effect in EFFECT_PRESETS)) return "video clip invalid effect";
    if (v.transitionOut !== undefined && !(v.transitionOut in TRANSITION_PRESETS)) return "video clip invalid transitionOut";
    if (v.effectStart !== undefined && !isFiniteNonNeg(v.effectStart)) return "video clip invalid effectStart";
    if (v.effectEnd !== undefined && !isFiniteNonNeg(v.effectEnd)) return "video clip invalid effectEnd";
    if (v.effectStart !== undefined && v.effectEnd !== undefined && v.effectEnd <= v.effectStart) return "video clip invalid effect range";
    if (v.effectStrength !== undefined && !isFiniteInRange(v.effectStrength, 0.1, 1)) return "video clip invalid effectStrength";
    if (v.fit !== undefined && v.fit !== "fill" && v.fit !== "fit") return "video clip invalid fit";
    if (v.focusX !== undefined && !isFiniteInRange(v.focusX, 0, 1)) return "video clip invalid focusX";
    if (v.focusY !== undefined && !isFiniteInRange(v.focusY, 0, 1)) return "video clip invalid focusY";
    if (v.focusKeyframes !== undefined) {
      if (!Array.isArray(v.focusKeyframes) || v.focusKeyframes.length > MAX_FOCUS_KEYFRAMES) return "video clip invalid focusKeyframes";
      let prev = -1;
      for (const k of v.focusKeyframes) {
        if (typeof k !== "object" || k === null || !isFiniteNonNeg(k.t) || k.t < prev || !isFiniteInRange(k.x, 0, 1) || !isFiniteInRange(k.y, 0, 1))
          return "video clip invalid focusKeyframes";
        prev = k.t;
      }
    }
    if (v.transitionDurationSec !== undefined && !isFiniteInRange(v.transitionDurationSec, MIN_TRANSITION_SEC, MAX_TRANSITION_SEC))
      return "video clip invalid transitionDurationSec";
    if (v.freeze !== undefined && typeof v.freeze !== "boolean") return "video clip invalid freeze";
    if (v.reverse !== undefined && typeof v.reverse !== "boolean") return "video clip invalid reverse";
    if (v.reverse && v.duration * (v.speed ?? 1) > MAX_REVERSE_SEC) return "video clip too long to reverse";
    if (v.scale !== undefined && !isFiniteInRange(v.scale, TRANSFORM_LIMITS.scale[0], TRANSFORM_LIMITS.scale[1])) return "video clip invalid scale";
    if (v.offsetX !== undefined && !isFiniteInRange(v.offsetX, -1, 1)) return "video clip invalid offsetX";
    if (v.offsetY !== undefined && !isFiniteInRange(v.offsetY, -1, 1)) return "video clip invalid offsetY";
    const videoOrientErr = validateOrientation(v);
    if (videoOrientErr) return `video clip ${videoOrientErr}`;
    if (v.adjust !== undefined) {
      const adjustErr = validateAdjust(v.adjust);
      if (adjustErr) return `video clip ${adjustErr}`;
    }
  }
  for (const t of d.tracks.text) {
    if (typeof t.text !== "string") return "text clip missing text";
    if (!FONT_WHITELIST.includes(t.fontFamily)) return "text clip font not allowed";
    if (typeof t.fontSizePct !== "number" || t.fontSizePct <= 0 || t.fontSizePct > 0.5) return "text clip invalid fontSizePct";
    if (!HEX_COLOR.test(t.color)) return "text clip invalid color";
    if (t.bgColor !== null && !HEX_COLOR.test(t.bgColor)) return "text clip invalid bgColor";
    if (typeof t.x !== "number" || t.x < 0 || t.x > 1 || typeof t.y !== "number" || t.y < 0 || t.y > 1)
      return "text clip invalid position";
    if (t.align !== undefined && !["left", "center", "right"].includes(t.align)) return "text clip invalid align";
    if (t.behind !== undefined && typeof t.behind !== "boolean") return "text clip invalid behind";

    // Shallow structural check only — this file stays Lexical-free.
    if (t.richText !== undefined && (typeof t.richText !== "object" || t.richText === null || !("root" in t.richText)))
      return "text clip invalid richText";

    if (t.strokeColor !== undefined && t.strokeColor !== null && !HEX_COLOR.test(t.strokeColor))
      return "text clip invalid strokeColor";
    if (t.strokeWidthPct !== undefined && !isFiniteInRange(t.strokeWidthPct, 0, 0.05))
      return "text clip invalid strokeWidthPct";
    if (t.shadow !== undefined && t.shadow !== null) {
      const s = t.shadow;
      if (
        typeof s !== "object" ||
        !HEX_COLOR.test(s.color) ||
        !isFiniteInRange(s.offsetXPct, -1, 1) ||
        !isFiniteInRange(s.offsetYPct, -1, 1) ||
        !isFiniteInRange(s.opacity, 0, 1) ||
        (s.blurPx !== undefined && !isFiniteInRange(s.blurPx, 0, 100))
      )
        return "text clip invalid shadow";
    }
    if (t.opacity !== undefined && !isFiniteInRange(t.opacity, 0, 1)) return "text clip invalid opacity";
    if (t.lineHeight !== undefined && !isFiniteInRange(t.lineHeight, 0.8, 3)) return "text clip invalid lineHeight";
    if (t.textTransform !== undefined && !["none", "uppercase", "lowercase", "capitalize"].includes(t.textTransform))
      return "text clip invalid textTransform";

    if (t.gradient !== undefined && t.gradient !== null) {
      const g = t.gradient;
      if (typeof g !== "object" || !HEX_COLOR.test(g.from) || !HEX_COLOR.test(g.to) || !isFiniteInRange(g.angleDeg, -360, 360))
        return "text clip invalid gradient";
    }
    if (t.letterSpacingPx !== undefined && !isFiniteInRange(t.letterSpacingPx, -5, 30))
      return "text clip invalid letterSpacingPx";
    if (t.rotationDeg !== undefined && !isFiniteInRange(t.rotationDeg, -180, 180))
      return "text clip invalid rotationDeg";
    if (t.keyframes !== undefined) {
      if (!Array.isArray(t.keyframes) || t.keyframes.length > MAX_TEXT_KEYFRAMES) return "text clip invalid keyframes";
      for (const k of t.keyframes) {
        if (typeof k !== "object" || k === null || !isFiniteNonNeg(k.t) || !isFiniteInRange(k.x, 0, 1) || !isFiniteInRange(k.y, 0, 1) || !isFiniteInRange(k.scale, 0.2, 5) || !isFiniteInRange(k.opacity, 0, 1))
          return "text clip invalid keyframe";
      }
    }

    for (const [field, presets] of [
      ["entrance", TEXT_ENTRANCE_PRESETS],
      ["exit", TEXT_EXIT_PRESETS],
    ] as const) {
      const v = t[field];
      if (v === undefined || v === null) continue;
      if (typeof v !== "object" || !(v.type in presets) || !isFiniteNonNeg(v.duration) || !isFiniteNonNeg(v.delay))
        return `text clip invalid ${field}`;
    }
    if (t.loop !== undefined && t.loop !== null) {
      const l = t.loop;
      if (typeof l !== "object" || !(l.type in TEXT_LOOP_PRESETS) || !isFiniteInRange(l.speed, 0.1, 5))
        return "text clip invalid loop";
    }
  }
  for (const a of d.tracks.audio) {
    if (typeof a.assetId !== "string" || !a.assetId) return "audio clip missing assetId";
    if (!isFiniteNonNeg(a.srcIn)) return "audio clip invalid srcIn";
    if (typeof a.volume !== "number" || a.volume < 0 || a.volume > 1) return "audio clip invalid volume";
    if (a.fadeIn !== undefined && (!isFiniteNonNeg(a.fadeIn) || a.fadeIn > MAX_FADE_SEC)) return "audio clip invalid fadeIn";
    if (a.fadeOut !== undefined && (!isFiniteNonNeg(a.fadeOut) || a.fadeOut > MAX_FADE_SEC)) return "audio clip invalid fadeOut";
    if (a.duck !== undefined && typeof a.duck !== "boolean") return "audio clip invalid duck";
    if (a.duckLevel !== undefined && !isFiniteInRange(a.duckLevel, 0.05, 1)) return "audio clip invalid duckLevel";
  }
  for (const im of d.tracks.image) {
    if (typeof im.assetId !== "string" || !im.assetId) return "image clip missing assetId";
    if (typeof im.x !== "number" || im.x < 0 || im.x > 1 || typeof im.y !== "number" || im.y < 0 || im.y > 1)
      return "image clip invalid position";
    if (typeof im.scalePct !== "number" || im.scalePct <= 0 || im.scalePct > 3) return "image clip invalid scalePct";
    if (typeof im.opacity !== "number" || im.opacity < 0 || im.opacity > 1) return "image clip invalid opacity";
    if (im.fadeIn !== undefined && (!isFiniteNonNeg(im.fadeIn) || im.fadeIn > MAX_FADE_SEC)) return "image clip invalid fadeIn";
    if (im.fadeOut !== undefined && (!isFiniteNonNeg(im.fadeOut) || im.fadeOut > MAX_FADE_SEC)) return "image clip invalid fadeOut";
    const imageOrientErr = validateOrientation(im) ?? validatePlaceKeyframes(im.keyframes, im.duration);
    if (imageOrientErr) return `image clip ${imageOrientErr}`;
  }
  for (const o of d.tracks.overlay) {
    if (typeof o.assetId !== "string" || !o.assetId) return "overlay clip missing assetId";
    if (!isFiniteNonNeg(o.srcIn)) return "overlay clip invalid srcIn";
    if (!isFiniteInRange(o.volume, 0, 1)) return "overlay clip invalid volume";
    if (typeof o.muted !== "boolean") return "overlay clip invalid muted";
    if (o.speed !== undefined && !isFiniteInRange(o.speed, 0.25, 4)) return "overlay clip invalid speed";
    if (!isFiniteInRange(o.x, 0, 1) || !isFiniteInRange(o.y, 0, 1)) return "overlay clip invalid position";
    if (typeof o.scalePct !== "number" || o.scalePct <= 0 || o.scalePct > 3) return "overlay clip invalid scalePct";
    if (!Number.isInteger(o.lane) || o.lane < 0 || o.lane >= MAX_OVERLAY_LANES) return "overlay clip invalid lane";
    if (o.fadeIn !== undefined && (!isFiniteNonNeg(o.fadeIn) || o.fadeIn > MAX_FADE_SEC)) return "overlay clip invalid fadeIn";
    if (o.fadeOut !== undefined && (!isFiniteNonNeg(o.fadeOut) || o.fadeOut > MAX_FADE_SEC)) return "overlay clip invalid fadeOut";
    const overlayOrientErr = validateOrientation(o) ?? validatePlaceKeyframes(o.keyframes, o.duration);
    if (overlayOrientErr) return `overlay clip ${overlayOrientErr}`;
    if (o.adjust !== undefined) {
      const adjustErr = validateAdjust(o.adjust);
      if (adjustErr) return `overlay clip ${adjustErr}`;
    }
    if (o.crop !== undefined) {
      const c = o.crop;
      if (typeof c !== "object" || c === null || !isFiniteInRange(c.x, 0, 1) || !isFiniteInRange(c.y, 0, 1) || !isFiniteInRange(c.w, 0.05, 1) || !isFiniteInRange(c.h, 0.05, 1) || c.x + c.w > 1.0001 || c.y + c.h > 1.0001)
        return "overlay clip invalid crop";
    }
  }
  for (const c of d.tracks.caption) {
    if (typeof c.text !== "string") return "caption clip missing text";
    if (!FONT_WHITELIST.includes(c.fontFamily)) return "caption clip font not allowed";
    if (typeof c.fontSizePct !== "number" || c.fontSizePct <= 0 || c.fontSizePct > 0.5) return "caption clip invalid fontSizePct";
    if (!HEX_COLOR.test(c.color)) return "caption clip invalid color";
    if (c.bgColor !== null && !HEX_COLOR.test(c.bgColor)) return "caption clip invalid bgColor";
    if (typeof c.x !== "number" || c.x < 0 || c.x > 1 || typeof c.y !== "number" || c.y < 0 || c.y > 1)
      return "caption clip invalid position";

    if (c.strokeColor !== undefined && c.strokeColor !== null && !HEX_COLOR.test(c.strokeColor))
      return "caption clip invalid strokeColor";
    if (c.strokeWidthPct !== undefined && !isFiniteInRange(c.strokeWidthPct, 0, 0.05))
      return "caption clip invalid strokeWidthPct";
    if (c.shadow !== undefined && c.shadow !== null) {
      const s = c.shadow;
      if (
        typeof s !== "object" ||
        !HEX_COLOR.test(s.color) ||
        !isFiniteInRange(s.offsetXPct, -1, 1) ||
        !isFiniteInRange(s.offsetYPct, -1, 1) ||
        !isFiniteInRange(s.opacity, 0, 1) ||
        (s.blurPx !== undefined && !isFiniteInRange(s.blurPx, 0, 100))
      )
        return "caption clip invalid shadow";
    }
    if (c.opacity !== undefined && !isFiniteInRange(c.opacity, 0, 1)) return "caption clip invalid opacity";
    if (c.lineHeight !== undefined && !isFiniteInRange(c.lineHeight, 0.8, 3)) return "caption clip invalid lineHeight";
    if (c.textTransform !== undefined && !["none", "uppercase", "lowercase", "capitalize"].includes(c.textTransform))
      return "caption clip invalid textTransform";
    if (c.letterSpacingPx !== undefined && !isFiniteInRange(c.letterSpacingPx, -5, 30))
      return "caption clip invalid letterSpacingPx";

    if (c.positionPreset !== undefined && !(c.positionPreset in CAPTION_POSITION_PRESETS))
      return "caption clip invalid positionPreset";
    if (c.safeMarginPct !== undefined && !isFiniteInRange(c.safeMarginPct, 0, 0.2))
      return "caption clip invalid safeMarginPct";

    if (!(c.highlightMode in CAPTION_HIGHLIGHT_MODES)) return "caption clip invalid highlightMode";
    if (c.templateId !== undefined && (typeof c.templateId !== "string" || !isKnownTemplateId(c.templateId)))
      return "caption clip invalid templateId";
    if (c.templateAccent !== undefined && !HEX_COLOR.test(c.templateAccent)) return "caption clip invalid templateAccent";
    if (c.highlightColor !== undefined && !HEX_COLOR.test(c.highlightColor)) return "caption clip invalid highlightColor";
    if (c.activeWordScale !== undefined && !isFiniteInRange(c.activeWordScale, 1, 2))
      return "caption clip invalid activeWordScale";
    if (c.activeWordOpacity !== undefined && !isFiniteInRange(c.activeWordOpacity, 0, 1))
      return "caption clip invalid activeWordOpacity";
    if (c.highlightSpeed !== undefined && !isFiniteInRange(c.highlightSpeed, 0.25, 3))
      return "caption clip invalid highlightSpeed";

    if (c.words !== undefined) {
      if (!Array.isArray(c.words)) return "caption clip invalid words";
      for (const w of c.words) {
        if (
          typeof w !== "object" ||
          typeof w.word !== "string" ||
          !isFiniteNonNeg(w.startMs) ||
          !isFiniteNonNeg(w.endMs) ||
          w.startMs > w.endMs ||
          (w.speaker !== undefined && (typeof w.speaker !== "string" || w.speaker.length > 64))
        )
          return "caption clip invalid word timing";
        const styleErr = validateWordStyle(w.style);
        if (styleErr) return `caption clip ${styleErr}`;
      }
    }

    for (const [field, presets] of [
      ["entrance", TEXT_ENTRANCE_PRESETS],
      ["exit", TEXT_EXIT_PRESETS],
    ] as const) {
      const v = c[field];
      if (v === undefined || v === null) continue;
      if (typeof v !== "object" || !(v.type in presets) || !isFiniteNonNeg(v.duration) || !isFiniteNonNeg(v.delay))
        return `caption clip invalid ${field}`;
    }
    if (c.loop !== undefined && c.loop !== null) {
      const l = c.loop;
      if (typeof l !== "object" || !(l.type in TEXT_LOOP_PRESETS) || !isFiniteInRange(l.speed, 0.1, 5))
        return "caption clip invalid loop";
    }
  }

  if (JSON.stringify(doc).length > MAX_DOC_BYTES) return "doc too large";
  return null;
}
