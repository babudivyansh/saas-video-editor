// The four things Auto Edit adds, as Home's "Auto-edit footage" tab lists
// them ("Polish video with: Caption · B-roll · Speech cleanup · Headline").
// Shared by that tab, the Coming-soon page and the AI Tools card.

export const AUTO_EDIT_POLISH = ["caption", "broll", "speech", "headline"] as const;
export type AutoEditPolish = (typeof AUTO_EDIT_POLISH)[number];

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className: "h-4 w-4", "aria-hidden": true };

export function PolishIcon({ name }: { name: AutoEditPolish }) {
  switch (name) {
    case "caption":
      return <svg {...svg}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" /></svg>;
    case "broll":
      return <svg {...svg}><rect x="7" y="3" width="14" height="14" rx="2.5" /><path d="M3 7v11a3 3 0 0 0 3 3h11" /><path d="M12 8l4 2-4 2z" /></svg>;
    case "speech":
      return <svg {...svg}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
    case "headline":
      return <svg {...svg}><path d="M5 6V5h14v1M12 5v14M9 19h6" /></svg>;
  }
}

/** The wand on the "Auto-edit footage" tab. */
export function WandIcon({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 20L15 9M13 7l4 4" />
      <path d="M18 3v3M16.5 4.5h3M20 9v2M19 10h2M10 3v2M9 4h2" />
    </svg>
  );
}
