"use client";

// A clip block on a track: click to select, drag body to move, drag the
// left/right handles to trim. Pointer-capture drag pattern (same approach the
// cut-and-crop tool uses); per-frame changes go through the store's transient
// actions and the whole gesture commits as one undo step on pointer-up.

import React, { useRef, useState } from "react";
import { Pencil, Copy, Trash2, Lock, LockOpen, Eye, EyeOff, Scissors, ClipboardCopy, Snowflake, Rewind, Replace, Paintbrush, ClipboardPaste } from "lucide-react";
import AudioWaveform from "./AudioWaveform";
import { ContextMenu, ContextMenuItem, useContextMenu } from "@/app/components/ui/ContextMenu";
import { useEditorStore } from "../../store/editorStore";
import { snapCandidates, snapTime } from "@/lib/editor/doc-utils";
import { useVideoThumbnails } from "../../hooks/useVideoThumbnails";
import type { AnyClip, TimelineDoc, TrackKind } from "@/lib/editor/types";
import IconButton from "../ui/IconButton";
import { sourceDuration } from "../../store/sourceDurations";

const TRACK_COLORS: Record<TrackKind, { bg: string; border: string; text: string }> = {
  video: { bg: "bg-editor-track-video/70", border: "border-editor-track-video", text: "text-white" },
  text: { bg: "bg-editor-track-text/80", border: "border-editor-track-text", text: "text-editor-bg" },
  audio: { bg: "bg-editor-track-audio/80", border: "border-editor-track-audio", text: "text-editor-bg" },
  image: { bg: "bg-editor-track-image/80", border: "border-editor-track-image", text: "text-editor-bg" },
  // Unused by this component (caption cues render via the lightweight
  // CaptionTimelineClip instead) — present only to satisfy Record<TrackKind,...>.
  caption: { bg: "bg-editor-track-caption/80", border: "border-editor-track-caption", text: "text-editor-bg" },
  overlay: { bg: "bg-editor-track-overlay/70", border: "border-editor-track-overlay", text: "text-white" },
};

const SNAP_PX = 8;
const DRAG_THRESHOLD_PX = 3;

type DragMode = "move" | "trim-left" | "trim-right" | "slip";

