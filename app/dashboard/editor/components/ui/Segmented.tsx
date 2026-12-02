"use client";

// A 2–5 choice switch in one rounded track (UI overhaul U0): aspect ratio,
// fit/fill, select/blade. Arrow keys move the choice, as in a radio group.

import React from "react";

export default function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  size = "sm",
  stretch = false,
}: {
  value: T;
  options: { value: T; label: React.ReactNode; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  ariaLabel: string;
  size?: "xs" | "sm";
  stretch?: boolean;
}) {
  const idx = options.findIndex((o) => o.value === value);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    for (let i = 1; i <= options.length; i++) {
      const o = options[(idx + step * i + options.length * 2) % options.length];
      if (o && !o.disabled) return onChange(o.value);
    }
  };
  const h = size === "xs" ? "h-6 text-[10.5px] px-2" : "h-7 text-[11px] px-2.5";
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={`${stretch ? "flex w-full" : "inline-flex"} items-center gap-0.5 rounded-editor-sm border border-editor-border bg-editor-bg/60 p-0.5`}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            title={o.title}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={`editor-focus ${stretch ? "flex-1" : ""} ${h} inline-flex items-center justify-center gap-1 rounded-[4px] font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
              on ? "bg-editor-elevated text-editor-text shadow-editor-sm" : "text-editor-text-muted hover:text-editor-text"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
