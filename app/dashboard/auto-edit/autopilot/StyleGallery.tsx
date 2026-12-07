"use client";

import { useState } from "react";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { STYLE_LOOKS, styleLook } from "../styleLooks";
import { StyleThumb } from "./StyleThumb";

/** Every style as a frame of the user's own video, full screen (no side drawers). */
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
                  className={`relative flex w-full flex-col items-center gap-2 rounded-2xl border-2 p-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-transparent hover:bg-surface-2"}`}
                >
                  <StyleThumb look={s} previewUrl={previewUrl} className="w-full max-w-[104px]" />
                  <span className="text-center text-[13px] font-semibold leading-tight text-fg">{s.label}</span>
                  {badge && (
                    <span className={`absolute -top-2 right-1 rounded-full border border-emerald-bright px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide ${badge === "AI PICK" ? "bg-emerald-bright text-canvas" : "bg-surface-2 text-emerald-bright"}`}>{badge}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <aside className="flex min-w-0 flex-[1_1_260px] flex-col items-center gap-4 rounded-3xl border border-line bg-panel p-5 lg:sticky lg:top-4 lg:max-w-[320px]">
          <StyleThumb look={look} previewUrl={previewUrl} className="w-[200px]" />
          <div className="text-center">
            <p className="text-lg font-bold text-fg">{look.label}</p>
            <p className="mt-0.5 text-sm text-fg-muted">Best for {look.best.toLowerCase()}</p>
          </div>
          <Button type="button" size="lg" className="w-full" onClick={() => { onPick(focus); onClose(); }}>Use this style</Button>
        </aside>
      </div>
    </Modal>
  );
}
