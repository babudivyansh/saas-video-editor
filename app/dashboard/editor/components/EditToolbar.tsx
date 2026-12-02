"use client";

// Timeline toolbar (UI overhaul U1), 36px. Left: select / blade tools and the
// clip actions. Middle: snapping, main-track magnet, empty-track lanes.
// Right: edit length, zoom out / slider / in, and Fit (Shift+Z).
// Undo/redo live in the top bar.

import React from "react";
import {
  ArrowLeftToLine, Bookmark, ClipboardPaste, Copy, CopyPlus, Magnet, Maximize2, MousePointer2, Rewind, Rows3, Scissors, Slice, Snowflake, Trash2, ZoomIn, ZoomOut,
} from "lucide-react";
import { useEditorStore } from "../store/editorStore";
import { useLayoutPrefs, useTimelineUi } from "../store/layoutPrefs";
import { docDuration } from "@/lib/editor/doc-utils";
import { IconButton } from "./ui";
import { SLIDER_THUMB_CLASSES, sliderTrackStyle } from "./ui/sliderStyles";

function fmtLength(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Toggle({ on, onClick, title, icon, children }: { on: boolean; onClick: () => void; title: string; icon: React.ReactNode; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={`editor-focus flex h-7 w-8 items-center justify-center rounded-editor-sm text-[12px] font-semibold transition-colors cursor-pointer ${
        on ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-muted hover:bg-white/5 hover:text-editor-text"
      }`}
    >
      {icon}
      {children && <span className="sr-only">{children}</span>}
    </button>
  );
}

const Sep = () => <span aria-hidden="true" className="mx-1 h-5 w-px bg-editor-border" />;

export default function EditToolbar({ onZoomToFit }: { onZoomToFit: () => void }) {
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const copySelected = useEditorStore((s) => s.copySelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const pasteAtPlayhead = useEditorStore((s) => s.pasteAtPlayhead);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const selection = useEditorStore((s) => s.selection);
  // Locked clips (or clips on a locked track) can't be deleted.
  const selectionLocked = useEditorStore((s) => {
    const sel = s.selection;
    if (!sel) return false;
    const clip = (s.doc.tracks[sel.track] as { id: string; locked?: boolean }[]).find((c) => c.id === sel.clipId);
    return !!clip?.locked || !!s.doc.trackState?.[sel.track]?.locked;
  });
  const magnet = useEditorStore((s) => !!s.doc.magnet);
  const setMagnet = useEditorStore((s) => s.setMagnet);
  const toggleMarker = useEditorStore((s) => s.toggleMarker);
  const zoom = useEditorStore((s) => s.zoom);
  const setZoom = useEditorStore((s) => s.setZoom);
  const doc = useEditorStore((s) => s.doc);
  const selectedVideo = useEditorStore((s) =>
    s.selection?.track === "video" ? s.doc.tracks.video.find((c) => c.id === s.selection?.clipId) : undefined,
  );
  const tool = useTimelineUi((s) => s.tool);
  const setTool = useTimelineUi((s) => s.setTool);
  const showEmpty = useLayoutPrefs((s) => s.showEmptyTracks);
  const setShowEmpty = useLayoutPrefs((s) => s.setShowEmptyTracks);

  const clipCount = doc.tracks.video.length + doc.tracks.text.length + doc.tracks.audio.length + doc.tracks.image.length + doc.tracks.overlay.length;

  return (
    <div role="toolbar" aria-label="Timeline tools" className="flex h-9 flex-shrink-0 items-center gap-0.5 border-b border-editor-border bg-editor-panel px-2">
      <div className="flex items-center gap-0.5 rounded-editor-sm border border-editor-border bg-editor-bg/60 p-0.5" role="radiogroup" aria-label="Timeline tool">
        <button
          type="button"
          role="radio"
          aria-checked={tool === "select"}
          title="Select (V)"
          onClick={() => setTool("select")}
          className={`editor-focus flex h-6 w-7 items-center justify-center rounded-[4px] transition-colors cursor-pointer ${tool === "select" ? "bg-editor-elevated text-editor-text" : "text-editor-text-muted hover:text-editor-text"}`}
        >
          <MousePointer2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={tool === "blade"}
          title="Blade (B): click a clip to cut it there"
          onClick={() => setTool("blade")}
          className={`editor-focus flex h-6 w-7 items-center justify-center rounded-[4px] transition-colors cursor-pointer ${tool === "blade" ? "bg-editor-elevated text-editor-accent" : "text-editor-text-muted hover:text-editor-text"}`}
        >
          <Slice className="h-3.5 w-3.5" />
        </button>
      </div>
      <Sep />
      <IconButton icon={<Scissors className="h-4 w-4" />} label="Split at playhead (S)" onClick={splitAtPlayhead} size="sm" tooltipSide="top" />
      <IconButton icon={<Trash2 className="h-4 w-4" />} label={selectionLocked ? "Locked clips can't be deleted" : "Delete (Del)"} onClick={deleteSelected} disabled={!selection || selectionLocked} size="sm" tooltipSide="top" />
      <IconButton icon={<CopyPlus className="h-4 w-4" />} label="Duplicate (Ctrl+D)" onClick={duplicateSelected} disabled={!selection} size="sm" tooltipSide="top" className="max-sm:hidden" />
      <IconButton icon={<Copy className="h-4 w-4" />} label="Copy (Ctrl+C)" onClick={copySelected} disabled={!selection} size="sm" tooltipSide="top" className="max-md:hidden" />
      <IconButton icon={<ClipboardPaste className="h-4 w-4" />} label="Paste (Ctrl+V)" onClick={pasteAtPlayhead} size="sm" tooltipSide="top" className="max-md:hidden" />
      <IconButton
        icon={<Snowflake className="h-4 w-4" />}
        label="Freeze frame at playhead"
        onClick={() => useEditorStore.getState().freezeAtPlayhead()}
        disabled={!selectedVideo}
        size="sm"
        tooltipSide="top"
        className="max-md:hidden"
      />
      <IconButton
        icon={<Rewind className="h-4 w-4" />}
        label={selectedVideo?.reverse ? "Play forwards" : "Reverse clip"}
        active={!!selectedVideo?.reverse}
        onClick={() => selectedVideo && useEditorStore.getState().updateClip("video", selectedVideo.id, { reverse: selectedVideo.reverse ? undefined : true }, true)}
        disabled={!selectedVideo || !!selectedVideo.freeze}
        size="sm"
        tooltipSide="top"
        className="max-md:hidden"
      />
      <IconButton icon={<Bookmark className="h-4 w-4" />} label="Marker at playhead (M)" onClick={() => toggleMarker()} size="sm" tooltipSide="top" />
      <Sep />
      <Toggle on={snapEnabled} onClick={toggleSnap} title={snapEnabled ? "Snapping on (N): clips stick to edges and the playhead" : "Snapping off (N)"} icon={<Magnet className="h-3.5 w-3.5" />}>
        Snap
      </Toggle>
      <Toggle
        on={magnet}
        onClick={() => setMagnet(!magnet)}
        title={magnet ? "Main track magnet on: deleting a video clip closes the gap" : "Main track magnet off: deleting a video clip leaves a gap"}
        icon={<ArrowLeftToLine className="h-3.5 w-3.5" />}
      >
        Magnet
      </Toggle>
      <Toggle on={showEmpty} onClick={() => setShowEmpty(!showEmpty)} title={showEmpty ? "Showing empty tracks" : "Show empty tracks"} icon={<Rows3 className="h-3.5 w-3.5" />} />

      <div className="ml-auto flex flex-shrink-0 items-center gap-1 sm:gap-1.5">
        <span className="mr-1 hidden whitespace-nowrap rounded-editor-full border border-editor-border px-2 py-0.5 font-mono text-[11px] tabular-nums text-editor-text-muted md:inline">
          {clipCount} clip{clipCount === 1 ? "" : "s"} · {fmtLength(docDuration(doc))}
        </span>
        <IconButton icon={<ZoomOut className="h-3.5 w-3.5" />} label="Zoom out (Ctrl+wheel)" size="sm" tooltipSide="top" onClick={() => setZoom(zoom / 1.4)} />
        <input
          type="range"
          min={2}
          max={300}
          value={zoom}
          onChange={(e) => setZoom(parseInt(e.target.value))}
          style={sliderTrackStyle(zoom, 2, 300)}
          className={`hidden h-1.5 w-28 cursor-pointer appearance-none sm:block rounded-editor-full border border-editor-border outline-none focus-visible:ring-2 focus-visible:ring-editor-accent focus-visible:ring-offset-1 focus-visible:ring-offset-editor-bg ${SLIDER_THUMB_CLASSES}`}
          aria-label="Timeline zoom"
        />
        <IconButton icon={<ZoomIn className="h-3.5 w-3.5" />} label="Zoom in (Ctrl+wheel)" size="sm" tooltipSide="top" onClick={() => setZoom(zoom * 1.4)} />
        <button
          type="button"
          onClick={onZoomToFit}
          title="Fit the whole edit (Shift+Z)"
          className="editor-focus flex h-7 items-center gap-1 rounded-editor-sm px-2 text-[12px] font-semibold text-editor-text-muted transition-colors cursor-pointer hover:bg-white/5 hover:text-editor-text"
        >
          <Maximize2 className="h-3.5 w-3.5" /> <span className="max-sm:hidden">Fit</span>
        </button>
      </div>
    </div>
  );
}
