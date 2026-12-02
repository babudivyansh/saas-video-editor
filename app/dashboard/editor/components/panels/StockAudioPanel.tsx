"use client";

// Stock music (Jamendo, CC-licensed). Round 2 (R5): rows with cover, title,
// artist and length; a mini player pinned to the bottom of the panel (cover,
// title, seekable progress, play/pause, add) driven by one shared <audio>, so
// only one preview ever plays; "+" imports the track as an owned Asset and
// drops it on the audio track at the playhead. When Jamendo's search returns
// nothing the server falls back to its newest tracks and the panel says so.

import React, { useEffect, useRef, useState } from "react";
import { Info, Music2, Pause, Play, Plus, Search } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { fmtDuration } from "./shared/assetData";
import { useStockSearch, importStockItem, type StockItem } from "./useStockSearch";
import { Button, showPanelToast } from "../ui";
import SearchField from "./shared/SearchField";
import PanelStatus from "./shared/PanelStatus";
import { playUiSound } from "../../hooks/useUiSound";

const MOODS = ["lofi", "upbeat", "chill", "cinematic", "hype", "corporate"];

/** "Title — Artist" from the provider → its two parts. */
function splitName(name: string): { title: string; artist: string } {
  const i = name.lastIndexOf(" — ");
  return i > 0 ? { title: name.slice(0, i), artist: name.slice(i + 3) } : { title: name, artist: "" };
}

