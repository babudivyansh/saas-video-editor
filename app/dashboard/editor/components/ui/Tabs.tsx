"use client";

// Inspector tabs (round 2, R3): icon over label in a grid, so every tab is
// always visible — the scrolling strip hid Audio, Effects and AI past the
// panel's edge. Sticks under the clip header. Up to five fit one row (text
// has five, and a cap of four left "AI" alone on a second row); six or more
// split into two balanced rows rather than leaving one orphan.

import React from "react";
import { motion } from "framer-motion";

export interface TabItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

export default function Tabs({
  items,
  value,
  onChange,
  layoutId,
}: {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  layoutId: string;
}) {
  const cols = items.length <= 5 ? items.length : Math.ceil(items.length / 2);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = items.findIndex((t) => t.id === value);
    const next = items[(i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length];
    if (next) onChange(next.id);
  };
  return (
    <div
      role="tablist"
      aria-label="Clip properties"
      onKeyDown={onKeyDown}
      className="sticky top-12 z-10 grid gap-0.5 border-b border-editor-border bg-editor-panel/95 p-2 backdrop-blur"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={item.label}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`editor-focus relative flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-[6px] ${cols >= 5 ? "text-[10.5px]" : "text-[11.5px]"} font-semibold tracking-[-0.01em] transition-colors cursor-pointer [&_svg]:h-4 [&_svg]:w-4 ${
              active ? "text-editor-text [&_svg]:text-editor-accent" : "text-editor-text-muted hover:bg-white/[0.04] hover:text-editor-text"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 rounded-[6px] bg-editor-card"
              />
            )}
            <span className="relative">{item.icon}</span>
            <span className="relative w-full truncate px-0.5 text-center">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
