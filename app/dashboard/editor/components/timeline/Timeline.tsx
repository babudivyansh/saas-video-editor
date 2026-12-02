"use client";

// Bottom timeline dock: toolbar + [frozen track headers | ruler + tracks +
// playhead, scrollable together]. Time↔pixel mapping is linear: x = t * zoom
// (px/second).

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { docDuration } from "@/lib/editor/doc-utils";
import type { TrackKind } from "@/lib/editor/types";
import { IconButton } from "../ui";
import { SLIDER_THUMB_CLASSES, sliderTrackStyle } from "../ui/sliderStyles";
import TimeRuler from "./TimeRuler";
import TimelineTrack, { TRACK_HEIGHT } from "./TimelineTrack";
import CaptionTrack from "./CaptionTrack";
import TrackHeader from "./TrackHeader";
import Playhead from "./Playhead";
import EditToolbar from "../EditToolbar";
import { useScrub } from "./useScrub";

function fmtLength(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const TRACKS = [
  { kind: "video" as const, label: "Video" },
  { kind: "image" as const, label: "Image" },
  { kind: "text" as const, label: "Text" },
  { kind: "audio" as const, label: "Audio" },
];

const HEIGHT_KEY = "clipiro.editor.timelineHeight";
const MIN_HEIGHT = 160;

/**
 * The timeline's height on desktop, dragged from its top edge (CapCut-style)
 * and remembered. The fixed 240px showed barely three lanes on a laptop.
 * null = the default (CSS md:h-60).
 */
function useTimelineHeight() {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(HEIGHT_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a client-only preference after mount
    if (saved >= MIN_HEIGHT) setHeight(saved);
  }, []);
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const root = e.currentTarget.parentElement;
    if (!root) return;
    const startY = e.clientY;
    const startH = root.getBoundingClientRect().height;
    const max = Math.max(MIN_HEIGHT, window.innerHeight * 0.7);
    let last = startH;
    const move = (ev: PointerEvent) => {
      last = Math.round(Math.min(max, Math.max(MIN_HEIGHT, startH + (startY - ev.clientY))));
      setHeight(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      window.localStorage.setItem(HEIGHT_KEY, String(last));
    };
    document.body.style.cursor = "row-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const reset = () => {
    setHeight(null);
    window.localStorage.removeItem(HEIGHT_KEY);
  };
  return { height, startDrag, reset };
}

