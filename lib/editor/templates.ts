// Project templates (editor Phase 8): starting layouts on the empty-project
// screen. A template sets the shape and project settings and lays out the
// text a format needs (hook, lower third, list numbers, end card) with
// placeholder copy to overwrite; the user then drops their video in. Pure,
// so each template's document is checked by validateDoc in the tests.

import type { Aspect, TextClip, TimelineDoc } from "./types";
import { DEFAULT_DOC } from "./types";

type TextSpec = Pick<TextClip, "text" | "timelineStart" | "duration" | "y"> & Partial<Pick<TextClip, "fontSizePct" | "color" | "bgColor" | "fontFamily" | "bold" | "entrance">>;

export interface ProjectTemplate {
  id: string;
  label: string;
  description: string;
  aspect: Exclude<Aspect, "original">;
  background?: string;
  normalizeAudio?: boolean;
  texts: TextSpec[];
}

const pop = { type: "pop", duration: 0.4, delay: 0 } as const;

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "hook-captions",
    label: "Talking head + hook",
    description: "A bold hook for the first 3 seconds. Add your video, then Captions → Generate.",
    aspect: "9:16",
    normalizeAudio: true,
    texts: [{ text: "Stop scrolling — this changes everything", timelineStart: 0, duration: 3, y: 0.18, fontSizePct: 0.055, entrance: pop }],
  },
  {
    id: "podcast",
    label: "Podcast clip",
    description: "Episode title on top and a guest lower third, on a dark canvas.",
    aspect: "9:16",
    background: "#0b0f14",
    normalizeAudio: true,
    texts: [
      { text: "EPISODE TITLE", timelineStart: 0, duration: 10, y: 0.1, fontSizePct: 0.04, fontFamily: "Bebas Neue" },
      { text: "Guest name · What they do", timelineStart: 0.5, duration: 4, y: 0.74, fontSizePct: 0.03, bgColor: "#000000", bold: false },
    ],
  },
  {
    id: "top-3",
    label: "Top 3 list",
    description: "A title, then #1, #2 and #3 on screen as you cut between your shots.",
    aspect: "9:16",
    texts: [
      { text: "Top 3 things you need to know", timelineStart: 0, duration: 2, y: 0.2, fontSizePct: 0.05, entrance: pop },
      { text: "#3", timelineStart: 2, duration: 3, y: 0.14, fontSizePct: 0.08, color: "#facc15", entrance: pop },
      { text: "#2", timelineStart: 5, duration: 3, y: 0.14, fontSizePct: 0.08, color: "#facc15", entrance: pop },
      { text: "#1", timelineStart: 8, duration: 3, y: 0.14, fontSizePct: 0.08, color: "#facc15", entrance: pop },
    ],
  },
  {
    id: "youtube-intro",
    label: "YouTube video",
    description: "Landscape, a title card to open and a subscribe reminder at the end.",
    aspect: "16:9",
    normalizeAudio: true,
    texts: [
      { text: "Your video title", timelineStart: 0, duration: 3, y: 0.5, fontSizePct: 0.07, entrance: pop },
      { text: "Subscribe for more", timelineStart: 7, duration: 3, y: 0.85, fontSizePct: 0.045, bgColor: "#dc2626" },
    ],
  },
];

/** The starting document for a template. */
export function templateDoc(t: ProjectTemplate, newId: () => string): TimelineDoc {
  const doc: TimelineDoc = structuredClone(DEFAULT_DOC);
  doc.aspect = t.aspect;
  if (t.background) doc.background = t.background;
  if (t.normalizeAudio) doc.normalizeAudio = true;
  doc.tracks.text = t.texts.map((s) => ({
    type: "text",
    id: newId(),
    timelineStart: s.timelineStart,
    duration: s.duration,
    text: s.text,
    fontFamily: s.fontFamily ?? "Montserrat",
    fontSizePct: s.fontSizePct ?? 0.05,
    color: s.color ?? "#ffffff",
    bold: s.bold ?? true,
    align: "center",
    x: 0.5,
    y: s.y,
    bgColor: s.bgColor ?? null,
    strokeColor: s.bgColor ? undefined : "#000000",
    strokeWidthPct: s.bgColor ? undefined : 0.004,
    ...(s.entrance ? { entrance: s.entrance } : {}),
  }));
  return doc;
}
