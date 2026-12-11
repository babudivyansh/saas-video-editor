"use client";

import { useState } from "react";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { beforePreview, momentAt } from "@/lib/auto-edit/previews";
import type { StyleLook } from "../styleLooks";
import { StyleThumb } from "./StyleThumb";

/**
 * One style, full screen (no side drawers). With a rendered sample
 * (scripts/build-autopilot-previews.ts): the edit with sound, Before/After,
 * and each signature moment labelled as it plays. Without one yet: the
 * animated sketch of the recipe on the user's own frame, and its moments.
 * The opener keys it by style and open state, so each opening starts fresh.
 */
export function StylePreviewModal({ open, onClose, look, previewUrl, onUse }: {
  open: boolean;
  onClose: () => void;
  look: StyleLook;
  previewUrl: string | null;
  onUse: () => void;
}) {
  const [view, setView] = useState<"after" | "before">("after");
  const [t, setT] = useState(0);
  const before = beforePreview();
  const real = look.preview;
  const label = real && view === "after" ? momentAt(real.moments, t) : null;
  return (
    <Modal open={open} onClose={onClose} variant="fullscreen" title={look.label}>
      <div className="mx-auto flex max-w-3xl flex-wrap items-start justify-center gap-6">
        <div className="relative flex flex-col items-center gap-3">
          {real ? (
            <>
              <div className="relative aspect-[9/16] w-[min(320px,80vw)] overflow-hidden rounded-2xl border border-line-strong bg-canvas">
                <video
                  key={view}
                  src={view === "before" && before ? before : real.src}
                  poster={view === "after" ? real.poster : undefined}
                  autoPlay
                  loop
                  playsInline
                  controls
                  onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                  className="h-full w-full object-cover"
                />
                {label && (
                  <span role="status" aria-live="polite" className="pointer-events-none absolute left-3 top-3 rounded-full bg-emerald-bright px-2.5 py-1 text-xs font-bold text-canvas">{label}</span>
                )}
              </div>
              {before && (
                <div role="group" aria-label="Before or after" className="flex rounded-full border border-line bg-surface-2 p-1">
                  {(["before", "after"] as const).map((v) => (
                    <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-full px-4 py-1.5 text-sm font-semibold capitalize outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${view === v ? "bg-emerald-bright text-canvas" : "text-fg-muted hover:text-fg"}`}>{v}</button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <StyleThumb look={look} previewUrl={previewUrl} play className="w-[min(300px,75vw)]" />
              <p className="max-w-[300px] text-center text-xs text-fg-subtle">A sketch of this style on your own video. When the edit runs, a quick draft of the real thing plays before the full render.</p>
            </>
          )}
        </div>
        <div className="flex min-w-0 max-w-sm flex-1 flex-col gap-4">
          {look.trend && <p className="text-xs font-semibold uppercase tracking-wide text-emerald-bright">Copies: {look.trend}</p>}
          <p className="text-base leading-relaxed text-fg">{look.description}</p>
          {look.moments.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-fg">What it does to your video</h3>
              <ol className="mt-2 flex flex-col gap-1.5">
                {look.moments.map((m, i) => (
                  <li key={m} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${label === m ? "border-emerald-bright bg-tint-emerald text-fg" : "border-line bg-panel text-fg-muted"}`}>
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-3 text-[11px] font-bold text-fg">{i + 1}</span>{m}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className="text-sm text-fg-muted">Best for {look.best.toLowerCase()}.{look.extraCredits > 0 ? ` Uses ${look.extraCredits} extra credits for the speaker cut-out.` : ""}</p>
          <Button type="button" size="lg" onClick={onUse}>Use {look.label}</Button>
        </div>
      </div>
    </Modal>
  );
}
