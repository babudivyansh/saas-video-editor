"use client";

// Tick ruler above the lanes (sticky, UI overhaul U1). Major ticks carry a
// label, minor ticks sit between them; tick spacing adapts to zoom so labels
// never crowd. Second 0 is TIMELINE_ORIGIN_PX in, so its label is readable.

import React from "react";
import { useEditorStore } from "../../store/editorStore";
import { xOf } from "./geometry";

const FPS_TICKS = 30;

function tickInterval(zoom: number): number {
  // Aim for a label roughly every 90px.
  const targetSec = 90 / zoom;
  const steps = [1 / FPS_TICKS * 5, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  for (const s of steps) if (s >= targetSec) return s;
  return 600;
}

export function fmtRulerLabel(t: number, interval: number): string {
  const whole = Math.floor(t + 1e-6);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const base = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  if (interval >= 1) return base;
  // Below a second, show frames.
  const f = Math.round((t - whole) * FPS_TICKS);
  return f === 0 ? base : `${f}f`;
}

export default function TimeRuler({ totalSeconds, zoom }: { totalSeconds: number; zoom: number }) {
  const interval = tickInterval(zoom);
  const minor = interval / (interval >= 1 ? 5 : 2);
  const majors: number[] = [];
  for (let t = 0; t <= totalSeconds + interval; t += interval) majors.push(Math.round(t * 1000) / 1000);
  const minors: number[] = [];
  for (let t = 0; t <= totalSeconds + interval; t += minor) {
    const r = Math.round(t * 1000) / 1000;
    if (Math.abs(r / interval - Math.round(r / interval)) > 1e-6) minors.push(r);
  }
  const markers = useEditorStore((s) => s.doc.markers);
  const range = useEditorStore((s) => s.doc.range);
  const removeMarker = useEditorStore((s) => s.removeMarker);

  return (
    <div className="relative h-full cursor-pointer select-none">
      {minors.map((t) => (
        <span key={`m${t}`} className="absolute bottom-0 h-1.5 w-px bg-white/10" style={{ left: xOf(t, zoom) }} />
      ))}
      {majors.map((t) => (
        <div key={t} className="absolute bottom-0 top-0 flex items-end" style={{ left: xOf(t, zoom) }}>
          <span className="h-2.5 w-px bg-white/25" />
          <span className="absolute top-1.5 left-1 whitespace-nowrap font-mono text-[9.5px] tabular-nums text-editor-text-faint">
            {fmtRulerLabel(t, interval)}
          </span>
        </div>
      ))}
      {/* In/out range (I / O, Alt+X clears). */}
      {range && (
        <div
          aria-label={`Range ${range.start.toFixed(2)}–${range.end.toFixed(2)} s`}
          className="pointer-events-none absolute inset-y-0 border-x-2 border-editor-accent bg-editor-accent/15"
          style={{ left: xOf(range.start, zoom), width: (range.end - range.start) * zoom }}
        />
      )}
      {/* Markers (M toggles one at the playhead). Double-click removes one. */}
      {markers?.map((m) => (
        <button
          key={m.id}
          type="button"
          title={m.label ? `${m.label} · double-click to remove` : "Marker · double-click to remove"}
          aria-label={`Marker at ${m.t.toFixed(2)} s`}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={() => removeMarker(m.id)}
          className="absolute top-0.5 z-10 h-2.5 w-2.5 -translate-x-1/2 cursor-pointer rotate-45 rounded-[2px] border border-black/40 bg-warning"
          style={{ left: xOf(m.t, zoom), ...(m.color ? { background: m.color } : {}) }}
        />
      ))}
    </div>
  );
}
