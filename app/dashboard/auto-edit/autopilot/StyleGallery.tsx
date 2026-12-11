"use client";

import { useState } from "react";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { STYLE_LOOKS, styleLook } from "../styleLooks";
import { StyleThumb } from "./StyleThumb";
import { StylePreviewModal } from "./StylePreviewModal";

/**
 * Every style, full screen (no side drawers). Each tile plays its style when
 * hovered or focused; the chosen one plays large beside the grid with the
 * trend it copies and its signature moments, and opens a full preview.
 */
export function StyleGallery({ open, onClose, value, onPick, suggestedId, topReach, previewUrl }: {
  open: boolean;
  onClose: () => void;
  value: string;
  onPick: (id: string) => void;
  suggestedId: string | null;
  topReach: string[];
  previewUrl: string | null;
}) {
  const [focus, setFocus] = useState(value);
  const [hover, setHover] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const look = styleLook(focus);
  return (
    <Modal open={open} onClose={onClose} variant="fullscreen" title="Pick a style">
      <div className="flex flex-wrap items-start gap-6">
        <ul className="grid min-w-0 flex-[999_1_560px] grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
          {STYLE_LOOKS.map((s) => {
            const on = s.id === focus;
            const badge = s.id === suggestedId ? "AI PICK" : topReach.includes(s.id) ? "TOP REACH" : null;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFocus(s.id)}
                  onDoubleClick={() => { onPick(s.id); onClose(); }}
                  onMouseEnter={() => setHover(s.id)}
                  onMouseLeave={() => setHover((h) => (h === s.id ? null : h))}
                  onFocus={() => setHover(s.id)}
                  onBlur={() => setHover((h) => (h === s.id ? null : h))}
                  className={`relative flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 p-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-transparent hover:bg-surface-2"}`}
                >
                  <StyleThumb look={s} previewUrl={previewUrl} play={hover === s.id} className="w-full max-w-[104px]" />
                  <span className="text-center text-[13px] font-semibold leading-tight text-fg">{s.label}</span>
                  {s.trend && <span className="line-clamp-1 text-center text-[11px] leading-tight text-fg-subtle">{s.trend}</span>}
                  {badge && (
                    <span className={`absolute -top-2 right-1 rounded-full border border-emerald-bright px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide ${badge === "AI PICK" ? "bg-emerald-bright text-canvas" : "bg-surface-2 text-emerald-bright"}`}>{badge}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <aside className="flex min-w-0 flex-[1_1_260px] flex-col items-center gap-4 rounded-3xl border border-line bg-panel p-5 lg:sticky lg:top-4 lg:max-w-[340px]">
          <StyleThumb look={look} previewUrl={previewUrl} play className="w-[200px]" />
          <div className="text-center">
            <p className="text-lg font-bold text-fg">{look.label}</p>
            {look.trend && <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-emerald-bright">{look.trend}</p>}
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{look.description}</p>
          </div>
          {look.moments.length > 0 && (
            <ul aria-label="What this style does" className="flex flex-wrap justify-center gap-1.5">
              {look.moments.map((m) => <li key={m} className="rounded-full border border-line-strong bg-surface-2 px-2.5 py-1 text-xs text-fg">{m}</li>)}
            </ul>
          )}
          {look.extraCredits > 0 && <p className="text-xs text-fg-subtle">+{look.extraCredits} credits for the speaker cut-out</p>}
          <div className="flex w-full flex-col gap-2">
            <Button type="button" size="lg" className="w-full" onClick={() => { onPick(focus); onClose(); }}>Use this style</Button>
            {look.id !== "auto" && <Button type="button" variant="secondary" className="w-full" onClick={() => setWatching(true)}>Watch preview</Button>}
          </div>
        </aside>
      </div>
      <StylePreviewModal key={`${look.id}-${watching}`} open={watching} onClose={() => setWatching(false)} look={look} previewUrl={previewUrl} onUse={() => { setWatching(false); onPick(focus); onClose(); }} />
    </Modal>
  );
}
