// Auto Edit templates (PRD "AI Auto-Edit", Phase 1). A template is a recipe,
// not a video: it sets the rules the AI plan works within (cut pace, zooms,
// B-roll), the caption look, the hook title, the music bed and the colour
// look. The assembler (assemble.ts) turns plan + recipe into an ordinary
// editor TimelineDoc, so every choice a template makes stays editable.
// Pure data; checked by templates.test.ts.

import type { FilterPreset, FontFamily, TextEntrancePreset, VideoAdjust } from "@/lib/editor/types";
import type { SfxId } from "./sfx";

export type AutoEditTemplateId =
  | "bold-talker"
  | "clean-minimal"
  | "story-time"
  | "listicle"
  | "product-showcase";

export type MusicMood = "energetic" | "calm" | "warm" | "upbeat" | "none";

export interface AutoEditTemplate {
  id: AutoEditTemplateId;
  label: string;
  description: string;
  /** How hard the edit cuts. */
  cut: {
    /** A pause between words longer than this is cut (seconds). */
    maxPauseSec: number;
    /** Air kept either side of a cut so speech never sounds clipped. */
    padSec: number;
    /** Cut "um", "uh" and similar non-words. */
    removeFillers: boolean;
    /** Let the AI cut retakes and false starts. */
    removeRetakes: boolean;
    /** Let the AI move the strongest line to the very start. */
    moveHook: boolean;
  };
  zoom: {
    /** At most this many punch-ins per minute of output. */
    perMinute: number;
    minSpacingSec: number;
    /** Scale while punched in (1 = no zoom). */
    scale: number;
  };
  broll: {
    max: number;
    minSpacingSec: number;
  };
  /** A Clipiro caption template id (packages/shared/src/captions/templates.ts). */
  captionTemplateId: string;
  hookTitle: {
    enabled: boolean;
    maxSec: number;
    fontFamily: FontFamily;
    fontSizePct: number;
    color: string;
    bgColor: string | null;
    y: number;
    entrance: TextEntrancePreset;
  };
  /**
   * Motion graphics (Phase 2): what the planner may add on top of the take.
   * All of it is plain text/image clips animated with keyframes, which the
   * export renders (text entrance presets are preview-only).
   */
  graphics: {
    /** Big pop-up words for numbers and punchlines, at most this many per minute (0 = none). */
    keywordsPerMinute: number;
    /** A numbered card as each list point starts. */
    points: boolean;
    /** A short topic tag near the top, after the hook. */
    topic: boolean;
    /** A call-to-action card over the last seconds. */
    cta: boolean;
    /** A thin bar along the top edge that fills as the video plays. */
    progressBar: boolean;
    fontFamily: FontFamily;
    /** Keyword pops, the bar and card fills. */
    accent: string;
    /** Text on an accent fill. */
    onAccent: string;
  };
  /** Sound effects (Phase 2): which effect plays on each moment, or null for none. */
  sfx: {
    /** As a B-roll cutaway comes in. */
    whoosh: SfxId | null;
    /** As a motion graphic pops on. */
    pop: SfxId | null;
    /** On a punch-in. */
    hit: SfxId | null;
    /** Building into the last big punch-in (the reveal). */
    riser: SfxId | null;
    volume: number;
  };
  music: { mood: MusicMood; volume: number };
  look: { filter: FilterPreset; adjust: VideoAdjust };
  /** One line on the editing voice, given to the planner. */
  plannerStyle: string;
}