export default function StockAudioPanel() {
  const addAudioClip = useEditorStore((s) => s.addAudioClip);
  const { query, setQuery, items, loading, error, hasMore, loadMore, fallback } = useStockSearch("audio");
  const [adding, setAdding] = useState<string | null>(null);
  const [current, setCurrent] = useState<StockItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // One preview player for the panel's lifetime; stops when the panel closes
  // or the tab changes.
  useEffect(() => {
    const el = new Audio();
    el.preload = "none";
    const onTime = () => setProgress(el.duration ? el.currentTime / el.duration : 0);
    const onEnd = () => setPlaying(false);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("ended", onEnd);
    audioRef.current = el;
    return () => {
      el.pause();
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("ended", onEnd);
      audioRef.current = null;
    };
  }, []);

  const togglePreview = (item: StockItem) => {
    const el = audioRef.current;
    if (!el) return;
    if (current?.id === item.id) {
      if (playing) {
        el.pause();
        setPlaying(false);
      } else {
        el.play().then(() => setPlaying(true)).catch(() => showPanelToast("Couldn't play that preview"));
      }
      return;
    }
    el.src = item.previewUrl ?? item.downloadUrl;
    el.currentTime = 0;
    setProgress(0);
    setCurrent(item);
    setPlaying(true);
    el.play().catch(() => {
      setPlaying(false);
      showPanelToast("Couldn't play that preview");
    });
  };

  const seek = (e: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>, frac?: number) => {
    const el = audioRef.current;
    if (!el || !el.duration) return;
    let f = frac;
    if (f === undefined && "clientX" in e) {
      const r = e.currentTarget.getBoundingClientRect();
      f = (e.clientX - r.left) / r.width;
    }
    if (f === undefined) return;
    el.currentTime = Math.max(0, Math.min(1, f)) * el.duration;
    setProgress(el.currentTime / el.duration);
  };

  const add = async (item: StockItem) => {
    setAdding(item.id);
    try {
      const asset = await importStockItem(item, "audio");
      if (!asset) return;
      addAudioClip({
        type: "audio",
        id: crypto.randomUUID(),
        assetId: asset.id,
        timelineStart: useEditorStore.getState().currentTime,
        duration: asset.duration ?? item.durationSec ?? 30,
        srcIn: 0,
        volume: 0.5,
      });
      playUiSound("add");
      showPanelToast(`“${splitName(item.name).title}” added to the audio track`);
    } finally {
      setAdding(null);
    }
  };

  return (
    <div className="editor-stagger flex min-h-full flex-col gap-3 p-3">
      <SearchField value={query} onChange={setQuery} placeholder="Search stock music…" />
      <div className="editor-chip-scroll flex gap-1.5 overflow-x-auto pr-6 pb-0.5" role="group" aria-label="Moods">
        {MOODS.map((m) => {
          const on = query.trim().toLowerCase() === m || (!query.trim() && m === "lofi");
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setQuery(m === "lofi" && !query.trim() ? "" : m);
                playUiSound("chip");
              }}
              className={`editor-press h-7 flex-shrink-0 rounded-full border px-3 text-[12px] font-medium capitalize ${
                on ? "border-editor-accent bg-editor-accent/15 text-editor-accent" : "border-editor-border-strong text-editor-text-muted hover:text-editor-text"
              }`}
            >
              {m === "lofi" ? "Lo-fi" : m}
            </button>
          );
        })}
      </div>

      {fallback && (
        <p role="status" className="flex items-start gap-2 rounded-editor-md border border-editor-border bg-editor-card px-2.5 py-2 text-[12px] leading-snug text-editor-text-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-editor-accent" />
          Music search isn&apos;t working on Jamendo right now, so these are its newest tracks.
        </p>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && items.length === 0 && !loading && (
        <PanelStatus state="empty" icon={<Search className="h-5 w-5" />} message="No tracks found. Try another mood or word." />
      )}
      {loading && items.length === 0 && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading music">
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} className="flex items-center gap-2.5">
              <span className="editor-skeleton h-10 w-10 flex-shrink-0" />
              <span className="flex flex-1 flex-col gap-1.5">
                <span className="editor-skeleton h-3 w-3/4" />
                <span className="editor-skeleton h-2.5 w-1/2" />
              </span>
            </span>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="editor-stagger-grid -mx-1 flex flex-col">
          {items.map((item) => {
            const isCurrent = current?.id === item.id;
            const { title, artist } = splitName(item.name);
            return (
              <div
                key={item.id}
                title={item.attribution}
                className={`group/row flex items-center gap-2.5 rounded-editor-md px-1.5 py-1.5 transition-colors ${isCurrent ? "bg-editor-card" : "hover:bg-white/[0.04]"}`}
              >
                <button
                  type="button"
                  onClick={() => togglePreview(item)}
                  aria-label={isCurrent && playing ? `Pause ${title}` : `Play ${title}`}
                  className="editor-focus relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-[6px] bg-editor-raised cursor-pointer"
                >
                  {item.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.thumbUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Music2 className="m-auto h-4 w-4 text-editor-text-faint" />
                  )}
                  <span
                    className={`absolute inset-0 flex items-center justify-center bg-black/55 text-white transition-opacity ${
                      isCurrent ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
                    }`}
                  >
                    {isCurrent && playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
                  </span>
                </button>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] font-semibold ${isCurrent ? "text-editor-accent" : "text-editor-text"}`}>{title}</span>
                  <span className="block truncate text-[12px] text-editor-text-faint">
                    {artist}
                    {artist && " · "}
                    {adding === item.id ? "Adding…" : fmtDuration(item.durationSec ?? null)}
                  </span>
                </span>
                {isCurrent && playing && <span className="editor-eq" aria-hidden="true"><i /><i /><i /><i /></span>}
                <button
                  type="button"
                  onClick={() => void add(item)}
                  disabled={adding === item.id}
                  aria-label={`Add ${title} to the timeline`}
                  title="Add at the playhead"
                  className="editor-focus flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-editor-card text-editor-text opacity-0 transition-opacity hover:bg-editor-accent hover:text-editor-bg focus-visible:opacity-100 group-hover/row:opacity-100 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <Button variant="subtle" size="sm" onClick={loadMore} disabled={loading} className="self-center">
          {loading ? "Loading…" : "Load more"}
        </Button>
      )}

      {/* Mini player, pinned to the bottom of the panel. */}
      <div className="sticky bottom-0 -mx-3 -mb-3 mt-auto border-t border-editor-border bg-editor-raised/95 px-3 py-2.5 backdrop-blur">
        {current ? (
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 flex-shrink-0 overflow-hidden rounded-[5px] bg-editor-card">
              {current.thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={current.thumbUrl} alt="" className="h-full w-full object-cover" />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-[12.5px] font-semibold text-editor-text">{splitName(current.name).title}</span>
              <div
                role="slider"
                tabIndex={0}
                aria-label="Preview position"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                onClick={seek}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") seek(e, progress + 0.05);
                  else if (e.key === "ArrowLeft") seek(e, progress - 0.05);
                }}
                className="editor-focus group/seek relative h-1.5 cursor-pointer rounded-full bg-white/15"
              >
                <span className="absolute inset-y-0 left-0 rounded-full bg-editor-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
                <span
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/seek:opacity-100"
                  style={{ left: `${Math.round(progress * 100)}%` }}
                />
              </div>
            </span>
            <button
              type="button"
              onClick={() => togglePreview(current)}
              aria-label={playing ? "Pause preview" : "Play preview"}
              className="editor-focus flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-editor-accent text-editor-bg hover:bg-editor-accent-hover cursor-pointer"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-px" />}
            </button>
            <button
              type="button"
              onClick={() => void add(current)}
              disabled={adding === current.id}
              aria-label="Add this track to the timeline"
              title="Add at the playhead"
              className="editor-focus flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-editor-card text-editor-text hover:bg-editor-hover disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[12px] text-editor-text-faint">
            <Music2 className="h-3.5 w-3.5" /> Play a track to preview it · + adds it at the playhead
          </p>
        )}
      </div>
    </div>
  );
}