export default function TimelineClip({
  clip,
  track,
  assetUrl,
  assetName,
}: {
  clip: AnyClip;
  track: TrackKind;
  assetUrl?: string;
  assetName?: string;
}) {
  const zoom = useEditorStore((s) => s.zoom);
  const selected = useEditorStore(
    (s) => s.selection?.clipId === clip.id || s.extraSelection.some((e) => e.clipId === clip.id),
  );
  // A locked track locks every clip on it (track header switch).
  const trackLock = useEditorStore((s) => !!s.doc.trackState?.[track]?.locked);
  const locked = !!clip.locked || trackLock;
  const select = useEditorStore((s) => s.select);
  const updateClip = useEditorStore((s) => s.updateClip);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const thumbnails = useVideoThumbnails(track === "video" || track === "overlay" ? assetUrl ?? null : null);

  const menu = useContextMenu();
  const attrClipboardTrack = useEditorStore((s) => s.attributeClipboard?.track);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const drag = useRef<{
    mode: DragMode;
    startX: number;
    origStart: number;
    origDuration: number;
    origSrcIn: number;
    before: TimelineDoc;
    /** Set once the pointer travels past DRAG_THRESHOLD_PX — a plain click
     *  then selects without touching the doc (no undo step, no autosave). */
    moved: boolean;
  } | null>(null);

  const label =
    clip.type === "text" ? clip.name || clip.text || "Text" :
    clip.type === "video" ? "Video" :
    clip.type === "overlay" ? clip.name || (assetName ?? "Overlay") :
    clip.type === "image" ? clip.name || (assetName ?? "Image") : clip.name || (assetName ?? "Audio");

  const beginDrag = (e: React.PointerEvent, mode: DragMode) => {
    // Only the primary button drags or selects. A right-click that selected
    // here opened the properties overlay (below xl) under the pointer, and
    // its backdrop then took the contextmenu event, so the clip menu never
    // showed. Menu actions select the clip themselves when they run.
    if (e.button !== 0) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    // Shift/Ctrl/Cmd-click adds to (or removes from) the selection, no drag.
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      useEditorStore.getState().toggleSelect({ clipId: clip.id, track });
      return;
    }
    select({ clipId: clip.id, track });
    if (locked) return; // still selectable, just no drag/trim
    // Alt+drag on the body of a source-backed clip = slip (move the source
    // window under the clip without moving the clip).
    const effectiveMode: DragMode = mode === "move" && e.altKey && "srcIn" in clip && !(clip.type === "video" && clip.freeze) ? "slip" : mode;
    drag.current = {
      mode: effectiveMode,
      startX: e.clientX,
      origStart: clip.timelineStart,
      origDuration: clip.duration,
      origSrcIn: "srcIn" in clip ? clip.srcIn : 0,
      before: structuredClone(useEditorStore.getState().doc),
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const commitRename = () => {
    updateClip(track, clip.id, { name: renameValue }, true);
    setRenaming(false);
  };

  // The hover toolbar can appear on a hovered-but-not-yet-selected clip —
  // select() first (zustand's set/get are synchronous) so duplicateSelected/
  // deleteSelected act on the clip the user is actually pointing at.
  const duplicateThis = () => {
    select({ clipId: clip.id, track });
    duplicateSelected();
  };
  const deleteThis = () => {
    select({ clipId: clip.id, track });
    deleteSelected();
  };

  const splitThis = () => {
    select({ clipId: clip.id, track });
    useEditorStore.getState().splitAtPlayhead();
  };
  const copyThis = () => {
    select({ clipId: clip.id, track });
    useEditorStore.getState().copySelected();
  };
  const toggleLock = () => updateClip(track, clip.id, { locked: !clip.locked }, true);
  const toggleHidden = () => updateClip(track, clip.id, { hidden: !clip.hidden }, true);
  // The video track is one continuous lane the export concatenates, so a
  // hidden video clip has no defined meaning there; hide is for overlays.
  const canHide = track !== "video";
  const canRename = track !== "video";
  // Split at the playhead, only offered when the playhead is inside this clip.
  const playheadInside = (() => {
    const t = useEditorStore.getState().currentTime;
    return t > clip.timelineStart && t < clip.timelineStart + clip.duration;
  })();

  const originClip = (doc: TimelineDoc) => (doc.tracks[track] as AnyClip[]).find((c) => c.id === clip.id);

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.startX) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
    }
    const s = useEditorStore.getState();
    const deltaSec = (e.clientX - d.startX) / zoom;
    const tolerance = s.snapEnabled ? SNAP_PX / zoom : 0;
    const candidates = s.snapEnabled ? [...snapCandidates(s.doc, clip.id), s.currentTime] : [];

    if (d.mode === "slip") {
      // Dragging right shows earlier source (the picture follows the pointer).
      const speed = "speed" in clip && clip.speed ? clip.speed : 1;
      const len = "assetId" in clip ? sourceDuration(clip.assetId) : undefined;
      let srcIn = d.origSrcIn - deltaSec * speed;
      if (len) srcIn = Math.min(srcIn, Math.max(0, len - clip.duration * speed));
      s.slipClipTransient(track, clip.id, Math.max(0, srcIn));
    } else if (d.mode === "move") {
      let newStart = Math.max(0, d.origStart + deltaSec);
      if (tolerance) {
        // Snap either edge of the moving clip.
        const snappedStart = snapTime(newStart, candidates, tolerance);
        const snappedEnd = snapTime(newStart + d.origDuration, candidates, tolerance);
        if (snappedStart !== newStart) newStart = snappedStart;
        else if (snappedEnd !== newStart + d.origDuration) newStart = snappedEnd - d.origDuration;
      }
      if (clip.groupId) s.moveGroupTransient(clip.groupId, newStart - d.origStart, d.before);
      else if (track === "video") s.moveVideoClipTransient(clip.id, newStart);
      else s.moveOverlayClipTransient(track as "text" | "audio" | "image" | "overlay", clip.id, newStart);
    } else if (d.mode === "trim-left") {
      let t = d.origStart + deltaSec;
      if (tolerance) t = snapTime(t, candidates, tolerance);
      s.trimClipTransient(track, clip.id, "left", t, originClip(d.before));
    } else {
      let t = d.origStart + d.origDuration + deltaSec;
      if (tolerance) t = snapTime(t, candidates, tolerance);
      s.trimClipTransient(track, clip.id, "right", t, originClip(d.before));
    }
  };

  const onPointerUp = () => {
    if (drag.current?.moved) useEditorStore.getState().commitDrag(drag.current.before);
    drag.current = null;
  };

  const colors = TRACK_COLORS[track];

  // Filmstrip: the frames are spread evenly over the whole source file, so
  // each tile shows the frame nearest the source time it covers (a clip
  // trimmed to the first 10 s used to cycle through frames from the whole
  // video). Before the source length is known, fall back to cycling.
  const tiles = Math.max(Math.ceil((clip.duration * zoom) / 44), 1);
  const srcLen = clip.type === "video" || clip.type === "overlay" ? sourceDuration(clip.assetId) : undefined;
  const frameFor = (i: number) => {
    const n = thumbnails.length;
    if ((clip.type !== "video" && clip.type !== "overlay") || !srcLen) return i % n;
    const srcT = clip.srcIn + ((i + 0.5) / tiles) * clip.duration * (clip.speed ?? 1);
    return Math.min(n - 1, Math.max(0, Math.floor((srcT / srcLen) * n)));
  };

  return (
    <div
      onPointerDown={(e) => beginDrag(e, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => menu.show(e)}
      data-clip-id={clip.id}
      data-track={track}
      className={`group/clip absolute bottom-0.5 top-0.5 flex touch-none items-center overflow-hidden rounded-editor-sm border transition-shadow ${
        locked ? "cursor-default" : "cursor-grab"
      } ${colors.bg} ${colors.border} ${clip.hidden ? "opacity-40" : ""} ${
        selected ? "ring-2 ring-editor-accent shadow-editor-glow" : ""
      }`}
      style={{ left: clip.timelineStart * zoom, width: Math.max(clip.duration * zoom, 8) }}
    >
      {/* Waveform (audio clips) */}
      {clip.type === "audio" && assetUrl && (
        <AudioWaveform url={assetUrl} srcIn={clip.srcIn} duration={clip.duration} widthPx={Math.max(clip.duration * zoom, 8)} />
      )}
      {/* Freeze / reverse badge */}
      {clip.type === "video" && (clip.freeze || clip.reverse) && (
        <span className="pointer-events-none absolute bottom-1 left-1.5 z-10 flex items-center gap-1 rounded bg-editor-bg/85 px-1 py-0.5 text-[9px] font-semibold text-editor-text">
          {clip.freeze ? <Snowflake className="h-2.5 w-2.5" /> : <Rewind className="h-2.5 w-2.5" />}
          {clip.freeze ? "Freeze" : "Reversed"}
        </span>
      )}
      {/* Filmstrip thumbnails (video and overlay clips) */}
      {(track === "video" || track === "overlay") && thumbnails.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex">
          {Array.from({ length: tiles }).map((_, i) => (
            <div
              key={i}
              className="h-full flex-1 border-r border-black/20 bg-cover bg-center last:border-r-0"
              style={{ backgroundImage: `url(${thumbnails[frameFor(i)]})` }}
            />
          ))}
        </div>
      )}
      {/* Hover toolbar on every clip: rename/duplicate/delete/lock/hide.
          Inside the clip's right end: the clip clips its overflow, so the
          old spot above it (-top-6) showed only a dark bar over the name. */}
      {!renaming && (
        <div
          className={`pointer-events-none absolute right-2 top-1/2 z-10 flex -translate-y-1/2 items-center gap-px rounded-editor-sm border border-editor-border bg-editor-elevated/95 p-px shadow-editor-sm transition-opacity [&_button]:h-5 [&_button]:w-5 [&_button]:min-h-0 [&_button]:min-w-0 ${
            selected ? "opacity-100 pointer-events-auto" : "opacity-0 group-hover/clip:opacity-100 group-hover/clip:pointer-events-auto"
          }`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {canRename && (
            <IconButton
              icon={<Pencil className="h-3 w-3" />}
              label="Rename"
              size="sm"
              onClick={() => {
                setRenameValue(clip.name ?? label);
                setRenaming(true);
              }}
            />
          )}
          <IconButton icon={<Copy className="h-3 w-3" />} label="Duplicate" size="sm" onClick={duplicateThis} />
          <IconButton icon={<Trash2 className="h-3 w-3" />} label="Delete" size="sm" onClick={deleteThis} />
          <IconButton
            icon={clip.locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
            label={clip.locked ? "Unlock" : "Lock"}
            size="sm"
            active={clip.locked}
            onClick={toggleLock}
          />
          {canHide && (
            <IconButton
              icon={clip.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              label={clip.hidden ? "Show" : "Hide"}
              size="sm"
              active={clip.hidden}
              onClick={toggleHidden}
            />
          )}
        </div>
      )}
      <ContextMenu open={menu.open} x={menu.x} y={menu.y} onClose={menu.close}>
        {(track !== "caption") && playheadInside && !locked && (
          <ContextMenuItem icon={<Scissors className="h-4 w-4" />} onClick={() => { menu.close(); splitThis(); }}>
            Split at playhead
          </ContextMenuItem>
        )}
        {track === "video" && playheadInside && !locked && (
          <ContextMenuItem icon={<Snowflake className="h-4 w-4" />} onClick={() => { menu.close(); select({ clipId: clip.id, track }); useEditorStore.getState().freezeAtPlayhead(); }}>
            Freeze frame here
          </ContextMenuItem>
        )}
        {clip.type === "video" && !clip.freeze && !locked && (
          <ContextMenuItem
            icon={<Rewind className="h-4 w-4" />}
            onClick={() => { menu.close(); updateClip(track, clip.id, { reverse: clip.reverse ? undefined : true }, true); }}
          >
            {clip.reverse ? "Play forwards" : "Reverse"}
          </ContextMenuItem>
        )}
        {"assetId" in clip && !locked && (
          <ContextMenuItem icon={<Replace className="h-4 w-4" />} onClick={() => { menu.close(); useEditorStore.getState().setReplaceTarget({ clipId: clip.id, track }); }}>
            Replace media…
          </ContextMenuItem>
        )}
        <ContextMenuItem icon={<ClipboardCopy className="h-4 w-4" />} onClick={() => { menu.close(); copyThis(); }}>
          Copy
        </ContextMenuItem>
        <ContextMenuItem icon={<Paintbrush className="h-4 w-4" />} onClick={() => { menu.close(); select({ clipId: clip.id, track }); useEditorStore.getState().copyAttributes(); }}>
          Copy attributes
        </ContextMenuItem>
        {attrClipboardTrack === track && !locked && (
          <ContextMenuItem
            icon={<ClipboardPaste className="h-4 w-4" />}
            onClick={() => {
              menu.close();
              const st = useEditorStore.getState();
              // Paste onto the current multi-selection if this clip is in it, else just this clip.
              const inSel = st.selection?.clipId === clip.id || st.extraSelection.some((x) => x.clipId === clip.id);
              if (!inSel) select({ clipId: clip.id, track });
              st.pasteAttributes();
            }}
          >
            Paste attributes
          </ContextMenuItem>
        )}
        <ContextMenuItem icon={<Copy className="h-4 w-4" />} onClick={() => { menu.close(); duplicateThis(); }}>
          Duplicate
        </ContextMenuItem>
        {canRename && (
          <ContextMenuItem
            icon={<Pencil className="h-4 w-4" />}
            onClick={() => {
              menu.close();
              setRenameValue(clip.name ?? label);
              setRenaming(true);
            }}
          >
            Rename
          </ContextMenuItem>
        )}
        <ContextMenuItem
          icon={clip.locked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          onClick={() => { menu.close(); toggleLock(); }}
        >
          {clip.locked ? "Unlock" : "Lock"}
        </ContextMenuItem>
        {canHide && (
          <ContextMenuItem
            icon={clip.hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            onClick={() => { menu.close(); toggleHidden(); }}
          >
            {clip.hidden ? "Show" : "Hide"}
          </ContextMenuItem>
        )}
        <ContextMenuItem danger icon={<Trash2 className="h-4 w-4" />} onClick={() => { menu.close(); deleteThis(); }}>
          Delete
        </ContextMenuItem>
      </ContextMenu>
      {/* Left trim handle */}
      {!locked && (
        <span
          onPointerDown={(e) => beginDrag(e, "trim-left")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="group absolute inset-y-0 left-0 flex w-2 cursor-ew-resize touch-none items-center justify-center"
          aria-label="Trim start"
        >
          <span className="h-1/2 w-1 rounded-full bg-white/60 opacity-40 transition-opacity group-hover:opacity-100" />
        </span>
      )}
      {track === "video" || (track === "overlay" && thumbnails.length > 0 && !renaming) ? (
        <span className="pointer-events-none absolute left-1.5 top-1 max-w-[85%] truncate rounded bg-editor-bg/80 px-1.5 py-0.5 text-[9px] font-medium text-white">
          {assetName ?? label}
        </span>
      ) : renaming ? (
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            else if (e.key === "Escape") setRenaming(false);
          }}
          className="pointer-events-auto absolute left-1.5 z-10 w-[calc(100%-12px)] rounded-editor-sm border border-editor-accent bg-editor-elevated px-1 py-0.5 text-[10px] font-semibold text-editor-text outline-none"
        />
      ) : (
        <span className={`pointer-events-none truncate px-2.5 text-[10px] font-semibold ${colors.text}`}>{label}</span>
      )}
      {/* Right trim handle */}
      {!locked && (
        <span
          onPointerDown={(e) => beginDrag(e, "trim-right")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="group absolute inset-y-0 right-0 flex w-2 cursor-ew-resize touch-none items-center justify-center"
          aria-label="Trim end"
        >
          <span className="h-1/2 w-1 rounded-full bg-white/60 opacity-40 transition-opacity group-hover:opacity-100" />
        </span>
      )}
      {/* Keyframe diamonds (text, image and overlay clips). */}
      {(clip.type === "text" || clip.type === "image" || clip.type === "overlay") && clip.keyframes?.map((k) => (
        <span
          key={k.t}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-black/50 bg-warning"
          style={{ left: k.t * zoom }}
        />
      ))}
    </div>
  );
}
