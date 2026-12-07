import type { ReactNode } from "react";
import { Switch } from "@/app/components/ui/Switch";
import { AUTO_EDIT_LAYERS, type AutoEditLayer, type AutoEditOptions } from "@/lib/auto-edit/templates";
import type { StyleLook } from "../styleLooks";
import { Icon, type IconName } from "./icons";

const ROWS: Record<AutoEditLayer, { label: string; icon: IconName }> = {
  cuts: { label: "Remove pauses", icon: "cuts" },
  hook: { label: "Hook first", icon: "hook" },
  captions: { label: "Captions", icon: "captions" },
  zooms: { label: "Zooms", icon: "zooms" },
  broll: { label: "AI B-roll", icon: "broll" },
  graphics: { label: "Motion graphics", icon: "graphics" },
  sfx: { label: "Sound effects", icon: "sfx" },
  music: { label: "Music", icon: "music" },
  colour: { label: "Colour grade", icon: "colour" },
};

const ZOOMS_BY_PACE = { calm: 4, balanced: 7, fast: 11 } as const;

/** What each step will look like: a small picture instead of a sentence. */
function Visual({ layer, options, look, ownBroll }: { layer: AutoEditLayer; options: AutoEditOptions; look: StyleLook; ownBroll: number }): ReactNode {
  const note = (t: string) => <span className="truncate text-[13px] text-fg-muted">{t}</span>;
  switch (layer) {
    case "cuts": return note("Silences, “um”s and retakes");
    case "hook": return note("Your strongest line opens the video");
    case "captions":
      return (
        <span className="truncate rounded px-1.5 text-[15px] font-extrabold leading-tight" style={{ fontFamily: look.caption.font, color: look.caption.color, background: look.caption.bg, textTransform: look.caption.upper ? "uppercase" : "none" }}>
          {look.caption.text}
        </span>
      );
    case "zooms":
      return <span aria-hidden className="flex items-center gap-2">{Array.from({ length: ZOOMS_BY_PACE[options.pace] }, (_, i) => <span key={i} className="h-2 w-2 rotate-45 rounded-[2px] bg-emerald-bright" />)}</span>;
    case "broll":
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          {[0, 1, 2, 3].map((i) => <span key={i} aria-hidden className="h-6 w-9 shrink-0 rounded-md border border-info/60 bg-gradient-to-br from-surface-3 to-canvas" />)}
          {ownBroll > 0 && note(`${ownBroll} of yours first`)}
        </span>
      );
    case "graphics": return note("Keyword pops and a lower third");
    case "sfx": return note("Whooshes on cuts, pops on keywords");
    case "music":
      return <span aria-hidden className="flex h-6 items-center gap-0.5">{Array.from({ length: 30 }, (_, i) => <span key={i} className="w-[3px] rounded-sm bg-warning/75" style={{ height: `${25 + Math.abs(Math.sin(i * 0.9)) * 75}%` }} />)}</span>;
    case "colour":
      return (
        <span aria-hidden className="flex items-center gap-1.5">
          <span className="h-5 w-11 rounded-md bg-gradient-to-r from-surface-3 to-fg-subtle" />
          <Icon name="render" className="h-3 w-3 text-fg-subtle" />
          <span className="h-5 w-11 rounded-md bg-gradient-to-r from-surface-3 to-fg-subtle" style={{ filter: look.grade }} />
        </span>
      );
  }
}

/** The plan: every AI step in order, each with a picture of what it does and a switch to skip it. */
export function PlanRows({ options, look, ownBroll, onToggle }: { options: AutoEditOptions; look: StyleLook; ownBroll: number; onToggle: (l: AutoEditLayer) => void }) {
  return (
    <ul>
      {AUTO_EDIT_LAYERS.map((l) => {
        const on = options.layers[l];
        const row = ROWS[l];
        return (
          <li key={l} className={`flex min-h-[52px] items-center gap-3 border-t border-line px-1 transition-opacity ${on ? "" : "opacity-50"}`}>
            <span className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] ${on ? "bg-tint-emerald text-emerald-bright" : "bg-surface-3 text-fg-subtle"}`}><Icon name={row.icon} className="h-[18px] w-[18px]" /></span>
            <span className="w-[120px] shrink-0 text-sm font-medium text-fg">{row.label}</span>
            <span className="flex min-w-0 flex-1 items-center overflow-hidden">{on ? <Visual layer={l} options={options} look={look} ownBroll={ownBroll} /> : <span className="text-[13px] text-fg-subtle">Skipped</span>}</span>
            <span className="shrink-0"><Switch label={row.label} checked={on} onChange={() => onToggle(l)} /></span>
          </li>
        );
      })}
    </ul>
  );
}
