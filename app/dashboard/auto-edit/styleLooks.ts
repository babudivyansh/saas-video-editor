// How each Auto Edit style LOOKS in the picker's live preview. The recipes
// themselves (cut pace, caption template, music, colour) live server-side in
// lib/auto-edit/templates.ts; this is only the preview's sketch of them.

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

export const STYLE_LOOKS: StyleLook[] = [
  { id: "bold-talker", label: "Bold Talker", best: "Tips and opinions", swatch: "#facc15",
    caption: { text: "This changed it", font: "Anton, Impact, sans-serif", size: 26, color: "#facc15", bg: "transparent", upper: true },
    title: { font: "Anton, Impact, sans-serif", color: "#ffffff" }, zoom: 1.22, grade: "contrast(1.12) saturate(1.15)" },
  { id: "clean-minimal", label: "Clean Minimal", best: "Founders and coaches", swatch: "#f5f7f4",
    caption: { text: "here is the idea", font: "Geist, system-ui, sans-serif", size: 16, color: "#ffffff", bg: "transparent", upper: false },
    title: { font: "Geist, system-ui, sans-serif", color: "#ffffff" }, zoom: 1.1, grade: "contrast(1.04)" },
  { id: "story-time", label: "Story Time", best: "Personal stories", swatch: "#f5b544",
    caption: { text: "and then it happened", font: "'Playfair Display', serif", size: 19, color: "#fff7e6", bg: "transparent", upper: false },
    title: { font: "'Playfair Display', serif", color: "#fff7e6" }, zoom: 1.15, grade: "sepia(0.25) saturate(0.95) contrast(1.06)" },
  { id: "listicle", label: "Listicle", best: "“5 things you need…”", swatch: "#4ea8ff",
    caption: { text: "#3 Sleep early", font: "Montserrat, sans-serif", size: 21, color: "#ffffff", bg: "transparent", upper: true },
    title: { font: "Montserrat, sans-serif", color: "#facc15" }, zoom: 1.18, grade: "contrast(1.08) saturate(1.1)" },
  { id: "product-showcase", label: "Product Showcase", best: "Brands and UGC ads", swatch: "#20d68a",
    caption: { text: "try it today", font: "Montserrat, sans-serif", size: 17, color: "#071006", bg: "#20d68a", upper: false },
    title: { font: "Montserrat, sans-serif", color: "#ffffff" }, zoom: 1.2, grade: "brightness(1.04) contrast(1.1) saturate(1.12)" },
  { id: "auto", label: "Let AI choose", best: "Picks after it listens", swatch: "#9aa49f",
    caption: { text: "AI picks your style", font: "Geist, system-ui, sans-serif", size: 16, color: "#20d68a", bg: "transparent", upper: false },
    title: { font: "Geist, system-ui, sans-serif", color: "#ffffff" }, zoom: 1.15, grade: "none" },
];

export function styleLook(id: string | null | undefined): StyleLook {
  return STYLE_LOOKS.find((s) => s.id === id) ?? STYLE_LOOKS[0]!;
}
