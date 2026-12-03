"use client";

// A clip block on a lane: click to select, drag the body to move, drag the
// edges to trim, drag the top corners to fade, drag an audio clip's level
// line to change its volume. With the blade tool a click cuts the clip there.
// Pointer-capture drags: per-frame changes go through the store's transient
// actions and the whole gesture commits as one undo step on pointer-up.
//
// Anatomy (UI overhaul U2): fixed-width filmstrip tiles, an opaque name chip,
// state badges top-right, trim brackets, fade ramps, keyframes along the
// bottom when selected. Focusable: arrows nudge by a frame (Shift: 1 s).

import { capturePointer } from "../../hooks/capturePointer";
import React, { useRef, useState } from "react";
import { Pencil, Copy, Trash2, Lock, LockOpen, Eye, EyeOff, Scissors, ClipboardCopy, Snowflake, Rewind, Replace, Paintbrush, ClipboardPaste, Type, Image as ImageIcon, Wand2, Palette, VolumeX, Sparkles } from "lucide-react";
import AudioWaveform from "./AudioWaveform";
import { ContextMenu, ContextMenuItem, useContextMenu } from "@/app/components/ui/ContextMenu";
import { useEditorStore } from "../../store/editorStore";
import { snapCandidates, snapTime } from "@/lib/editor/doc-utils";
import { useVideoThumbnails } from "../../hooks/useVideoThumbnails";
import { MAX_FADE_SEC, type AnyClip, type TimelineDoc, type TrackKind } from "@/lib/editor/types";
import IconButton from "../ui/IconButton";
import { sourceDuration } from "../../store/sourceDurations";
import { useTimelineUi } from "../../store/layoutPrefs";
import { TRACK_HEIGHT_PX, xOf } from "./geometry";

const FRAME = 1 / 30;

