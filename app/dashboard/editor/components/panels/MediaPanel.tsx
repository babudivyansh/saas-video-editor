"use client";

// Media library panel: every asset the user has uploaded (video/image/audio).
// Content first (round 2, R2): one toolbar row — search, type, sort and a "+"
// menu (upload, generate an image) — then the grid, so media shows on open.
// Files can be dropped anywhere on the panel to upload. Clicking an item
// adds it to the matching track (video → video track, image → image overlay
// track, audio → audio track). Stock content lives in the separate Image/
// Video/Audio tabs.

import React, { useEffect, useRef, useState } from "react";
import { ArrowDownUp, ImagePlus, Music2, PictureInPicture2, Plus, UploadCloud, X } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import {
  type AssetRow,
  type SortKind,
  fmtDuration,
  probeDuration,
  searchAssets,
  useAssets,
  useUpload,
} from "./shared/assetData";
import { Button, Dropdown, showPanelToast } from "../ui";
import { recordSourceDuration } from "../../store/sourceDurations";
import AssetCard from "./shared/AssetCard";
import { ASSET_DRAG_MIME, addAssetToTimeline } from "./shared/addAssetToTimeline";
import SearchField from "./shared/SearchField";
import PanelStatus from "./shared/PanelStatus";
import GenerateImageCard from "./GenerateImageCard";

const FILTERS = [
  { key: "all" as const, label: "All" },
  { key: "video" as const, label: "Video" },
  { key: "image" as const, label: "Image" },
  { key: "audio" as const, label: "Audio" },
];

const SORTS: { key: SortKind; label: string }[] = [
  { key: "date", label: "Newest" },
  { key: "oldest", label: "Oldest" },
  { key: "name", label: "Name" },
  { key: "size", label: "Size" },
];

