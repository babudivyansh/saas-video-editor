// Auto Edit — drawn shapes for on-screen callouts and template extras, as
// SVG rendered to transparent PNGs (sharp). Each becomes an ordinary image
// asset in the user's library, placed and animated by the assembler like any
// other image clip, so it opens and moves in the editor.
//
//   ring       — a hand-drawn-looking circle around a thing on screen (Tutorial)
//   arrow      — a chunky arrow, pointing right; rotated by the clip
//   lightLeak  — a soft warm glow from one edge (Aesthetic / Soft)
//   wipeEdge   — a thin bright bar that sweeps across for the Before/After wipe
//   lowerBar   — the accent bar behind a lower-third name

const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : "#FFD400");

export function ringSvg(color: string): string {
  // Slightly open, slightly tilted ellipse: reads as drawn by hand, not a UI ring.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
<path d="M 470 92 C 560 150 560 290 400 340 C 250 385 70 340 48 230 C 28 130 170 52 330 50 C 400 49 450 64 482 84"
 fill="none" stroke="${hex(color)}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export function arrowSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">
<path d="M 20 100 L 290 100" stroke="${hex(color)}" stroke-width="34" stroke-linecap="round"/>
<path d="M 240 40 L 360 100 L 240 160 Z" fill="${hex(color)}" stroke="${hex(color)}" stroke-width="14" stroke-linejoin="round"/></svg>`;
}

export function lightLeakSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><radialGradient id="g" cx="0" cy="0.3" r="0.9">
<stop offset="0" stop-color="#FFB27A" stop-opacity="0.85"/>
<stop offset="0.35" stop-color="#FF7AA8" stop-opacity="0.35"/>
<stop offset="1" stop-color="#FF7AA8" stop-opacity="0"/></radialGradient></defs>
<rect width="1080" height="1920" fill="url(#g)"/></svg>`;
}

export function wipeEdgeSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="1920" viewBox="0 0 40 1920">
<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<rect width="40" height="1920" fill="url(#g)"/></svg>`;
}

export function lowerBarSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200" viewBox="0 0 900 200">
<rect x="0" y="0" width="900" height="200" rx="28" fill="#0B0F0D" fill-opacity="0.82"/>
<rect x="0" y="0" width="16" height="200" rx="8" fill="${hex(color)}"/></svg>`;
}

/** Renders an SVG to a PNG file. */
export async function renderSvgPng(svg: string, outPath: string): Promise<void> {
  const sharp = (await import("sharp")).default;
  await sharp(Buffer.from(svg)).png().toFile(outPath);
}