function fmtSec(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

const TRACK_COLORS: Record<TrackKind, { bg: string; border: string; text: string }> = {
  video: { bg: "bg-[#1b2410]", border: "border-editor-track-video/50", text: "text-white" },
  text: { bg: "bg-editor-track-text/75", border: "border-editor-track-text/60", text: "text-editor-bg" },
  audio: { bg: "bg-[#0d2a20]", border: "border-editor-track-audio/50", text: "text-white" },
  image: { bg: "bg-editor-track-image/70", border: "border-editor-track-image/60", text: "text-editor-bg" },
  // Unused by this component (caption cues render via the lightweight
  // CaptionTimelineClip instead) — present only to satisfy Record<TrackKind,...>.
  caption: { bg: "bg-editor-track-caption/75", border: "border-editor-track-caption/60", text: "text-editor-bg" },
  overlay: { bg: "bg-[#2a1a0d]", border: "border-editor-track-overlay/50", text: "text-white" },
};

const SNAP_PX = 8;
const DRAG_THRESHOLD_PX = 3;

type DragMode = "move" | "trim-left" | "trim-right" | "slip" | "fade-in" | "fade-out" | "volume";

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
    startY: number;
    origFade: number;
    origVolume: number;
  } | null>(null);
  // While this clip is dragged it follows the pointer exactly; otherwise
  // position changes (ripples, undo) animate.
  const [dragging, setDragging] = useState(false);
  const setSnapAt = useTimelineUi((s) => s.setSnapAt);
  const setDragTip = useTimelineUi((s) => s.setDragTip);
  const blade = useTimelineUi((s) => s.tool === "blade");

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
    // Blade: cut this clip where it was clicked.
    if (useTimelineUi.getState().tool === "blade" && mode === "move") {
      if (locked) return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const at = clip.timelineStart + (e.clientX - rect.left) / zoom;
      if (at <= clip.timelineStart + FRAME || at >= clip.timelineStart + clip.duration - FRAME) return;
      const st = useEditorStore.getState();
      select({ clipId: clip.id, track });
      st.setCurrentTime(at);
      st.splitAtPlayhead();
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
      startY: e.clientY,
      origFade: mode === "fade-in" ? ("fadeIn" in clip ? clip.fadeIn ?? 0 : 0) : mode === "fade-out" ? ("fadeOut" in clip ? clip.fadeOut ?? 0 : 0) : 0,
      origVolume: "volume" in clip ? clip.volume : 1,
    };
    capturePointer(e.currentTarget as HTMLElement, e.pointerId);
  };

  const commitRename = () => {
    // Unchanged name: no undo step, no save.
    if (renameValue !== (clip.name ?? label)) updateClip(track, clip.id, { name: renameValue }, true);
    setRenaming(false);
  };

  // The hover toolbar can appear on a hovered-but-not-yet-selected clip —
  // select() first (zustand's set/get are synchronous) so duplicateSelected/
  // deleteSelected act on the clip the user is actually pointing at.
  const duplicateThis = () => {
    select({ clipId: clip.id, track });
    duplicateSelected();
  };
  // Right-clicking a clip that is part of a multi-selection deletes the whole
  // selection, like the Delete key; otherwise just this clip.
  const deleteThis = () => {
    const st = useEditorStore.getState();
    const inSel = st.selection?.clipId === clip.id || st.extraSelection.some((x) => x.clipId === clip.id);
    if (!inSel) select({ clipId: clip.id, track });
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
      const travel = d.mode === "volume" ? Math.abs(e.clientY - d.startY) : Math.abs(e.clientX - d.startX);
      if (travel < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      setDragging(true);
    }
    const s = useEditorStore.getState();
    const deltaSec = (e.clientX - d.startX) / zoom;
    const tolerance = s.snapEnabled ? SNAP_PX / zoom : 0;
    const candidates = s.snapEnabled ? [...snapCandidates(s.doc, clip.id), s.currentTime] : [];
    // Snap with feedback: the timeline draws a line at the snap point.
    const snap = (t: number) => {
      if (!tolerance) return t;
      const v = snapTime(t, candidates, tolerance);
      if (v !== t) setSnapAt(v);
      return v;
    };
    setSnapAt(null);
    const tip = (text: string) => setDragTip({ x: e.clientX, y: e.clientY, text });

    if (d.mode === "fade-in" || d.mode === "fade-out") {
      const max = Math.min(MAX_FADE_SEC, clip.duration / 2);
      const v = Math.round(Math.min(max, Math.max(0, d.origFade + (d.mode === "fade-in" ? deltaSec : -deltaSec))) * 10) / 10;
      updateClip(track, clip.id, d.mode === "fade-in" ? { fadeIn: v || undefined } : { fadeOut: v || undefined }, false);
      tip(`${d.mode === "fade-in" ? "Fade in" : "Fade out"} ${v.toFixed(1)}s`);
      return;
    }
    if (d.mode === "volume") {
      const h = TRACK_HEIGHT_PX[track] - 6;
      const v = Math.round(Math.min(1, Math.max(0, d.origVolume - (e.clientY - d.startY) / h)) * 100) / 100;
      updateClip(track, clip.id, { volume: v }, false);
      tip(`Volume ${Math.round(v * 100)}%`);
      return;
    }

    if (d.mode === "slip") {
      // Dragging right shows earlier source (the picture follows the pointer).
      const speed = "speed" in clip && clip.speed ? clip.speed : 1;
      const len = "assetId" in clip ? sourceDuration(clip.assetId) : undefined;
      let srcIn = d.origSrcIn - deltaSec * speed;
      if (len) srcIn = Math.min(srcIn, Math.max(0, len - clip.duration * speed));
      s.slipClipTransient(track, clip.id, Math.max(0, srcIn));
      tip(`Source in ${fmtSec(Math.max(0, srcIn))}`);
    } else if (d.mode === "move") {
      let newStart = Math.max(0, d.origStart + deltaSec);
      if (tolerance) {
        // Snap either edge of the moving clip.
        const snappedStart = snapTime(newStart, candidates, tolerance);
        const snappedEnd = snapTime(newStart + d.origDuration, candidates, tolerance);
        if (snappedStart !== newStart) {
          newStart = snappedStart;
          setSnapAt(snappedStart);
        } else if (snappedEnd !== newStart + d.origDuration) {
          newStart = snappedEnd - d.origDuration;
          setSnapAt(snappedEnd);
        }
      }
      tip(`${fmtSec(newStart)} → ${fmtSec(newStart + d.origDuration)}`);
      if (clip.groupId) s.moveGroupTransient(clip.groupId, newStart - d.origStart, d.before);
      else if (track === "video") s.moveVideoClipTransient(clip.id, newStart);
      else s.moveOverlayClipTransient(track as "text" | "audio" | "image" | "overlay", clip.id, newStart);
    } else if (d.mode === "trim-left") {
      const t = snap(d.origStart + deltaSec);
      s.trimClipTransient(track, clip.id, "left", t, originClip(d.before));
      const now = (useEditorStore.getState().doc.tracks[track] as AnyClip[]).find((c) => c.id === clip.id);
      if (now) tip(`In ${fmtSec(now.timelineStart)} · ${now.duration.toFixed(2)}s`);
    } else {
      const t = snap(d.origStart + d.origDuration + deltaSec);
      s.trimClipTransient(track, clip.id, "right", t, originClip(d.before));
      const now = (useEditorStore.getState().doc.tracks[track] as AnyClip[]).find((c) => c.id === clip.id);
      if (now) tip(`Out ${fmtSec(now.timelineStart + now.duration)} · ${now.duration.toFixed(2)}s`);
    }
  };

  const onPointerUp = () => {
    if (drag.current?.moved) useEditorStore.getState().commitDrag(drag.current.before);
    drag.current = null;
    setDragging(false);
    setSnapAt(null);
    setDragTip(null);
  };

  // Keyboard: arrows nudge by a frame (Shift: a second); Enter selects.
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keys from the portaled right-click menu still bubble here through the
    // React tree; Enter on a menu row must activate the row, not this clip.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      select({ clipId: clip.id, track });
      return;
    }
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || locked || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const s = useEditorStore.getState();
    const before = structuredClone(s.doc);
    const step = (e.shiftKey ? 1 : FRAME) * (e.key === "ArrowLeft" ? -1 : 1);
    const newStart = Math.max(0, clip.timelineStart + step);
    select({ clipId: clip.id, track });
    if (track === "video") s.moveVideoClipTransient(clip.id, newStart);
    else if (track !== "caption") s.moveOverlayClipTransient(track as "text" | "audio" | "image" | "overlay", clip.id, newStart);
    s.commitDrag(before);
  };

  const colors = TRACK_COLORS[track];

  // Filmstrip: the frames are spread evenly over the whole source file, so
  // each tile shows the frame nearest the source time it covers (a clip
  // trimmed to the first 10 s used to cycle through frames from the whole
  // video). Before the source length is known, fall back to cycling.
  // Tiles keep a fixed 16:9 width (no stretching); the last one is cut off.
  const widthPx = Math.max(clip.duration * zoom, 6);
  const laneH = TRACK_HEIGHT_PX[track] - 6;
  const tileW = Math.max(24, Math.round((laneH * 16) / 9));
  const tiles = Math.max(Math.ceil(widthPx / tileW), 1);
  const srcLen = clip.type === "video" || clip.type === "overlay" ? sourceDuration(clip.assetId) : undefined;
  const frameFor = (i: number) => {
    const n = thumbnails.length;
    if ((clip.type !== "video" && clip.type !== "overlay") || !srcLen) return i % n;
    const at = Math.min(1, ((i + 0.5) * tileW) / widthPx);
    const srcT = clip.srcIn + at * clip.duration * (clip.speed ?? 1);
    return Math.min(n - 1, Math.max(0, Math.floor((srcT / srcLen) * n)));
  };
  const fadeIn = "fadeIn" in clip ? clip.fadeIn ?? 0 : 0;
  const fadeOut = "fadeOut" in clip ? clip.fadeOut ?? 0 : 0;
  const canFade = !locked && !blade && (clip.type === "video" || clip.type === "audio" || clip.type === "image" || clip.type === "overlay");
  const badges: { key: string; icon: React.ReactNode; label: string }[] = [];
  if ((clip.type === "video" || clip.type === "overlay") && clip.speed && clip.speed !== 1) badges.push({ key: "speed", icon: <span className="font-mono">{clip.speed}×</span>, label: `Speed ${clip.speed}×` });
  if (clip.type === "video" && clip.reverse) badges.push({ key: "rev", icon: <Rewind className="h-2.5 w-2.5" />, label: "Reversed" });
  if (clip.type === "video" && clip.freeze) badges.push({ key: "frz", icon: <Snowflake className="h-2.5 w-2.5" />, label: "Freeze frame" });
  if (clip.type === "video" && clip.effect && clip.effect !== "none") badges.push({ key: "fx", icon: <Sparkles className="h-2.5 w-2.5" />, label: "Effect" });
  if (clip.type === "video" && clip.filter && clip.filter !== "none") badges.push({ key: "flt", icon: <Palette className="h-2.5 w-2.5" />, label: "Filter" });
  if ((clip.type === "video" || clip.type === "overlay") && clip.muted) badges.push({ key: "mute", icon: <VolumeX className="h-2.5 w-2.5" />, label: "Muted" });
  const keyframes = clip.type === "text" || clip.type === "image" || clip.type === "overlay" ? clip.keyframes ?? [] : [];
  if (keyframes.length && !selected) badges.push({ key: "kf", icon: <Wand2 className="h-2.5 w-2.5" />, label: `${keyframes.length} keyframes` });
  const showToolbar = widthPx >= 150;

  return (
    <div
      onPointerDown={(e) => beginDrag(e, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => menu.show(e)}
      onKeyDown={onKeyDown}
      tabIndex={0}
      role="gridcell"
      aria-label={`${label}, ${fmtSec(clip.timelineStart)} to ${fmtSec(clip.timelineStart + clip.duration)}${locked ? ", locked" : ""}`}
      aria-selected={selected}
      data-clip-id={clip.id}
      data-track={track}
      className={`group/clip absolute inset-y-[3px] flex touch-none items-center overflow-hidden rounded-[6px] border shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none ${
        blade ? "cursor-crosshair" : locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"
      } ${dragging ? "z-20 shadow-editor-lg" : "editor-clip-anim"} ${colors.bg} ${colors.border} ${clip.hidden ? "opacity-40" : ""} ${
        selected ? "z-10 outline-2 outline-offset-0 outline-editor-accent shadow-editor-glow" : "focus-visible:outline-2 focus-visible:outline-editor-accent/70"
      }`}
      style={{ left: xOf(clip.timelineStart, zoom), width: widthPx }}
    >
      {/* Waveform (audio clips) */}
      {clip.type === "audio" && assetUrl && (
        <AudioWaveform url={assetUrl} srcIn={clip.srcIn} duration={clip.duration} widthPx={widthPx} />
      )}
      {/* Audio level line: drag up or down to set the volume. */}
      {clip.type === "audio" && !locked && !blade && (
        <span
          onPointerDown={(e) => beginDrag(e, "volume")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          title={`Volume ${Math.round(clip.volume * 100)}% · drag up or down`}
          className="absolute inset-x-2 z-10 flex h-2 -translate-y-1/2 cursor-ns-resize touch-none items-center"
          style={{ top: `${(1 - clip.volume) * 100}%` }}
        >
          <span className="h-px w-full bg-white/70 shadow-[0_0_2px_rgba(0,0,0,0.8)]" />
        </span>
      )}
      {/* Filmstrip thumbnails (video and overlay clips), fixed-width tiles */}
      {(track === "video" || track === "overlay") && thumbnails.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex overflow-hidden">
          {Array.from({ length: tiles }).map((_, i) => (
            <div
              key={i}
              className="h-full flex-none border-r border-black/30 bg-cover bg-center"
              style={{ width: tileW, backgroundImage: `url(${thumbnails[frameFor(i)]})` }}
            />
          ))}
        </div>
      )}
      {/* Fade ramps (drag the top corners). */}
      {fadeIn > 0 && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-[5] h-full" style={{ width: fadeIn * zoom }} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 100 L100 0 L0 0 Z" fill="rgba(0,0,0,0.45)" />
          <path d="M0 100 L100 0" stroke="rgba(255,255,255,0.6)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {fadeOut > 0 && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-[5] h-full" style={{ width: fadeOut * zoom }} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 0 L100 100 L100 0 Z" fill="rgba(0,0,0,0.45)" />
          <path d="M0 0 L100 100" stroke="rgba(255,255,255,0.6)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {canFade && widthPx >= 40 && (
        <>
          <span
            onPointerDown={(e) => beginDrag(e, "fade-in")}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            title="Drag to fade in"
            className="absolute top-0.5 z-20 h-2.5 w-2.5 -translate-x-1/2 cursor-ew-resize touch-none rounded-full border border-black/50 bg-white opacity-0 transition-opacity group-hover/clip:opacity-100"
            style={{ left: Math.max(8, fadeIn * zoom) }}
          />
          <span
            onPointerDown={(e) => beginDrag(e, "fade-out")}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            title="Drag to fade out"
            className="absolute top-0.5 z-20 h-2.5 w-2.5 translate-x-1/2 cursor-ew-resize touch-none rounded-full border border-black/50 bg-white opacity-0 transition-opacity group-hover/clip:opacity-100"
            style={{ right: Math.max(8, fadeOut * zoom) }}
          />
        </>
      )}
      {/* State badges, top right. */}
      {badges.length > 0 && widthPx >= 48 && (
        <span className="pointer-events-none absolute right-1 bottom-1 z-10 flex items-center gap-0.5">
          {badges.map((b) => (
            <span key={b.key} title={b.label} className="flex h-4 min-w-4 items-center justify-center rounded-[3px] bg-black/70 px-0.5 text-[10px] font-semibold text-white">
              {b.icon}
            </span>
          ))}
        </span>
      )}
      {/* Hover toolbar on every clip: rename/duplicate/delete/lock/hide.
          Inside the clip's right end: the clip clips its overflow, so the
          old spot above it (-top-6) showed only a dark bar over the name. */}
      {!renaming && showToolbar && !blade && (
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
          {/* A locked clip (or one on a locked track) can't be deleted, so no Delete. */}
          {!locked && <IconButton icon={<Trash2 className="h-3 w-3" />} label="Delete" size="sm" onClick={deleteThis} />}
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
      <ContextMenu surface="editor" open={menu.open} x={menu.x} y={menu.y} onClose={menu.close}>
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
        {!locked && (
          <ContextMenuItem danger icon={<Trash2 className="h-4 w-4" />} onClick={() => { menu.close(); deleteThis(); }}>
            Delete
          </ContextMenuItem>
        )}
      </ContextMenu>
      {/* Left trim handle */}
      {!locked && (
        <span
          onPointerDown={(e) => beginDrag(e, "trim-left")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="group absolute inset-y-0 left-0 z-10 flex w-2 cursor-ew-resize touch-none items-center"
          aria-label="Trim start"
        >
          <span className="h-full w-[3px] rounded-l-[4px] bg-white/0 transition-colors group-hover:bg-white/85" />
        </span>
      )}
      {!renaming && (track === "video" || track === "overlay" || track === "audio") ? (
        <span className={`pointer-events-none absolute left-1.5 top-1 z-10 flex max-w-[calc(100%-12px)] items-center gap-1 truncate rounded-[3px] bg-black/75 px-1.5 py-px text-[11px] font-medium text-white transition-opacity ${selected || widthPx > 220 ? "opacity-100" : "opacity-0 group-hover/clip:opacity-100"}`}>
          <span className="truncate">{track === "audio" ? label : assetName ?? label}</span>
          <span className="hidden flex-shrink-0 font-mono text-white/60 group-hover/clip:inline">{clip.duration.toFixed(1)}s</span>
        </span>
      ) : renaming ? (
        <input
          autoFocus
          aria-label="Clip name"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            else if (e.key === "Escape") setRenaming(false);
          }}
          className="pointer-events-auto absolute left-1.5 z-10 w-[calc(100%-12px)] rounded-editor-sm border border-editor-accent bg-editor-elevated px-1 py-0.5 text-[11px] font-semibold text-editor-text outline-none"
        />
      ) : (
        <span className={`pointer-events-none flex min-w-0 items-center gap-1 truncate px-2.5 text-[11px] font-semibold ${colors.text}`}>
          {clip.type === "text" ? <Type className="h-3 w-3 flex-shrink-0 opacity-70" /> : clip.type === "image" ? <ImageIcon className="h-3 w-3 flex-shrink-0 opacity-70" /> : null}
          <span className="truncate">{label}</span>
        </span>
      )}
      {/* Right trim handle */}
      {!locked && (
        <span
          onPointerDown={(e) => beginDrag(e, "trim-right")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="group absolute inset-y-0 right-0 z-10 flex w-2 cursor-ew-resize touch-none items-center justify-end"
          aria-label="Trim end"
        >
          <span className="h-full w-[3px] rounded-r-[4px] bg-white/0 transition-colors group-hover:bg-white/85" />
        </span>
      )}
      {/* Keyframe diamonds (text, image and overlay clips). */}
      {selected && keyframes.length > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-2 bg-black/40" />
      )}
      {selected && keyframes.map((k) => (
        <span
          key={k.t}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[1px] z-10 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border border-black/50 bg-warning"
          style={{ left: k.t * zoom }}
        />
      ))}
    </div>
  );
}