export const AUTO_EDIT_TEMPLATES: readonly AutoEditTemplate[] = [
  {
    id: "bold-talker",
    label: "Bold Talker",
    description: "Fast cuts, hard punch-ins and big word-by-word captions. For tips and opinions.",
    cut: { maxPauseSec: 0.35, padSec: 0.08, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 8, minSpacingSec: 3, scale: 1.22 },
    broll: { max: 4, minSpacingSec: 6 },
    captionTemplateId: "slam",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Anton", fontSizePct: 0.055, color: "#ffffff", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 4, points: false, topic: false, cta: true, progressBar: false, fontFamily: "Anton", accent: "#facc15", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: null, riser: null, volume: 0.45 },
    music: { mood: "energetic", volume: 0.18 },
    look: { filter: "punch", adjust: { brightness: 0.02, contrast: 1.12, saturation: 1.15, warmth: 0.05, sharpen: 0.3 } },
    plannerStyle: "High energy. Cut every pause and every wasted word. Punch in on every strong claim, number or punchline.",
  },
  {
    id: "clean-minimal",
    label: "Clean Minimal",
    description: "Only the pauses go. Small captions, a soft neutral look, no gimmicks.",
    cut: { maxPauseSec: 0.7, padSec: 0.15, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 2, minSpacingSec: 8, scale: 1.1 },
    broll: { max: 2, minSpacingSec: 10 },
    captionTemplateId: "clean",
    hookTitle: { enabled: false, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.04, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 0, points: false, topic: true, cta: false, progressBar: false, fontFamily: "Poppins", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-soft", pop: "pop-soft", hit: null, riser: null, volume: 0.3 },
    music: { mood: "calm", volume: 0.12 },
    look: { filter: "none", adjust: { brightness: 0.02, contrast: 1.04, saturation: 1.02, warmth: 0.02 } },
    plannerStyle: "Restrained. Keep the speaker's rhythm; zoom rarely and only on the single most important line.",
  },
  {
    id: "story-time",
    label: "Story Time",
    description: "Keeps pauses for tension, warm film look, gentle zooms on the turns of the story.",
    cut: { maxPauseSec: 1.0, padSec: 0.2, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 4, minSpacingSec: 6, scale: 1.15 },
    broll: { max: 3, minSpacingSec: 8 },
    captionTemplateId: "story",
    hookTitle: { enabled: true, maxSec: 3, fontFamily: "Playfair Display", fontSizePct: 0.045, color: "#fff7e6", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 1, points: false, topic: false, cta: false, progressBar: false, fontFamily: "Playfair Display", accent: "#fde68a", onAccent: "#1c1917" },
    sfx: { whoosh: "whoosh-soft", pop: null, hit: null, riser: "riser-tension", volume: 0.35 },
    music: { mood: "warm", volume: 0.14 },
    look: {
      filter: "golden",
      adjust: { brightness: 0, contrast: 1.06, saturation: 0.95, warmth: 0.25, vignette: 0.25, grade: { shadows: { hue: 200, amount: 0.15 }, highlights: { hue: 35, amount: 0.2 } } },
    },
    plannerStyle: "Narrative. Keep dramatic pauses. Zoom in at the turn and the reveal; never zoom during setup.",
  },
  {
    id: "listicle",
    label: "Listicle / Top 5",
    description: "Fast pace with B-roll for each point. Made for \"5 things you need to know\".",
    cut: { maxPauseSec: 0.4, padSec: 0.1, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 6, minSpacingSec: 4, scale: 1.18 },
    broll: { max: 4, minSpacingSec: 5 },
    captionTemplateId: "boardroom",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#facc15", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 2, points: true, topic: false, cta: true, progressBar: true, fontFamily: "Poppins", accent: "#facc15", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: null, riser: null, volume: 0.45 },
    music: { mood: "upbeat", volume: 0.16 },
    look: { filter: "vivid", adjust: { brightness: 0.02, contrast: 1.08, saturation: 1.1, warmth: 0 } },
    plannerStyle: "Structured. Punch in as each new point starts. Give each point a B-roll that shows it.",
  },
  {
    id: "product-showcase",
    label: "Product Showcase",
    description: "Punchy cuts and product B-roll with a bright, crisp look. For brands and UGC ads.",
    cut: { maxPauseSec: 0.35, padSec: 0.08, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 6, minSpacingSec: 4, scale: 1.2 },
    broll: { max: 4, minSpacingSec: 5 },
    captionTemplateId: "pill",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bgColor: "#00a968", y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 3, points: false, topic: false, cta: true, progressBar: false, fontFamily: "Poppins", accent: "#00a968", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: "hit-bass", riser: null, volume: 0.45 },
    music: { mood: "upbeat", volume: 0.16 },
    look: { filter: "none", adjust: { brightness: 0.04, contrast: 1.1, saturation: 1.12, warmth: 0.05, sharpen: 0.35 } },
    plannerStyle: "Sales. Hook on the problem or the result. B-roll shows the product and the benefit, never abstract ideas.",
  },
];

export const DEFAULT_AUTO_EDIT_TEMPLATE_ID: AutoEditTemplateId = "bold-talker";

export function findAutoEditTemplate(id: string | null | undefined): AutoEditTemplate | null {
  return AUTO_EDIT_TEMPLATES.find((t) => t.id === id) ?? null;
}

export function resolveAutoEditTemplate(id: string | null | undefined): AutoEditTemplate {
  return findAutoEditTemplate(id) ?? findAutoEditTemplate(DEFAULT_AUTO_EDIT_TEMPLATE_ID)!;
}

