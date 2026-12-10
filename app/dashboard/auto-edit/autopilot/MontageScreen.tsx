"use client";

import { Button } from "@/app/components/ui/Button";
import type { PickerAsset } from "@/app/components/assets/assetPickerData";
import {
  estimateMontageSec, montageClipLabel, MONTAGE_CREDITS, MONTAGE_FORMATS, MONTAGE_LABEL_MAX, MONTAGE_TITLE_MAX,
  type MontageFormat, type MontageFormatId,
} from "@/lib/auto-edit/montage-formats";
import { Icon } from "./icons";

export interface MontageClip {
  asset: PickerAsset;
  label: string;
}

/**
 * Trend montage (Release 3): pick a format, add 2-20 clips or photos in
 * order, label them if you like, and Autopilot cuts them to the beat.
 */
export function MontageScreen({ formatId, onFormat, clips, onClips, title, onTitle, onAdd, onStart, starting, error }: {
  formatId: MontageFormatId;
  onFormat: (id: MontageFormatId) => void;
  clips: MontageClip[];
  onClips: (next: MontageClip[]) => void;
  title: string;
  onTitle: (t: string) => void;
  onAdd: () => void;
  onStart: () => void;
  starting: boolean;
  error: string | null;
}) {
  const format = MONTAGE_FORMATS.find((f) => f.id === formatId) ?? MONTAGE_FORMATS[0]!;
  const tooFew = clips.length < format.minItems;
  const tooMany = clips.length > format.maxItems;
  const minutes = Math.max(1, Math.ceil(estimateMontageSec(format, Math.max(1, clips.length)) / 60));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= clips.length) return;
    const next = [...clips];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onClips(next);
  };

  return (
    <section className="mt-6 flex flex-wrap items-start gap-6">
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
        <div>
          <h2 className="text-base font-semibold text-fg">1. Pick a trend</h2>
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {MONTAGE_FORMATS.map((f) => <FormatCard key={f.id} format={f} on={f.id === format.id} onPick={() => onFormat(f.id)} />)}
          </ul>
        </div>

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-fg">2. Add your clips or photos, in order</h2>
            <span className={`text-sm ${tooFew || tooMany ? "text-warning" : "text-fg-muted"}`}>
              {clips.length} of {format.minItems}–{format.maxItems}
            </span>
          </div>
          {clips.length === 0 ? (
            <button type="button" onClick={onAdd} className="mt-3 flex w-full flex-col items-center gap-2 rounded-[24px] border-2 border-dashed border-emerald-bright/40 bg-panel px-6 py-10 text-center outline-none hover:border-emerald-bright focus-visible:ring-2 focus-visible:ring-emerald-bright">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-bright text-canvas"><Icon name="upload" className="h-5 w-5" strokeWidth={2.2} /></span>
              <span className="text-lg font-bold text-fg">Add clips or photos</span>
              <span className="text-sm text-fg-muted">From your library or a new upload. {format.label} needs at least {format.minItems}.</span>
            </button>
          ) : (
            <ol className="mt-3 flex flex-col gap-2">
              {clips.map((c, i) => {
                const auto = montageClipLabel(format, i, clips.length);
                const hook = i === 0;
                return (
                  <li key={c.asset.id} className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-2">
                    <span className="w-6 text-center text-sm font-bold text-fg-subtle">{i + 1}</span>
                    <span className="relative h-[60px] w-[40px] shrink-0 overflow-hidden rounded-lg bg-surface-3">
                      {/* eslint-disable-next-line @next/next/no-img-element -- presigned thumbnail, same as AssetPicker */}
                      {c.asset.thumbnailUrl || c.asset.kind === "image" ? <img src={c.asset.thumbnailUrl ?? c.asset.url} alt="" className="h-full w-full object-cover" /> : <video src={c.asset.url} muted playsInline preload="metadata" aria-hidden className="h-full w-full object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{c.asset.name}</span>
                      {hook ? (
                        <span className="text-xs text-fg-subtle">Opens the video, under your hook line</span>
                      ) : (
                        <>
                          <label htmlFor={`mt-label-${i}`} className="sr-only">Label for clip {i + 1}</label>
                          <input
                            id={`mt-label-${i}`}
                            type="text"
                            value={c.label}
                            maxLength={MONTAGE_LABEL_MAX}
                            placeholder={auto ? `Label: ${auto}` : "Label (optional)"}
                            onChange={(e) => onClips(clips.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))}
                            className="mt-1 h-8 w-full max-w-[220px] rounded-lg border border-line-strong bg-surface-2 px-2.5 text-xs text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
                          />
                        </>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <IconButton label={`Move clip ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</IconButton>
                      <IconButton label={`Move clip ${i + 1} down`} disabled={i === clips.length - 1} onClick={() => move(i, 1)}>↓</IconButton>
                      <IconButton label={`Remove clip ${i + 1}`} onClick={() => onClips(clips.filter((_, k) => k !== i))}>×</IconButton>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {clips.length > 0 && clips.length < format.maxItems && (
            <Button type="button" variant="secondary" className="mt-3" onClick={onAdd} icon={<Icon name="library" className="h-4 w-4" />}>Add more</Button>
          )}
        </div>
      </div>

      <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 rounded-3xl border border-line bg-panel p-5 lg:sticky lg:top-4 lg:max-w-[340px]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-bright">{format.trend}</p>
          <p className="mt-1 text-lg font-bold text-fg">{format.label}</p>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">{format.description}</p>
        </div>
        <ul aria-label="What this montage does" className="flex flex-wrap gap-1.5">
          {format.moments.map((m) => <li key={m} className="rounded-full border border-line-strong bg-surface-2 px-2.5 py-1 text-xs text-fg">{m}</li>)}
        </ul>
        <div>
          <label htmlFor="mt-title" className="text-sm font-semibold text-fg">Hook line</label>
          <input
            id="mt-title"
            type="text"
            value={title}
            maxLength={MONTAGE_TITLE_MAX}
            onChange={(e) => onTitle(e.target.value)}
            placeholder={format.hookTitle}
            className="mt-1.5 h-11 w-full rounded-xl border border-line-strong bg-surface-2 px-3.5 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
          />
        </div>
        {error && <p role="alert" className="text-sm text-warning">{error}</p>}
        <Button type="button" size="lg" disabled={tooFew || tooMany || starting} onClick={onStart}>
          {starting ? "Starting…" : tooFew ? `Add ${format.minItems - clips.length} more` : "Make my montage"}
        </Button>
        <p className="text-center text-xs text-fg-subtle">{minutes} Clip Minute{minutes > 1 ? "s" : ""} + {MONTAGE_CREDITS} credits · cut to the beat with music</p>
      </aside>
    </section>
  );
}

function FormatCard({ format, on, onPick }: { format: MontageFormat; on: boolean; onPick: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        onClick={onPick}
        className={`flex h-full w-full flex-col gap-1.5 rounded-2xl border-2 p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-line bg-panel hover:border-line-strong"}`}
      >
        <span className="text-[15px] font-bold text-fg">{format.label}</span>
        <span className="text-xs leading-snug text-fg-muted">{format.description}</span>
        <span className="mt-auto pt-1 text-[11px] text-fg-subtle">Best for {format.best.toLowerCase()}</span>
      </button>
    </li>
  );
}

function IconButton({ label, onClick, disabled = false, children }: { label: string; onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="flex h-8 w-8 items-center justify-center rounded-full text-base text-fg-muted outline-none hover:bg-surface-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-emerald-bright disabled:opacity-30">
      {children}
    </button>
  );
}
