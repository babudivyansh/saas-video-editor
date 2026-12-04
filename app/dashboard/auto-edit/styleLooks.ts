// How each Auto Edit style LOOKS in the picker's live preview. Nothing here
// is hand-picked: the caption font, case and colours come from the very
// caption template the export burns in (packages/shared captions), and the
// hook title, zoom and look from the Auto Edit recipe (lib/auto-edit/templates)
// — so the preview can't drift from the rendered video.

import { AUTO_EDIT_TEMPLATES, type AutoEditTemplate } from "@/lib/auto-edit/templates";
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
}

const BEST: Record<string, string> = {
  "bold-talker": "Tips and opinions",
  "clean-minimal": "Founders and coaches",
  "story-time": "Personal stories",
  listicle: "“5 things you need…”",
  "product-showcase": "Brands and UGC ads",
};
const SAMPLE: Record<string, string> = {
  "bold-talker": "This changed it",
  "clean-minimal": "here is the idea",
  "story-time": "and then it happened",
  listicle: "#3 Sleep early",
  "product-showcase": "try it today",
};

/** The recipe's adjust + filter as a rough CSS filter for the preview. */
function gradeCss(t: AutoEditTemplate): string {
  const a = t.look.adjust;
  const parts = [`brightness(${1 + a.brightness})`, `contrast(${a.contrast})`, `saturate(${a.saturation})`];
  if (a.warmth > 0.1) parts.push(`sepia(${Math.min(0.4, a.warmth)})`);
  return parts.join(" ");
}

function lookFor(t: AutoEditTemplate): StyleLook {
  const cap = resolveCaptionTemplate(t.captionTemplateId);
  return {
    id: t.id,
    label: t.label,
    best: BEST[t.id] ?? t.description,
    swatch: cap.colors.accent,
    caption: {
      text: SAMPLE[t.id] ?? "your words here",
      font: `'${cap.type.font}', sans-serif`,
      size: Math.round(18 * cap.type.size),
      color: cap.colors.accent,
      bg: cap.colors.box ?? "transparent",
      upper: cap.type.case === "upper",
    },
    title: { font: `'${t.hookTitle.fontFamily}', sans-serif`, color: t.hookTitle.color },
    zoom: t.zoom.scale,
    grade: gradeCss(t),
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
};

export const STYLE_LOOKS: StyleLook[] = [...AUTO_EDIT_TEMPLATES.map(lookFor), AUTO];

export function styleLook(id: string | null | undefined): StyleLook {
  return STYLE_LOOKS.find((s) => s.id === id) ?? STYLE_LOOKS[0]!;
}