/** `kind` locks the panel to one media type (Audio › Your audio uses "audio"). */
export default function MediaPanel({ kind }: { kind?: "audio" } = {}) {
  const [pickedFilter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const filter = kind ?? pickedFilter;
  const [sort, setSort] = useState<SortKind>("date");
  const [query, setQuery] = useState("");
  const { assets, loading, refresh, loadMore, hasMore } = useAssets(kind ?? "all", { sort });
  const { upload, uploading, error } = useUpload(refresh);
  const fileInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const plusRef = useRef<HTMLDivElement>(null);
  // The "+" menu closes on Escape and on a press outside it (it used to close
  // only when its button lost focus, so Escape left it open).
  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!plusRef.current?.contains(e.target as Node)) setPlusOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPlusOpen(false);
      plusRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [plusOpen]);
  const [showGenerate, setShowGenerate] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Live search — kept out of the shared asset cache (see assetData.ts) so a
  // search-in-progress here never overwrites what TimelineTrack/PreviewStage
  // see when they look assets up by id.
  const [searchResults, setSearchResults] = useState<AssetRow[] | null>(null);
  const [searching, setSearching] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    const id = ++requestId.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      const { assets: rows } = await searchAssets(kind ?? "all", { q, sort });
      if (requestId.current === id) {
        setSearchResults(rows);
        setSearching(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [query, sort, kind]);

  const isSearching = query.trim().length > 0;
  const pool = isSearching ? (searchResults ?? []) : assets;
  const shown = filter === "all" ? pool : pool.filter((a) => a.kind === filter);
  const isLoading = isSearching ? searching : loading;

  const replaceTarget = useEditorStore((s) => s.replaceTarget);
  const setReplaceTarget = useEditorStore((s) => s.setReplaceTarget);
  // Which asset kinds can stand in for the clip being replaced.
  const replaceKind = replaceTarget ? (replaceTarget.track === "audio" ? "audio" : replaceTarget.track === "image" ? "image" : "video") : null;

  const addToTimeline = async (asset: AssetRow) => {
    setAdding(asset.id);
    try {
      if (replaceTarget) {
        if (asset.kind !== replaceKind) {
          showPanelToast(`Pick ${replaceKind === "audio" ? "an audio file" : replaceKind === "image" ? "an image" : "a video"} to replace this clip.`);
          return;
        }
        const duration = asset.kind === "image" ? undefined : asset.duration ?? (await probeDuration(asset.url, asset.kind === "audio" ? "audio" : "video"));
        if (duration) recordSourceDuration(asset.id, duration);
        useEditorStore.getState().replaceClipAsset(asset.id, duration);
        showPanelToast("Media replaced");
        return;
      }
      await addAssetToTimeline(asset);
    } catch {
      // metadata probe failed — skip silently, the asset stays in the library
    } finally {
      setAdding(null);
    }
  };

  return (
    <div
      className={`editor-stagger relative flex min-h-full flex-col gap-3 p-3 ${dragOver ? "outline-2 -outline-offset-4 outline-dashed outline-editor-accent" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (!f) return;
        e.preventDefault();
        upload(f);
      }}
    >
      <input
        ref={fileInput}
        type="file"
        accept={kind ? "audio/*" : "video/*,image/*,audio/*"}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
      {/* Toolbar: search, type, sort and the "+" menu (upload, generate). */}
      <div className="relative z-20 flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <SearchField value={query} onChange={setQuery} placeholder={kind ? "Search your audio…" : "Search media…"} />
        </div>
        {!kind && (
          <Dropdown
            size="sm"
            ariaLabel="Media type"
            value={filter}
            onChange={(v) => setFilter(v as typeof pickedFilter)}
            options={FILTERS.map((f) => ({ value: f.key, label: f.label }))}
          />
        )}
        <Dropdown
          size="sm"
          ariaLabel="Sort"
          title="Sort"
          icon={<ArrowDownUp className="h-3.5 w-3.5" />}
          value={sort}
          onChange={setSort}
          options={SORTS.map((o) => ({ value: o.key, label: o.label }))}
          className="[&>span.truncate]:hidden"
        />
        <div ref={plusRef} className="relative">
          <button
            type="button"
            aria-label="Add media"
            aria-haspopup="menu"
            aria-expanded={plusOpen}
            title="Upload or generate"
            onClick={() => setPlusOpen((o) => !o)}
            className={`editor-focus flex h-8 w-8 items-center justify-center rounded-editor-sm bg-editor-accent text-editor-bg transition-colors hover:bg-editor-accent-hover cursor-pointer ${uploading ? "editor-thinking" : ""}`}
          >
            <Plus className="h-4 w-4" />
          </button>
          {plusOpen && (
            <div role="menu" className="editor-menu absolute right-0 top-full z-30 mt-1 w-48">
              <button type="button" role="menuitem" className="editor-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPlusOpen(false); fileInput.current?.click(); }}>
                <UploadCloud className="h-4 w-4" /> {kind ? "Upload audio" : "Upload media"}
              </button>
              {!kind && (
                <button type="button" role="menuitem" className="editor-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPlusOpen(false); setShowGenerate(true); }}>
                  <ImagePlus className="h-4 w-4" /> Generate an image
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {uploading && <p className="text-[12px] text-editor-text-muted" role="status">Uploading…</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!kind && !replaceTarget && showGenerate && (
        <div className="relative">
          <GenerateImageCard />
          <button
            type="button"
            onClick={() => setShowGenerate(false)}
            aria-label="Close image generator"
            className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-editor-sm text-editor-text-muted hover:bg-white/5 hover:text-editor-text cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {replaceTarget && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-editor-md border border-editor-accent/40 bg-editor-accent/10 px-2.5 py-2 text-[12px] text-editor-text">
          <span>Pick {replaceKind === "audio" ? "an audio file" : replaceKind === "image" ? "an image" : "a video"} to replace the selected clip.</span>
          <button type="button" onClick={() => setReplaceTarget(null)} className="font-semibold text-editor-accent hover:underline cursor-pointer">
            Cancel
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 gap-2 @[380px]:grid-cols-3" role="status" aria-label="Loading library">
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <span className="editor-skeleton aspect-video" />
              <span className="editor-skeleton h-2.5 w-3/4" />
            </span>
          ))}
        </div>
      ) : shown.length === 0 && isSearching ? (
        <PanelStatus state="empty" icon={<UploadCloud className="h-5 w-5" />} message="No matches. Try a different search." />
      ) : shown.length === 0 && !kind && pickedFilter !== "all" && pool.length > 0 ? (
        // The library isn't empty, only this type is: don't offer "your first video".
        <PanelStatus state="empty" icon={<UploadCloud className="h-5 w-5" />} message={`No ${pickedFilter} in your library yet. Use + to upload one.`} />
      ) : shown.length === 0 ? (
        // Empty library: the big drop target is the content.
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="editor-press flex h-40 flex-col items-center justify-center gap-1.5 rounded-editor-lg border-2 border-dashed border-editor-border-strong text-[13px] font-semibold text-editor-text-muted transition-colors hover:border-editor-accent hover:text-editor-accent cursor-pointer"
        >
          <UploadCloud className="h-6 w-6" />
          {kind ? "Upload your first audio" : "Upload your first video"}
          <span className="text-[12px] font-normal">{kind ? "MP3, WAV or M4A — or drop a file here" : "Video, image or audio — or drop a file here"}</span>
        </button>
      ) : (
        <div className="editor-stagger-grid grid grid-cols-2 gap-2 @[380px]:grid-cols-3">
          {shown.map((a) => (
            <div key={a.id} className="group/media relative">
            {a.kind === "video" && (
              <button
                type="button"
                onClick={async () => {
                  setAdding(a.id);
                  try {
                    await addAssetToTimeline(a, { asOverlay: true });
                  } catch {
                    // metadata probe failed — the asset stays in the library
                  } finally {
                    setAdding(null);
                  }
                }}
                title="Add as an overlay (picture-in-picture) at the playhead"
                aria-label={`Add ${a.name} as an overlay`}
                className="absolute right-1 top-1 z-10 flex items-center gap-1 rounded-editor-sm bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white opacity-0 transition-opacity hover:bg-editor-accent hover:text-editor-bg focus-visible:opacity-100 group-hover/media:opacity-100 cursor-pointer"
              >
                <PictureInPicture2 className="h-3 w-3" /> Overlay
              </button>
            )}
            <AssetCard
              onClick={() => addToTimeline(a)}
              dragData={replaceTarget ? undefined : { mime: ASSET_DRAG_MIME, value: JSON.stringify(a) }}
              adding={adding === a.id}
              title={a.sourceFeature === "video-studio" ? `${a.name} (AI-generated)` : a.name}
              durationLabel={[a.sourceFeature === "video-studio" && "AI", a.duration != null && fmtDuration(a.duration)].filter(Boolean).join(" · ") || undefined}
              thumb={
                a.kind === "video" ? (
                  <video src={a.url} preload="metadata" muted className="h-full w-full object-cover" />
                ) : a.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-editor-md bg-editor-accent/15 text-editor-accent">
                    <Music2 className="h-4 w-4" />
                  </span>
                )
              }
            />
            </div>
          ))}
        </div>
      )}

      {!isSearching && hasMore && !loading && (
        <Button variant="subtle" size="sm" onClick={loadMore} className="self-center">
          Load more
        </Button>
      )}
    </div>
  );
}
