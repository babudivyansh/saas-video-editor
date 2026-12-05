// Auto Edit — admin template tuning without a deploy (PRD: "templates are
// JSON recipes… the admin can tune them from data"). One Config row holds,
// per template id, a small set of numeric knobs over the recipe in
// templates.ts. Every value is clamped to a safe range here; unknown keys and
// templates are dropped, so a bad row can never break an edit.

import type { AutoEditTemplate } from "./templates";

export const TEMPLATE_OVERRIDES_KEY = "auto-edit-template-overrides";

/** The knobs an admin may turn, with their safe ranges. */
export const TUNABLE = {
  zoomPerMinute: { label: "Punch-ins per minute", min: 0, max: 20, step: 1 },
  zoomScale: { label: "Punch-in strength", min: 1, max: 1.5, step: 0.01 },
  brollMax: { label: "Max B-roll inserts", min: 0, max: 10, step: 1 },
  keywordsPerMinute: { label: "Keyword pops per minute", min: 0, max: 12, step: 1 },
  emojiPerMinute: { label: "Emoji pops per minute", min: 0, max: 12, step: 1 },
  musicVolume: { label: "Music volume", min: 0, max: 0.6, step: 0.01 },
  sfxVolume: { label: "Sound effect volume", min: 0, max: 1, step: 0.05 },
} as const;
export type TunableKey = keyof typeof TUNABLE;
export type TemplateOverride = Partial<Record<TunableKey, number>>;
export type TemplateOverrides = Record<string, TemplateOverride>;

const clampStep = (v: number, k: TunableKey) => {
  const { min, max, step } = TUNABLE[k];
  const c = Math.min(max, Math.max(min, v));
  return Math.round(c / step) * step;
};

/** Cleans a stored or submitted overrides object against the known template ids. */
export function sanitizeOverrides(raw: unknown, templateIds: readonly string[]): TemplateOverrides {
  const out: TemplateOverrides = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, o] of Object.entries(raw as Record<string, unknown>)) {
    if (!templateIds.includes(id) || !o || typeof o !== "object" || Array.isArray(o)) continue;
    const clean: TemplateOverride = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (!(k in TUNABLE) || typeof v !== "number" || !Number.isFinite(v)) continue;
      clean[k as TunableKey] = Number(clampStep(v, k as TunableKey).toFixed(4));
    }
    if (Object.keys(clean).length) out[id] = clean;
  }
  return out;
}

/** The template's value for each knob (what an override replaces). */
export function tunableValues(t: AutoEditTemplate): Record<TunableKey, number> {
  return {
    zoomPerMinute: t.zoom.perMinute,
    zoomScale: t.zoom.scale,
    brollMax: t.broll.max,
    keywordsPerMinute: t.graphics.keywordsPerMinute,
    emojiPerMinute: t.graphics.emojiPerMinute ?? 0,
    musicVolume: t.music.volume,
    sfxVolume: t.sfx.volume,
  };
}

/** The recipe with an admin's overrides applied (a new object; the built-in stays as it is). */
export function applyTemplateOverride(t: AutoEditTemplate, o: TemplateOverride | undefined): AutoEditTemplate {
  if (!o || Object.keys(o).length === 0) return t;
  const out = structuredClone(t) as AutoEditTemplate;
  if (o.zoomPerMinute !== undefined) out.zoom.perMinute = o.zoomPerMinute;
  if (o.zoomScale !== undefined) out.zoom.scale = o.zoomScale;
  if (o.brollMax !== undefined) out.broll.max = o.brollMax;
  if (o.keywordsPerMinute !== undefined) out.graphics.keywordsPerMinute = o.keywordsPerMinute;
  if (o.emojiPerMinute !== undefined) out.graphics.emojiPerMinute = o.emojiPerMinute;
  if (o.musicVolume !== undefined) out.music.volume = o.musicVolume;
  if (o.sfxVolume !== undefined) out.sfx.volume = o.sfxVolume;
  return out;
}