export default function Timeline() {
  const resize = useTimelineHeight();
  const doc = useEditorStore((s) => s.doc);
  const zoom = useEditorStore((s) => s.zoom);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const select = useEditorStore((s) => s.select);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Feeds CaptionTrack's viewport time-range windowing — recomputed on
  // scroll/resize, same ResizeObserver pattern PreviewStage.tsx uses for stageH.
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewportWidth(el.clientWidth));
    ro.observe(el);
    setViewportWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const total = Math.max(docDuration(doc), 10);
  const clipCount = doc.tracks.video.length + doc.tracks.text.length + doc.tracks.audio.length + doc.tracks.image.length + doc.tracks.overlay.length;
  const contentWidth = total * zoom + 240; // trailing space to drop clips into

  const scrub = useScrub(zoom, scrollRef);

  // One row per overlay lane in use (top lane drawn first), at least one.
  const laneCount = Math.max(1, ...doc.tracks.overlay.map((o) => o.lane + 1));
  const overlayLanes = Array.from({ length: laneCount }, (_, i) => laneCount - 1 - i);

  // Box select: a drag on empty lane space draws a rectangle; on release every
  // clip it touches is selected (the first as primary).
  const lanesRef = useRef<HTMLDivElement>(null);
  const marqueeStart = useRef<{ x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // The same rectangle in the lanes' own coordinates, for drawing.
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  // Clicking empty lane space moves the playhead there and clears the
  // selection. Clips stop pointer-down propagation, so this only sees presses
  // on the lane background (buttons like the transition chips are skipped).
  const onLanePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input")) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    setCurrentTime((e.clientX - rect.left + scroller.scrollLeft) / zoom);
    select(null);
    marqueeStart.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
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


  // Zooming keeps the playhead where it is on screen instead of letting the
  // view drift away from it.
  const prevZoom = useRef(zoom);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const old = prevZoom.current;
    prevZoom.current = zoom;
    if (!scroller || old === zoom) return;
    const t = useEditorStore.getState().currentTime;
    const screenX = t * old - scroller.scrollLeft;
    scroller.scrollLeft = Math.max(0, t * zoom - screenX);
  }, [zoom]);

  // Ctrl/⌘ + wheel (and trackpad pinch, which browsers report as ctrl+wheel)
  // zooms the timeline. Needs a non-passive listener to stop the page zoom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const s = useEditorStore.getState();
      s.setZoom(s.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      className="relative flex h-44 flex-shrink-0 flex-col border-t md:h-60 md:[height:var(--tl-h,15rem)] border-editor-border bg-editor-panel"
      style={resize.height ? ({ "--tl-h": `${resize.height}px` } as React.CSSProperties) : undefined}
    >
      {/* Drag to resize (desktop); double-click restores the default. */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline"
        title="Drag to resize the timeline · double-click to reset"
        onPointerDown={resize.startDrag}
        onDoubleClick={resize.reset}
        className="absolute inset-x-0 -top-1 z-40 hidden h-2 cursor-row-resize after:absolute after:inset-x-0 after:top-1 after:h-px after:bg-transparent after:transition-colors hover:after:bg-editor-accent md:block"
      />
      {/* Toolbar: edit tools left, zoom right */}
      <div className="flex h-10 flex-shrink-0 items-center justify-between border-b border-editor-border px-3">
        <EditToolbar />
        {/* On a phone the slider is hidden (−/+ remain): the row was wider
            than the screen and pushed Zoom in off the edge. */}
        <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">
          <span className="mr-2 hidden whitespace-nowrap rounded-editor-full border border-editor-border px-2 py-0.5 font-mono text-[11px] text-editor-text-muted md:inline">
            {clipCount} clip{clipCount === 1 ? "" : "s"} · {fmtLength(docDuration(doc))}
          </span>
          <IconButton icon={<ZoomOut className="h-3.5 w-3.5" />} label="Zoom out" size="sm" onClick={() => setZoom(zoom - 20)} />
          <input
            type="range"
            min={10}
            max={300}
            value={zoom}
            onChange={(e) => setZoom(parseInt(e.target.value))}
            style={sliderTrackStyle(zoom, 10, 300)}
            className={`hidden h-1.5 w-24 cursor-pointer appearance-none sm:block rounded-editor-full border border-editor-border outline-none focus-visible:ring-2 focus-visible:ring-editor-accent focus-visible:ring-offset-1 focus-visible:ring-offset-editor-bg ${SLIDER_THUMB_CLASSES}`}
            aria-label="Timeline zoom"
          />
          <IconButton icon={<ZoomIn className="h-3.5 w-3.5" />} label="Zoom in" size="sm" onClick={() => setZoom(zoom + 20)} />
        </div>
      </div>

      {/* Track area: frozen headers column + scrollable ruler/tracks/playhead.
          Scrolls vertically as a whole when the tracks don't fit (the
          shorter phone timeline), so headers stay level with their lanes. */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="flex min-h-full">
        <div className="flex flex-shrink-0 flex-col border-r border-editor-border bg-editor-panel">
          <div className="h-6 w-[5.25rem] flex-shrink-0" />
          <div className="flex flex-col gap-1 py-1">
            {overlayLanes.map((lane, i) => (
              <TrackHeader
                key={`overlay-${lane}`}
                kind="overlay"
                label={laneCount > 1 ? `Overlay ${lane + 1}` : "Overlay"}
                height={TRACK_HEIGHT.overlay}
                switches={i === 0}
              />
            ))}
            {TRACKS.map((t) => (
              <TrackHeader key={t.kind} kind={t.kind} label={t.label} height={TRACK_HEIGHT[t.kind]} />
            ))}
            <TrackHeader kind="caption" label="Caption" height={TRACK_HEIGHT.caption} />
          </div>
        </div>

        <div
          ref={scrollRef}
          onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
          className="relative flex-1 overflow-x-auto overflow-y-hidden bg-editor-bg"
        >
          <div className="relative" style={{ width: contentWidth, minWidth: "100%" }}>
            <div className="touch-none" {...scrub.handlers}>
              <TimeRuler totalSeconds={total} zoom={zoom} />
            </div>
            <div
              ref={lanesRef}
              className="relative flex flex-col gap-1 py-1"
              onPointerDown={onLanePointerDown}
              onPointerMove={onLanePointerMove}
              onPointerUp={onLanePointerUp}
              onPointerCancel={onLanePointerUp}
            >
              {overlayLanes.map((lane) => (
                <TimelineTrack key={`overlay-${lane}`} kind="overlay" lane={lane} />
              ))}
              {TRACKS.map((t) => (
                <TimelineTrack key={t.kind} kind={t.kind} />
              ))}
              {marqueeBox && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute z-30 rounded-editor-sm border border-editor-accent bg-editor-accent/10"
                  style={marqueeBox}
                />
              )}
              <CaptionTrack scrollLeft={scrollLeft} viewportWidth={viewportWidth} />
            </div>
            <Playhead zoom={zoom} scrollRef={scrollRef} />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
