"use client";

// The playhead, in two parts that share one clock (UI overhaul U1): the
// handle lives in the sticky ruler, the line runs down the lanes. Both move
// via a rAF-driven transform (no React re-render per frame). The line also
// keeps the playhead in view while playing.

import React, { useEffect, useRef } from "react";
import { useEditorStore } from "../../store/editorStore";
import { useScrub } from "./useScrub";
import { TRACK_HEADER_PX, xOf } from "./geometry";

/** While playing, page the view once the playhead is this close to the right edge. */
const FOLLOW_EDGE_PX = 40;

function fmtTip(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

export function PlayheadHead({ zoom, scrollRef }: { zoom: number; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const scrub = useScrub(zoom, scrollRef);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = useEditorStore.getState().currentTime;
      if (ref.current) ref.current.style.transform = `translateX(${xOf(t, zoom)}px)`;
      if (tipRef.current) tipRef.current.textContent = fmtTip(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [zoom]);

  return (
    <div ref={ref} className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0">
      <div
        className="group/ph pointer-events-auto absolute bottom-0 -left-[6px] flex h-4 w-3 cursor-ew-resize touch-none flex-col items-center"
        {...scrub.handlers}
        aria-hidden="true"
      >
        <span className="h-3 w-3 rounded-[3px] rounded-b-none bg-editor-accent shadow-editor-glow" />
        <span className="h-0 w-0 border-x-[6px] border-t-[4px] border-x-transparent border-t-editor-accent" />
        <span
          ref={tipRef}
          className="pointer-events-none absolute bottom-full mb-1 hidden whitespace-nowrap rounded-[4px] bg-editor-accent px-1 py-px font-mono text-[10.5px] font-semibold text-editor-bg group-active/ph:block"
        />
      </div>
      <div className="absolute bottom-0 h-2 w-px bg-editor-accent" />
    </div>
  );
}

export default function PlayheadLine({ zoom, scrollRef }: { zoom: number; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const lineRef = useRef<HTMLDivElement>(null);
  const scrub = useScrub(zoom, scrollRef);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = lineRef.current;
      if (el) {
        const { currentTime: t, playing } = useEditorStore.getState();
        const x = xOf(t, zoom);
        el.style.transform = `translateX(${x}px)`;
        const scroller = scrollRef.current;
        if (playing && scroller && !scrub.active()) {
          // Lane coordinates visible right now (the header column is sticky).
          const left = scroller.scrollLeft;
          const right = left + scroller.clientWidth - TRACK_HEADER_PX;
          if (x > right - FOLLOW_EDGE_PX || x < left) scroller.scrollLeft = Math.max(0, x - FOLLOW_EDGE_PX);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [zoom, scrollRef, scrub]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 z-10"
      style={{ left: TRACK_HEADER_PX }}
    >
      <div ref={lineRef} className="absolute inset-y-0 left-0 w-px bg-editor-accent shadow-[0_0_6px_rgba(32,214,138,0.6)]" />
    </div>
  );
}
