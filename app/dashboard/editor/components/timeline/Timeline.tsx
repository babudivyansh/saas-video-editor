"use client";

// Bottom timeline dock (UI overhaul U1): toolbar, then ONE scroller holding a
// sticky ruler row and lane rows whose header cells are sticky on the left.
// One scroller for both axes keeps headers level with their lanes and the
// ruler in view while the lanes scroll. Time↔pixel: geometry.ts (xOf/tOf),
// with second 0 TIMELINE_ORIGIN_PX into the lanes.

import { capturePointer } from "../../hooks/capturePointer";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutPrefs, useTimelineUi } from "../../store/layoutPrefs";
import { docDuration } from "@/lib/editor/doc-utils";
import type { TimelineDoc, TrackKind } from "@/lib/editor/types";
import TimeRuler from "./TimeRuler";
import TimelineTrack from "./TimelineTrack";
import CaptionTrack from "./CaptionTrack";
import TrackHeader from "./TrackHeader";
import PlayheadLine, { PlayheadHead } from "./Playhead";
import EditToolbar from "../EditToolbar";
import { useScrub } from "./useScrub";
import { RULER_PX, TRACK_HEADER_PX, TRACK_HEIGHT_PX, ZOOM_FIT_EVENT, fitZoom, timeAtClientX, xOf } from "./geometry";
import { ASSET_DRAG_MIME, addAssetToTimeline } from "../panels/shared/addAssetToTimeline";
import type { AssetRow } from "../panels/shared/assetData";
import { showPanelToast } from "../ui/PanelToast";

type Row = { key: string; kind: TrackKind; label: string; lane?: number; switches?: boolean; main?: boolean; count: number };

/** The lanes on show: the main video lane always, the rest when they hold clips (or "Show empty tracks"). */
export function timelineRows(tracks: TimelineDoc["tracks"], showEmpty: boolean): Row[] {
  const laneCount = Math.max(1, ...tracks.overlay.map((o) => o.lane + 1));
  const rows: Row[] = [];
  const show = (n: number) => n > 0 || showEmpty;
  if (show(tracks.overlay.length)) {
    for (let lane = laneCount - 1; lane >= 0; lane--) {
      const n = tracks.overlay.filter((o) => o.lane === lane).length;
      rows.push({ key: `overlay-${lane}`, kind: "overlay", lane, label: laneCount > 1 ? `Overlay ${lane + 1}` : "Overlay", switches: lane === laneCount - 1, count: n });
    }
  }
  if (show(tracks.text.length)) rows.push({ key: "text", kind: "text", label: "Text", count: tracks.text.length });
  if (show(tracks.image.length)) rows.push({ key: "image", kind: "image", label: "Image", count: tracks.image.length });
  rows.push({ key: "video", kind: "video", label: "Video", main: true, count: tracks.video.length });
  if (show(tracks.audio.length)) rows.push({ key: "audio", kind: "audio", label: "Audio", count: tracks.audio.length });
  if (show(tracks.caption.length)) rows.push({ key: "caption", kind: "caption", label: "Captions", count: tracks.caption.length });
  return rows;
}

/**
 * The timeline's natural height (round 2, R4): toolbar, ruler and its lanes
 * plus room to drop a new track. The dock never grows past this, so empty
 * timeline space goes to the player instead.
 */
export function timelineNaturalHeight(tracks: TimelineDoc["tracks"], showEmpty: boolean): number {
  const lanes = timelineRows(tracks, showEmpty).reduce((h, r) => h + TRACK_HEIGHT_PX[r.kind] + 6, 0);
  return 36 + RULER_PX + 8 + lanes + 64;
}

