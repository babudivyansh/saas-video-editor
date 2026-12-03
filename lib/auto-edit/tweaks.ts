// The result screen's quick tweaks (A+): each one turns the finished edit's
// options into the next run's. Pure, so every mapping is unit-tested.

import { AUTO_EDIT_TEMPLATES, type AutoEditOptions } from "./templates";

export const AUTO_EDIT_TWEAKS = ["more_zooms", "calmer", "bigger_captions", "different_music", "new_broll", "keep_order", "style"] as const;
export type AutoEditTweak = (typeof AUTO_EDIT_TWEAKS)[number];

export interface TweakResult {
  options: AutoEditOptions;
  /** Make fresh B-roll instead of re-using the cutaways already made. */
  newBroll: boolean;
  /** The template the tweak runs with ("style" changes it; the rest keep it). */
  templateId: string;
}

/** Null when the tweak or its template is unknown. */
export function applyTweak(tweak: string, current: AutoEditOptions, currentTemplateId: string, nextTemplateId?: string): TweakResult | null {
  const o: AutoEditOptions = { ...current, layers: { ...current.layers } };
  let newBroll = false;
  let templateId = currentTemplateId;
  switch (tweak) {
    case "more_zooms":
      o.layers.zooms = true;
      o.pace = o.pace === "calm" ? "balanced" : "fast";
      break;
    case "calmer":
      o.pace = o.pace === "fast" ? "balanced" : "calm";
      break;
    case "bigger_captions":
      o.layers.captions = true;
      o.captionScale = Math.min(1.6, Math.round((o.captionScale + 0.25) * 100) / 100);
      break;
    case "different_music":
      o.layers.music = true;
      o.musicSeed = o.musicSeed + 1;
      break;
    case "new_broll":
      o.layers.broll = true;
      newBroll = true;
      break;
    case "keep_order":
      o.layers.hook = false;
      break;
    case "style":
      if (!nextTemplateId || !AUTO_EDIT_TEMPLATES.some((t) => t.id === nextTemplateId)) return null;
      templateId = nextTemplateId;
      break;
    default:
      return null;
  }
  return { options: o, newBroll, templateId };
}
