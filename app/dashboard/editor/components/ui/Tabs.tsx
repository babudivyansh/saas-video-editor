"use client";

// Inspector tab strip (UI overhaul U5): icon + text label on every tab —
// icon-only tabs hid what each one held — with a sliding accent underline.
// Scrolls sideways when the inspector is narrow and sticks under the clip
// header. Give each instance its own layoutId.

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
      className="editor-chip-scroll sticky top-12 z-10 flex items-center gap-0.5 overflow-x-auto border-b border-editor-border bg-editor-panel/95 px-2 backdrop-blur"
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`editor-focus relative flex h-9 flex-shrink-0 items-center gap-1.5 px-2 text-[11.5px] font-semibold transition-colors cursor-pointer [&>svg]:h-3.5 [&>svg]:w-3.5 ${
              active ? "text-editor-text [&>svg]:text-editor-accent" : "text-editor-text-muted hover:text-editor-text"
            }`}
          >
            {item.icon}
            {item.label}
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-x-1.5 -bottom-px h-0.5 rounded-full bg-editor-accent"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
