// How each Auto Edit style LOOKS in the picker's live preview. Nothing here
// is hand-picked: the caption font, case and colours come from the very
// caption template the export burns in (packages/shared captions), and the
// hook title, zoom and look from the Auto Edit recipe (lib/auto-edit/templates)
// — so the preview can't drift from the rendered video.

import { AUTO_EDIT_TEMPLATES, LEGACY_AUTO_EDIT_TEMPLATES, type AutoEditTemplate, type HookStyle, type TransitionStyle } from "@/lib/auto-edit/templates";
import { templatePreview, type TemplatePreview } from "@/lib/auto-edit/previews";
import { resolveCaptionTemplate } from "@clipiro/shared/caption-templates";

export interface StyleLook {
  id: string;
  label: string;
  best: string;
  swatch: string;
  caption: { text: string; font: string; size: number; color: string; bg: string; upper: boolean };
  title: { font: string; color: string };
  /** Punch-in scale the preview zooms to while zooms are on. */
  zoom: number;
  /** A CSS filter approximating the colour look. */
  grade: string;
  /** Trend templates: the trend it copies, what it does, its signature moments. */
  trend: string | null;
  description: string;
  moments: string[];
  /** The animated preview: how the hook lands and what happens between shots. */
  hook: HookStyle;
  hookText: string;
  hookColor: string;
  hookBg: string | null;
  transition: TransitionStyle | "punch" | "none";
  /** The real edited sample (scripts/build-autopilot-previews.ts), when one has been rendered. */
  preview: TemplatePreview | null;
  /** AI credits on top of the edit's own (Behind the Head's cut-out). */
  extraCredits: number;
}

/** The recipe's adjust + filter as a rough CSS filter for the preview. */
function gradeCss(t: AutoEditTemplate): string {
  const a = t.look.adjust;
  const parts = [`brightness(${1 + a.brightness})`, `contrast(${a.contrast})`, `saturate(${a.saturation})`];
  if (a.warmth > 0.1) parts.push(`sepia(${Math.min(0.4, a.warmth)})`);
  return parts.join(" ");
}

/** The hook line the animated card shows (the caption under it shows the recipe's own sample). */
const HOOK_TEXT: Record<HookStyle, string> = {
  plain: "One tip",
  pill: "The 3-step framework",
  freezeSnap: "No excuses",
  behindHead: "Stop",
  textZoom: "read this slowly",
  toggle: "New drop",
  glitchTitle: "GG",
  letterboxTitle: "Chapter one",
};

function lookFor(t: AutoEditTemplate): StyleLook {
  const cap = resolveCaptionTemplate(t.captionTemplateId);
  return {
    id: t.id,
    label: t.label,
    best: t.best,
    swatch: cap.colors.accent,
    caption: {
      text: t.sample,
      font: `'${cap.type.font}', sans-serif`,
      size: Math.round(18 * cap.type.size),
      color: cap.colors.accent,
      bg: cap.colors.box ?? "transparent",
      upper: cap.type.case === "upper",
    },
    title: { font: `'${t.hookTitle.fontFamily}', sans-serif`, color: t.hookTitle.color },
    zoom: t.zoom.scale,
    grade: gradeCss(t),
    trend: t.trend ?? null,
    description: t.description,
    moments: t.moments ?? [],
    hook: t.hookStyle ?? "plain",
    hookText: HOOK_TEXT[t.hookStyle ?? "plain"],
    hookColor: t.hookTitle.color,
    hookBg: t.hookTitle.bgColor,
    transition: t.transitions?.style ?? (t.zoom.perMinute > 0 ? "punch" : "none"),
    preview: templatePreview(t.id),
    extraCredits: t.extraCredits ?? 0,
  };
}

const AUTO: StyleLook = {
  id: "auto",
  label: "Let AI choose",
  best: "Picks after it listens",
  swatch: "var(--fg-muted)",
  caption: { text: "AI picks your style", font: "Geist, system-ui, sans-serif", size: 16, color: "var(--emerald-bright)", bg: "transparent", upper: false },
  title: { font: "Geist, system-ui, sans-serif", color: "var(--fg)" },
  zoom: 1.15,
  grade: "none",
  trend: null,
  description: "Listens to your take first, then picks the style that fits it best.",
  moments: [],
  hook: "plain",
  hookText: "",
  hookColor: "var(--fg)",
  hookBg: null,
  transition: "none",
  preview: null,
  extraCredits: 0,
};

/** The picker: the 10 trend styles, then "Let AI choose". */
export const STYLE_LOOKS: StyleLook[] = [...AUTO_EDIT_TEMPLATES.map(lookFor), AUTO];

/** Styles no longer offered; an older edit made with one still shows its own name. */
const LEGACY_LOOKS: StyleLook[] = LEGACY_AUTO_EDIT_TEMPLATES.map(lookFor);

export function styleLook(id: string | null | undefined): StyleLook {
  return STYLE_LOOKS.find((s) => s.id === id) ?? LEGACY_LOOKS.find((s) => s.id === id) ?? STYLE_LOOKS[0]!;
}
