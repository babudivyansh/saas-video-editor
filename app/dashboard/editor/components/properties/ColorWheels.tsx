"use client";

// Colour wheels — shadows, midtones, highlights (editor Phase 9). Drag the
// dot: its angle is the colour that tone range is pushed toward, its distance
// from the centre the strength. Exported as one colorbalance (video-look.ts)
// that the GPU preview runs from the same numbers; double-click resets.

import { capturePointer } from "../../hooks/capturePointer";
import React, { useRef } from "react";
import type { ColorGrade, GradeWheel } from "@/lib/editor/types";
import { Button, PropertyCard } from "../ui";

const SIZE = 76;

function Wheel({ label, value, onChange }: { label: string; value: GradeWheel | undefined; onChange: (w: GradeWheel | undefined) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const amount = value?.amount ?? 0;
  const hue = value?.hue ?? 0;
  // 0° = red at the top, clockwise, matching the conic gradient below.
  const rad = ((hue - 90) * Math.PI) / 180;
  const dotX = SIZE / 2 + Math.cos(rad) * amount * (SIZE / 2 - 6);
  const dotY = SIZE / 2 + Math.sin(rad) * amount * (SIZE / 2 - 6);

  const setFrom = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const a = Math.min(1, Math.hypot(dx, dy) / (r.width / 2 - 6));
    let h = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (h < 0) h += 360;
    onChange(a < 0.04 ? undefined : { hue: Math.round(h) % 360, amount: Math.round(a * 100) / 100 });
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        ref={ref}
        role="slider"
        aria-label={`${label} colour`}
        aria-valuetext={amount ? `${Math.round(hue)}°, ${Math.round(amount * 100)}%` : "neutral"}
        aria-valuenow={Math.round(amount * 100)}
        tabIndex={0}
        onPointerDown={(e) => {
          dragging.current = true;
          capturePointer(e.target as HTMLElement, e.pointerId);
          setFrom(e);
        }}
        onPointerMove={(e) => dragging.current && setFrom(e)}
        onPointerUp={() => (dragging.current = false)}
        onDoubleClick={() => onChange(undefined)}
        className="relative cursor-crosshair touch-none rounded-full border border-editor-border-strong"
        style={{
          width: SIZE,
          height: SIZE,
          background: "radial-gradient(circle, rgba(128,128,128,1) 0%, rgba(128,128,128,0) 70%), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
        }}
      >
        <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/40 shadow"
          style={{ left: dotX, top: dotY }}
        />
      </div>
      <span className="text-[11px] font-medium text-editor-text-muted">{label}</span>
    </div>
  );
}

export default function ColorWheels({ grade, onChange }: { grade: ColorGrade | undefined; onChange: (g: ColorGrade | undefined) => void }) {
  const set = (k: keyof ColorGrade, w: GradeWheel | undefined) => {
    const next: ColorGrade = { ...(grade ?? {}) };
    if (w) next[k] = w;
    else delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <PropertyCard
      title="Colour wheels"
      trailing={grade ? <Button variant="ghost" size="sm" onClick={() => onChange(undefined)}>Reset</Button> : undefined}
    >
      <div className="flex justify-between gap-1">
        <Wheel label="Shadows" value={grade?.shadows} onChange={(w) => set("shadows", w)} />
        <Wheel label="Midtones" value={grade?.mids} onChange={(w) => set("mids", w)} />
        <Wheel label="Highlights" value={grade?.highlights} onChange={(w) => set("highlights", w)} />
      </div>
      <p className="text-[11px] leading-snug text-editor-text-faint">
        Drag toward a colour to tint that range; further out is stronger. Double-click a wheel to reset it. Shows in the GPU preview and the export.
      </p>
    </PropertyCard>
  );
}