export default function Timeline() {
  const doc = useEditorStore((s) => s.doc);
  const zoom = useEditorStore((s) => s.zoom);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const select = useEditorStore((s) => s.select);
  const showEmpty = useLayoutPrefs((s) => s.showEmptyTracks);
  const snapAt = useTimelineUi((s) => s.snapAt);
  const dragTip = useTimelineUi((s) => s.dragTip);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Feeds CaptionTrack's viewport windowing — recomputed on scroll/resize.
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewportWidth(Math.max(0, el.clientWidth - TRACK_HEADER_PX)));
    ro.observe(el);
    setViewportWidth(Math.max(0, el.clientWidth - TRACK_HEADER_PX));
    return () => ro.disconnect();
  }, []);

  const length = docDuration(doc);
  const total = Math.max(length, 10);
  const laneWidth = xOf(total, zoom) + 240; // trailing space to drop clips into

  const scrub = useScrub(zoom, scrollRef);

  // Lanes: the main video lane always; the rest only when they hold clips
  // (CapCut) unless "Show empty tracks" is on.
  const rows = timelineRows(doc.tracks, showEmpty);

  // Box select: a drag on empty lane space draws a rectangle; on release every
  // clip it touches is selected (the first as primary).
  const lanesRef = useRef<HTMLDivElement>(null);
  const marqueeStart = useRef<{ x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  // Clicking empty lane space moves the playhead there and clears the
  // selection. Clips stop pointer-down propagation, so this only sees presses
  // on the lane background (buttons like the transition chips are skipped).
  const onLanePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, [role=rowheader]")) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    setCurrentTime(timeAtClientX(e.clientX, scroller, zoom));
    select(null);
    marqueeStart.current = { x: e.clientX, y: e.clientY };
    capturePointer(e.currentTarget as HTMLElement, e.pointerId);
  };

  const onLanePointerMove = (e: React.PointerEvent) => {
    const start = marqueeStart.current;
    if (!start) return;
    if (!marquee && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
    setMarquee({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY });
    const r = lanesRef.current?.getBoundingClientRect();
    if (r) {
      setMarqueeBox({
        left: Math.min(start.x, e.clientX) - r.left,
        top: Math.min(start.y, e.clientY) - r.top,
        width: Math.abs(e.clientX - start.x),
        height: Math.abs(e.clientY - start.y),
      });
    }
  };

  const onLanePointerUp = () => {
    const m = marquee;
    marqueeStart.current = null;
    setMarquee(null);
    setMarqueeBox(null);
    if (!m || !lanesRef.current) return;
    const left = Math.min(m.x0, m.x1), right = Math.max(m.x0, m.x1);
    const top = Math.min(m.y0, m.y1), bottom = Math.max(m.y0, m.y1);
    const hits: { clipId: string; track: TrackKind }[] = [];
    lanesRef.current.querySelectorAll<HTMLElement>("[data-clip-id]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom) {
        hits.push({ clipId: el.dataset.clipId!, track: el.dataset.track as TrackKind });
      }
    });
    if (hits.length === 0) return;
    const s = useEditorStore.getState();
    s.select(hits[0]);
    for (const h of hits.slice(1)) s.toggleSelect(h);
  };

  // Zooming keeps an anchor time where it is on screen: the pointer for a
  // wheel zoom, otherwise the playhead.
  const prevZoom = useRef(zoom);
  const wheelAnchor = useRef<number | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const old = prevZoom.current;
    prevZoom.current = zoom;
    if (!scroller || old === zoom) return;
    const t = wheelAnchor.current ?? useEditorStore.getState().currentTime;
    wheelAnchor.current = null;
    const screenX = xOf(t, old) - scroller.scrollLeft;
    scroller.scrollLeft = Math.max(0, xOf(t, zoom) - screenX);
  }, [zoom]);

  // Ctrl/⌘ + wheel (and trackpad pinch, which browsers report as ctrl+wheel)
  // zooms around the pointer. Needs a non-passive listener to stop page zoom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const s = useEditorStore.getState();
      wheelAnchor.current = timeAtClientX(e.clientX, el, s.zoom);
      s.setZoom(s.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomToFit = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const s = useEditorStore.getState();
    s.setZoom(fitZoom(docDuration(s.doc) || 10, el.clientWidth - TRACK_HEADER_PX));
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollLeft = 0;
    });
  }, []);
  useEffect(() => {
    window.addEventListener(ZOOM_FIT_EVENT, zoomToFit);
    return () => window.removeEventListener(ZOOM_FIT_EVENT, zoomToFit);
  }, [zoomToFit]);

  // Library → timeline drag and drop (U4): video lands on the main lane
  // (or as an overlay when dropped on an overlay row), audio and images at
  // the drop time.
  const [dropHint, setDropHint] = useState<{ key: string; t: number } | null>(null);
  const rowAt = (target: EventTarget | null) => (target as HTMLElement | null)?.closest<HTMLElement>("[data-row]")?.dataset.row ?? null;
  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(ASSET_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const scroller = scrollRef.current;
    if (!scroller) return;
    setDropHint({ key: rowAt(e.target) ?? "video", t: timeAtClientX(e.clientX, scroller, zoom) });
  };
  const onDrop = async (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData(ASSET_DRAG_MIME);
    setDropHint(null);
    if (!raw) return;
    e.preventDefault();
    const scroller = scrollRef.current;
    if (!scroller) return;
    const t = timeAtClientX(e.clientX, scroller, zoom);
    try {
      const asset = JSON.parse(raw) as AssetRow;
      const onOverlay = (rowAt(e.target) ?? "").startsWith("overlay");
      await addAssetToTimeline(asset, { at: t, asOverlay: asset.kind === "video" && onOverlay });
    } catch {
      showPanelToast("Couldn't add that file");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditToolbar onZoomToFit={zoomToFit} />

      <div
        ref={scrollRef}
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropHint(null);
        }}
        onDrop={onDrop}
        role="grid"
        aria-label="Timeline"
        className="editor-scroll relative min-h-0 flex-1 overflow-auto bg-editor-bg"
      >
        <div className="relative flex min-h-full flex-col" style={{ width: TRACK_HEADER_PX + laneWidth, minWidth: "100%" }}>
          {/* Ruler row: sticky on top; its corner cell sticky on the left. */}
          <div className="sticky top-0 z-30 flex border-b border-editor-border bg-editor-panel" style={{ height: RULER_PX }}>
            <div className="sticky left-0 z-20 flex flex-shrink-0 items-center border-r border-editor-border bg-editor-panel px-2.5 font-mono text-[11px] tabular-nums text-editor-text-faint" style={{ width: TRACK_HEADER_PX }}>
              {rows.length} track{rows.length === 1 ? "" : "s"}
            </div>
            <div className="relative flex-1 touch-none" {...scrub.handlers}>
              <TimeRuler totalSeconds={total} zoom={zoom} />
              <PlayheadHead zoom={zoom} scrollRef={scrollRef} />
            </div>
          </div>

          <div
            ref={lanesRef}
            className="relative flex flex-1 flex-col py-1"
            onPointerDown={onLanePointerDown}
            onPointerMove={onLanePointerMove}
            onPointerUp={onLanePointerUp}
            onPointerCancel={onLanePointerUp}
          >
            {rows.map((row) => (
              <div key={row.key} role="row" data-row={row.key} className="flex">
                <TrackHeader kind={row.kind} label={row.label} heightPx={TRACK_HEIGHT_PX[row.kind]} switches={row.switches ?? true} main={row.main} clipCount={row.count} />
                <div className={`relative flex-1 py-[3px] pr-2 ${dropHint?.key === row.key ? "[&>.editor-lane]:outline [&>.editor-lane]:outline-1 [&>.editor-lane]:outline-editor-accent/70" : ""}`}>
                  {row.kind === "caption" ? (
                    <CaptionTrack scrollLeft={scrollLeft} viewportWidth={viewportWidth} />
                  ) : (
                    <TimelineTrack kind={row.kind} lane={row.lane} />
                  )}
                </div>
              </div>
            ))}
            {/* Header column filler under the last row, so the column runs to the bottom. */}
            <div className="sticky left-0 z-20 min-h-6 flex-1 border-r border-editor-border bg-editor-panel" style={{ width: TRACK_HEADER_PX }} />

            {marqueeBox && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-30 rounded-[4px] border border-editor-accent bg-editor-accent/10"
                style={marqueeBox}
              />
            )}
            {/* Snap line while a drag is snapped. */}
            {snapAt !== null && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-px bg-sky-300" style={{ left: TRACK_HEADER_PX + xOf(snapAt, zoom) }} />
            )}
            {/* Drop position while dragging media from the library. */}
            {dropHint && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-editor-accent/80" style={{ left: TRACK_HEADER_PX + xOf(dropHint.t, zoom) }} />
            )}
            <PlayheadLine zoom={zoom} scrollRef={scrollRef} />
          </div>
        </div>
      </div>

      {/* Readout beside the pointer during a drag or trim. */}
      {dragTip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[120] -translate-x-1/2 rounded-[4px] border border-editor-border-strong bg-editor-elevated px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-editor-text shadow-editor-md"
          style={{ left: dragTip.x, top: dragTip.y - 30 }}
        >
          {dragTip.text}
        </div>
      )}
    </div>
  );
}