// ── User options (A+ "Fine-tune" and quick tweaks) ──────────────────────────
// The picker's pace control and layer switches, and the result screen's quick
// tweaks, never edit a template: they adjust a COPY for one run, so the 5
// recipes stay the single source of truth.

export type AutoEditPace = "calm" | "balanced" | "fast";
export const AUTO_EDIT_LAYERS = ["cuts", "hook", "captions", "zooms", "broll", "graphics", "sfx", "music", "colour"] as const;
export type AutoEditLayer = (typeof AUTO_EDIT_LAYERS)[number];

export interface AutoEditOptions {
  pace: AutoEditPace;
  /** false = that layer is left out of the edit. */
  layers: Record<AutoEditLayer, boolean>;
  /** Caption size multiplier over the caption template's own (quick tweak "Bigger captions"). */
  captionScale: number;
  /** Changes which licensed track a mood picks (quick tweak "Different music"). */
  musicSeed: number;
}

export const DEFAULT_AUTO_EDIT_OPTIONS: AutoEditOptions = {
  pace: "balanced",
  layers: { cuts: true, hook: true, captions: true, zooms: true, broll: true, graphics: true, sfx: true, music: true, colour: true },
  captionScale: 1,
  musicSeed: 0,
};

/** Untrusted JSON (the API body, a stored run) → valid options. Unknown keys are dropped. */
export function parseAutoEditOptions(raw: unknown): AutoEditOptions {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const pace: AutoEditPace = o.pace === "calm" || o.pace === "fast" ? o.pace : "balanced";
  const rawLayers = (typeof o.layers === "object" && o.layers !== null ? o.layers : {}) as Record<string, unknown>;
  const layers = { ...DEFAULT_AUTO_EDIT_OPTIONS.layers };
  for (const k of AUTO_EDIT_LAYERS) if (typeof rawLayers[k] === "boolean") layers[k] = rawLayers[k] as boolean;
  const scale = Number(o.captionScale);
  const seed = Number(o.musicSeed);
  return {
    pace,
    layers,
    captionScale: Number.isFinite(scale) ? Math.min(1.6, Math.max(0.6, scale)) : 1,
    musicSeed: Number.isInteger(seed) && seed >= 0 ? Math.min(seed, 1000) : 0,
  };
}

const PACE = {
  calm: { pause: 1.6, pad: 1.5, zoom: 0.5, spacing: 1.5, broll: -1 },
  balanced: { pause: 1, pad: 1, zoom: 1, spacing: 1, broll: 0 },
  fast: { pause: 0.7, pad: 0.75, zoom: 1.5, spacing: 0.75, broll: 0 },
} as const;

/** The template as this run uses it: pace scaled, switched-off layers removed. */
export function applyAutoEditOptions(t: AutoEditTemplate, opts: AutoEditOptions): AutoEditTemplate {
  const p = PACE[opts.pace];
  const L = opts.layers;
  const out: AutoEditTemplate = structuredClone(t);
  out.cut.maxPauseSec = Math.max(0.25, t.cut.maxPauseSec * p.pause);
  out.cut.padSec = t.cut.padSec * p.pad;
  out.zoom.perMinute = t.zoom.perMinute * p.zoom;
  out.zoom.minSpacingSec = t.zoom.minSpacingSec * p.spacing;
  out.graphics.keywordsPerMinute = t.graphics.keywordsPerMinute * p.zoom;
  out.broll.max = Math.max(0, Math.min(4, t.broll.max + p.broll));
  if (!L.cuts) {
    // Only dead air at the very start/end is still trimmed.
    out.cut.maxPauseSec = 1e6;
    out.cut.removeFillers = false;
    out.cut.removeRetakes = false;
  }
  if (!L.hook) {
    out.cut.moveHook = false;
    out.hookTitle.enabled = false;
  }
  if (!L.captions) out.captionTemplateId = "";
  if (!L.zooms) out.zoom.perMinute = 0;
  if (!L.broll) out.broll.max = 0;
  if (!L.graphics) out.graphics = { ...t.graphics, keywordsPerMinute: 0, points: false, topic: false, cta: false, progressBar: false };
  if (!L.sfx) out.sfx = { ...t.sfx, whoosh: null, pop: null, hit: null, riser: null };
  if (!L.music) out.music = { ...t.music, mood: "none" };
  if (!L.colour) out.look = { filter: "none", adjust: { brightness: 0, contrast: 1, saturation: 1, warmth: 0 } };
  return out;
}
