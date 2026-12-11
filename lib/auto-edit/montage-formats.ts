// Autopilot "Trend montage" formats (trend templates, Release 3,
// 2026-12-11). Client-safe data: the picker lists these, the route parses a
// request against them, and montage.ts assembles the edit. See montage.ts.

import type { FilterPreset, FontFamily, VideoAdjust } from "@/lib/editor/types";
import type { SfxKind } from "./sfx";
import type { MusicMood, TransitionStyle } from "./templates";

export type MontageFormatId = "year-recap" | "then-now" | "transformation" | "look-transition" | "timestamps";
export type MontageLabels = "months" | "thenNow" | "beforeAfter" | "timestamps" | "none";

export interface MontageFormat {
  id: MontageFormatId;
  label: string;
  /** The trend it copies. */
  trend: string;
  description: string;
  best: string;
  minItems: number;
  maxItems: number;
  /** The opening clip holds this long, under the hook line. */
  openerSec: number;
  /** Every later clip gets about this long (snapped to the beat). */
  slotSec: number;
  transition: TransitionStyle;
  /** The hook line when the user doesn't write one. */
  hookTitle: string;
  /** What each clip is labelled with (the user's own labels win). */
  labels: MontageLabels;
  music: Exclude<MusicMood, "none">;
  look: { filter: FilterPreset; adjust: VideoAdjust };
  font: FontFamily;
  accent: string;
  sfx: { transition: SfxKind | null; hit: SfxKind | null };
  /** Effect ids per kind (sfx.ts), for the job to copy in. */
  sfxIds: { whoosh: string | null; hit: string | null };
  moments: string[];
}

export const MONTAGE_FORMATS: readonly MontageFormat[] = [
  {
    id: "year-recap",
    label: "Year Recap",
    trend: "“I feel like I haven’t done much this year”",
    description: "Opens on the line, then proves it wrong: quick month-labelled clips, a flash on every beat.",
    best: "Year-end recaps and milestones",
    minItems: 4,
    maxItems: 20,
    openerSec: 3,
    slotSec: 1,
    transition: "flash",
    hookTitle: "I feel like I haven't done much this year…",
    labels: "months",
    music: "energetic",
    look: { filter: "punch", adjust: { brightness: 0.02, contrast: 1.1, saturation: 1.12, warmth: 0.03 } },
    font: "Anton",
    accent: "#facc15",
    sfx: { transition: "hit", hit: "hit" },
    sfxIds: { whoosh: null, hit: "flash-impact" },
    moments: ["Text hook", "Month labels", "Flash on the beat"],
  },
  {
    id: "then-now",
    label: "Then vs Now",
    trend: "Then vs now glow-up",
    description: "Your old clips or photos, then a white flash snaps to who you are now.",
    best: "Glow-ups, origin stories, progress",
    minItems: 2,
    maxItems: 12,
    openerSec: 2.5,
    slotSec: 1.6,
    transition: "zoom",
    hookTitle: "The sun is the same",
    labels: "thenNow",
    music: "warm",
    look: { filter: "golden", adjust: { brightness: 0.02, contrast: 1.05, saturation: 1.02, warmth: 0.12 } },
    font: "Playfair Display",
    accent: "#fde68a",
    sfx: { transition: "whoosh", hit: "hit" },
    sfxIds: { whoosh: "whoosh-soft", hit: "flash-impact" },
    moments: ["THEN", "Flash to NOW", "Zoom cuts"],
  },
  {
    id: "transformation",
    label: "Transformation Snap",
    trend: "Before → snap → after",
    description: "The before, a snap with a hit, then the after. Made for makeovers, rooms, edits and results.",
    best: "Makeovers, before and after, results",
    minItems: 2,
    maxItems: 6,
    openerSec: 2,
    slotSec: 1.8,
    transition: "flash",
    hookTitle: "Wait for it…",
    labels: "beforeAfter",
    music: "hype",
    look: { filter: "vivid", adjust: { brightness: 0.02, contrast: 1.1, saturation: 1.12, warmth: 0 } },
    font: "Anton",
    accent: "#22c55e",
    sfx: { transition: "hit", hit: "hit" },
    sfxIds: { whoosh: null, hit: "hit-bass" },
    moments: ["Before", "The snap", "After"],
  },
  {
    id: "look-transition",
    label: "Look Transition",
    trend: "Outfit / look transition",
    description: "One look per beat, each cut punched in on the music. Film from the same spot for the cleanest swap.",
    best: "Outfits, hair, makeup, products",
    minItems: 3,
    maxItems: 20,
    openerSec: 1.5,
    slotSec: 0.8,
    transition: "zoom",
    hookTitle: "Every look, one beat",
    labels: "none",
    music: "upbeat",
    look: { filter: "vivid", adjust: { brightness: 0.03, contrast: 1.08, saturation: 1.1, warmth: 0.02 } },
    font: "Poppins",
    accent: "#ffffff",
    sfx: { transition: "whoosh", hit: null },
    sfxIds: { whoosh: "whoosh-fast", hit: null },
    moments: ["Cut on every beat", "Zoom punch"],
  },
  {
    id: "timestamps",
    label: "Timestamps Vlog",
    trend: "Day-in-the-life timestamps",
    description: "Each clip gets a time stamp, joined by swipe transitions. No voiceover needed.",
    best: "Day in the life, routines, behind the scenes",
    minItems: 3,
    maxItems: 15,
    openerSec: 2,
    slotSec: 1.8,
    transition: "slide",
    hookTitle: "A day in my life",
    labels: "timestamps",
    music: "calm",
    look: { filter: "none", adjust: { brightness: 0.03, contrast: 1.04, saturation: 1.04, warmth: 0.04 } },
    font: "Poppins",
    accent: "#ffffff",
    sfx: { transition: "whoosh", hit: null },
    sfxIds: { whoosh: "whoosh-soft", hit: null },
    moments: ["Time stamps", "Swipe transitions"],
  },
];

