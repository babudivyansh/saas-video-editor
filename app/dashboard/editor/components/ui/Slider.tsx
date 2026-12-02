"use client";

import FieldRow from "./FieldRow";
import { SLIDER_THUMB_CLASSES, sliderTrackStyle } from "./sliderStyles";

/** The readout beside the track: degrees and seconds by the label's unit, else a percentage. */
function formatValue(label: string, value: number): string {
  if (label.includes("(°)")) return `${Math.round(value)}°`;
  if (label.includes("(s)")) return `${value.toFixed(1)}s`;
  return `${Math.round(value * 100)}%`;
}

export default function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
}) {
  return (
    <FieldRow label={label}>
      <span className="flex items-center gap-2">
        <input
          type="range"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          style={sliderTrackStyle(value, min, max)}
          className={`h-1.5 w-24 cursor-pointer appearance-none rounded-editor-full border border-editor-border outline-none focus-visible:ring-2 focus-visible:ring-editor-accent focus-visible:ring-offset-1 focus-visible:ring-offset-editor-bg ${SLIDER_THUMB_CLASSES}`}
        />
        <span className="w-9 text-right text-[10px] tabular-nums text-editor-text-muted">{formatValue(label, value)}</span>
      </span>
    </FieldRow>
  );
}
