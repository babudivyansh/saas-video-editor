import { liveHolidayCaptionTemplates } from "@clipiro/shared/caption-templates";
import { CAPTION_FAMILIES, CAPTION_TEMPLATES, resolveCaptionTemplate, templateTierAllowed, type CaptionTemplateSpec } from "@/lib/caption-templates";
import { DEFAULT_TEMPLATE_ID } from "@/lib/captions/legacyStyleIndex";
import { PLAN_NAME, type TierId } from "@/lib/plans/tiers";

// Turns "yellow", "minimal" or "Boardroom" into one of the caption templates.
// The card names the one picked, so a loose match is seen before it's used.

const OFF = /^(off|none|no|no captions?|without( captions?)?|disabled?)$/i;
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !["caption", "captions", "style", "the", "with", "and", "text", "subtitle", "subtitles"].includes(w));
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const familyOf = (t: CaptionTemplateSpec) => CAPTION_FAMILIES.find((f) => f.id === t.family)!;

export type CaptionPick = { id: string | null } | { error: string };

/** `current` can always be kept, even when the plan no longer includes it. */
export function pickCaptions(asked: string, tier: TierId, current?: string | null): CaptionPick {
  if (!asked) return { id: current === undefined ? DEFAULT_TEMPLATE_ID : current };
  if (OFF.test(asked.trim())) return { id: null };

  const allowed = (t: CaptionTemplateSpec) => t.id === current || templateTierAllowed(t.tier, tier);
  const named = [...liveHolidayCaptionTemplates(), ...CAPTION_TEMPLATES].find((t) => squash(t.name) === squash(asked) || t.id === squash(asked));
  if (named) return allowed(named) ? { id: named.id } : { error: `The ${named.name} caption style needs the ${PLAN_NAME[named.tier as TierId]} plan or higher. Offer another style, or open_page billing-plans.` };

  const want = words(asked);
  let best: { t: CaptionTemplateSpec; score: number } | null = null;
  for (const t of CAPTION_TEMPLATES) {
    if (!allowed(t)) continue;
    const name = words(t.name);
    const family = words(familyOf(t).name);
    const about = words(`${t.hint} ${familyOf(t).description}`);
    const score = want.reduce((s, w) => s + (name.includes(w) ? 4 : 0) + (family.includes(w) ? 3 : 0) + (about.includes(w) ? 1 : 0), 0);
    if (score > (best?.score ?? 0)) best = { t, score };
  }
  if (best) return { id: best.t.id };
  const some = CAPTION_TEMPLATES.filter(allowed).slice(0, 8).map((t) => t.name).join(", ");
  return { error: `No caption style matches that. Some they have: ${some}. Ask which, or open_page caption-studio shows them all.` };
}

export const styleName = (id: string | null) => (id ? resolveCaptionTemplate(id).name : "Off");

const COLOURS: Record<string, string> = {
  yellow: "#FFD60A", black: "#000000", red: "#FF3B30", green: "#34C759", lime: "#B8FF3B", blue: "#0A84FF", cyan: "#32D7FF", orange: "#FF9500", pink: "#FF2D95", purple: "#AF52DE", white: "#FFFFFF", gold: "#FFC93C", teal: "#20C9B0",
};
/** A colour by name or as #RRGGBB, or null. */
export function pickColour(asked: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(asked)) return asked.toUpperCase();
  return COLOURS[asked.toLowerCase().trim()] ?? null;
}