export function findMontageFormat(id: string | null | undefined): MontageFormat | null {
  return MONTAGE_FORMATS.find((f) => f.id === id) ?? null;
}

/** The template id a montage project carries ("montage:year-recap"). */
export const montageTemplateId = (id: MontageFormatId) => `montage:${id}`;
export function montageFormatOf(templateId: string | null | undefined): MontageFormat | null {
  return templateId?.startsWith("montage:") ? findMontageFormat(templateId.slice(8)) : null;
}

/** A montage runs at most this long; extra clips are left out. */
export const MONTAGE_MAX_SEC = 60;
/** Photos become still clips this long (the assembler takes what it needs). */
export const MONTAGE_STILL_SEC = 3;
/** Labels and the hook line are short on screen. */
export const MONTAGE_LABEL_MAX = 24;
export const MONTAGE_TITLE_MAX = 80;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The label a format gives clip i of n when the user didn't write one. */
export function defaultMontageLabel(f: MontageFormat, i: number, n: number): string | null {
  switch (f.labels) {
    case "months":
      return MONTHS[Math.min(11, Math.floor((i * 12) / Math.max(1, n)))]!;
    case "thenNow":
      return i < Math.ceil(n / 2) ? "THEN" : "NOW";
    case "beforeAfter":
      return i < Math.ceil(n / 2) ? "BEFORE" : "AFTER";
    case "timestamps": {
      // 7:00 AM, then about every 90 minutes.
      const mins = 7 * 60 + Math.round((i * 15 * 60) / Math.max(1, n) / 15) * 15;
      const h = Math.floor(mins / 60) % 24;
      const m = mins % 60;
      return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
    }
    default:
      return null;
  }
}

// ── Starting a montage (shared by the route and its test) ──────────────────

/** A montage costs AI credits only (no transcript, no planner, no B-roll) plus Clip Minutes for the output. */
export const MONTAGE_CREDITS = 2;

/**
 * The label clip i of n gets when the user writes none. The opener (i = 0)
 * carries the hook line, so months and times count from the first labelled
 * clip; then/now and before/after follow the clip's place around the switch.
 */
export function montageClipLabel(f: MontageFormat, i: number, n: number): string | null {
  if (i === 0) return null;
  const sequence = f.labels === "months" || f.labels === "timestamps";
  return defaultMontageLabel(f, sequence ? i - 1 : i, sequence ? n - 1 : n);
}

/** About how long the montage will run: the opener, then a slot per clip, capped. */
export function estimateMontageSec(format: MontageFormat, clips: number): number {
  return Math.min(MONTAGE_MAX_SEC, format.openerSec + Math.max(0, clips - 1) * format.slotSec);
}

/** Untrusted request body → a montage request, or the user-facing reason it isn't one. */
export function parseMontageRequest(raw: unknown): { format: MontageFormat; assetIds: string[]; labels: (string | null)[]; title: string | null } | string {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const format = findMontageFormat(typeof o.format === "string" ? o.format : null);
  if (!format) return "Pick a montage format";
  const ids = Array.isArray(o.assetIds) ? o.assetIds.filter((x): x is string => typeof x === "string" && /^[\w-]{6,64}$/.test(x)) : [];
  const assetIds = [...new Set(ids)];
  if (assetIds.length < format.minItems) return `${format.label} needs at least ${format.minItems} clips or photos`;
  if (assetIds.length > format.maxItems) return `${format.label} takes up to ${format.maxItems} clips or photos`;
  const rawLabels = Array.isArray(o.labels) ? o.labels : [];
  const labels = assetIds.map((_, i) => {
    const l = rawLabels[i];
    return typeof l === "string" && l.trim() ? l.trim().slice(0, MONTAGE_LABEL_MAX) : null;
  });
  const title = typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, MONTAGE_TITLE_MAX) : null;
  return { format, assetIds, labels, title };
}
