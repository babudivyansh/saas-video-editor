"use client";

// Slider + typed number (UI overhaul U0). The readout beside the track is an
// input: type an exact value, Enter or blur commits it, Escape restores it.
// The unit comes from the label — "(°)" degrees, "(s)" seconds, otherwise a
// percentage of a 0–1 style value — or from `unit`. Double-clicking the track
// resets to `defaultValue` when one is given.

import React, { useState } from "react";
import FieldRow from "./FieldRow";
import { SLIDER_THUMB_CLASSES, sliderTrackStyle } from "./sliderStyles";

type Unit = "%" | "°" | "s" | "×" | "";

function unitFor(label: string, unit?: Unit): Unit {
  if (unit !== undefined) return unit;
  if (label.includes("(°)")) return "°";
  if (label.includes("(s)")) return "s";
  return "%";
}

/** Store value → the number shown. */
function toDisplay(v: number, u: Unit): number {
  if (u === "%") return Math.round(v * 100);
  if (u === "s") return Math.round(v * 10) / 10;
  if (u === "°") return Math.round(v);
  return Math.round(v * 100) / 100;
}

/** Typed number → store value. */
const fromDisplay = (n: number, u: Unit) => (u === "%" ? n / 100 : n);

/** The readout text for a value, as the label's unit shows it. */
export function formatSliderValue(label: string, value: number, unit?: Unit): string {
  const u = unitFor(label, unit);
  const n = toDisplay(value, u);
  return u === "s" ? `${n.toFixed(1)}s` : `${n}${u}`;
}

export default function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  defaultValue,
  unit,
  keyframe,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  /** Double-click the track to return here. */
  defaultValue?: number;
  unit?: Unit;
  /** A ◆ toggle for the keyframe at the playhead (properties that animate). */
  keyframe?: { on: boolean; onToggle: () => void; disabled?: boolean };
}) {
  const u = unitFor(label, unit);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(toDisplay(value, u));

  const commit = () => {
    if (draft === null) return;
    const n = parseFloat(draft);
    setDraft(null);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, fromDisplay(n, u))));
  };

  return (
    <FieldRow stretch label={label.replace(/\s*\((°|s)\)$/, "")}>
      <span className="flex w-full min-w-0 items-center gap-2">
        <input
          type="range"
          value={value}
          min={min}
          max={max}
          step={step}
          aria-label={label}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onDoubleClick={defaultValue !== undefined ? () => onChange(defaultValue) : undefined}
          title={defaultValue !== undefined ? "Double-click to reset" : undefined}
          style={sliderTrackStyle(value, min, max)}
          className={`h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-editor-full border border-editor-border outline-none focus-visible:ring-2 focus-visible:ring-editor-accent focus-visible:ring-offset-1 focus-visible:ring-offset-editor-bg ${SLIDER_THUMB_CLASSES}`}
        />
        <span className="flex h-6 w-[3.25rem] items-center rounded-[4px] border border-editor-border bg-editor-bg/60 pr-1.5 focus-within:border-editor-accent">
          <input
            inputMode="decimal"
            value={shown}
            aria-label={`${label} value`}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              else if (e.key === "Escape") {
                setDraft(null);
                e.currentTarget.blur();
              }
            }}
            className="w-full min-w-0 bg-transparent pl-1.5 text-right text-[11px] tabular-nums text-editor-text outline-none"
          />
          {u && <span className="text-[11px] text-editor-text-faint">{u}</span>}
        </span>
        {keyframe && (
          <button
            type="button"
            aria-pressed={keyframe.on}
            disabled={keyframe.disabled}
            aria-label={keyframe.on ? "Remove keyframe at playhead" : "Add keyframe at playhead"}
            title={keyframe.disabled ? "Move the playhead over this clip to keyframe it" : keyframe.on ? "Remove keyframe at playhead" : "Add keyframe at playhead"}
            onClick={(e) => {
              e.preventDefault();
              keyframe.onToggle();
            }}
            className={`editor-focus flex h-6 w-5 flex-shrink-0 items-center justify-center text-[12px] leading-none transition-colors cursor-pointer ${
              keyframe.on ? "text-warning" : "text-editor-text-faint hover:text-editor-text"
            } disabled:cursor-not-allowed disabled:opacity-30`}
          >
            ◆
          </button>
        )}
      </span>
    </FieldRow>
  );
}
