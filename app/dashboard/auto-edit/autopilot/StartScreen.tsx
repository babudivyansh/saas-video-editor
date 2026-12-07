"use client";

import { useEffect, useState, type DragEvent } from "react";
import { Button } from "@/app/components/ui/Button";
import type { PickerAsset } from "@/app/components/assets/assetPickerData";
import { styleLook } from "../styleLooks";
import { Icon, type IconName } from "./icons";
import { StyleThumb } from "./StyleThumb";

const GETS: { label: string; icon: IconName }[] = [
  { label: "Pauses cut", icon: "cuts" },
  { label: "Hook first", icon: "hook" },
  { label: "Captions", icon: "captions" },
  { label: "B-roll", icon: "broll" },
  { label: "Music", icon: "music" },
];

function len(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return "";
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Step 1, before a video is picked: one drop target, and the latest library videos one tap away. */
export function StartScreen({ auth, onUpload, onLibrary, onFile, onAsset, maxMinutes }: {
  auth: Record<string, string> | undefined;
  onUpload: () => void;
  onLibrary: () => void;
  onFile: (f: File) => void;
  onAsset: (a: PickerAsset) => void;
  maxMinutes: number;
}) {
  const [over, setOver] = useState(false);
  const [recent, setRecent] = useState<PickerAsset[] | null>(null);

  useEffect(() => {
    if (!auth) return;
    let alive = true;
    void fetch("/api/assets?kind=video&status=ready&excludeFlagged=true&limit=4", { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { assets?: PickerAsset[] } | null) => { if (alive) setRecent(b?.assets ?? []); })
      .catch(() => { if (alive) setRecent([]); });
    return () => { alive = false; };
  }, [auth]);

  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith("video/"));
    if (f) onFile(f);
  }

  return (
    <section className="mt-6 flex flex-wrap items-stretch gap-6">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`relative flex min-w-0 flex-[999_1_560px] flex-col items-center justify-center gap-6 rounded-[28px] border-2 border-dashed px-6 py-10 text-center transition-colors ${over ? "border-emerald-bright bg-tint-emerald" : "border-emerald-bright/40 bg-panel"}`}
      >
        <div aria-hidden className="flex items-center gap-4">
          <span className="-rotate-6 opacity-60"><StyleThumb look={styleLook("raw-single-take")} className="w-[96px]" /></span>
          <span className="flex flex-col items-center gap-1.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-bright text-canvas"><Icon name="spark" className="h-5 w-5" strokeWidth={2.2} /></span>
            <span className="text-[11px] text-fg-subtle">~3 min</span>
          </span>
          <span className="rotate-3"><StyleThumb look={styleLook("bold-talker")} className="w-[124px]" /></span>
        </div>
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-fg sm:text-[32px]">{over ? "Drop it here" : "Drop your raw take"}</h2>
          <p className="mt-2 text-sm text-fg-muted">One video, up to {maxMinutes} minute{maxMinutes > 1 ? "s" : ""}. The AI plans the edit — you approve once.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2.5">
          <Button type="button" size="lg" onClick={onUpload} icon={<Icon name="upload" className="h-4 w-4" strokeWidth={2.2} />}>Upload video</Button>
          <Button type="button" size="lg" variant="secondary" onClick={onLibrary} icon={<Icon name="library" className="h-4 w-4" />}>From Assets</Button>
        </div>
        <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px] text-fg-muted">
          {GETS.map((g) => (
            <li key={g.label} className="flex items-center gap-1.5"><span className="text-emerald-bright"><Icon name={g.icon} className="h-4 w-4" strokeWidth={2} /></span>{g.label}</li>
          ))}
        </ul>
      </div>

      <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3 lg:max-w-[360px]">
        <h2 className="text-[15px] font-semibold text-fg">From your library</h2>
        {recent === null ? (
          <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-[76px] animate-pulse rounded-2xl bg-surface-2" />)}</div>
        ) : recent.length === 0 ? (
          <p className="rounded-2xl border border-line bg-panel p-4 text-sm text-fg-muted">Your uploaded videos show up here.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {recent.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => onAsset(a)} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-panel p-2 text-left outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-emerald-bright">
                  <span className="relative h-[60px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- presigned thumbnail, same as AssetPicker */}
                    {a.thumbnailUrl ? <img src={a.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <video src={a.url} muted playsInline preload="metadata" aria-hidden className="h-full w-full object-cover" />}
                    {a.duration != null && <span className="absolute bottom-0.5 right-1 text-[10px] font-semibold text-fg drop-shadow">{len(a.duration)}</span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-fg">{a.name}</span>
                    <span className="text-xs text-fg-subtle">{new Date(a.createdAt).toLocaleDateString()}</span>
                  </span>
                  <span className="rounded-full bg-tint-emerald px-3 py-1.5 text-xs font-semibold text-emerald-bright">Use</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </section>
  );
}
