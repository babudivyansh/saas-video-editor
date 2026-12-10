// Autopilot's template previews (trend templates, 2026-12-11). Each template
// card can play a short video of ONE shared sample take edited in that style,
// made by the real pipeline (scripts/build-autopilot-previews.ts writes the
// videos to public/autopilot/previews/ and this manifest). Until a sample take
// has been rendered, the manifest is empty and the cards fall back to the
// animated recipe preview (app/dashboard/auto-edit/autopilot/StylePreview.tsx).
// Client-safe: plain data.

import manifest from "./preview-manifest.json";

export interface TemplatePreview {
  /** The edited sample, with sound (public path). */
  src: string;
  /** A still from just after the hook (public path). */
  poster: string;
  durationSec: number;
  /** The edit's signature moments, output seconds (labels shown as they play). */
  moments: { at: number; label: string }[];
}

interface Manifest {
  generatedAt: string | null;
  sample: string | null;
  /** The raw sample take, cropped to 9:16 (public path), for the Before half. */
  before: string | null;
  templates: Record<string, TemplatePreview>;
}

const M = manifest as Manifest;

export function templatePreview(id: string | null | undefined): TemplatePreview | null {
  return (id && M.templates[id]) || null;
}

export function beforePreview(): string | null {
  return M.before;
}

/** The label to show at output second `t` (the latest moment within 1.6 s), or null. */
export function momentAt(moments: { at: number; label: string }[], t: number): string | null {
  let hit: string | null = null;
  for (const m of moments) if (t >= m.at && t < m.at + 1.6) hit = m.label;
  return hit;
}
