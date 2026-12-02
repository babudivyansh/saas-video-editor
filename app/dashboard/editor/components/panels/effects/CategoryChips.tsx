"use client";

// Category filter for the look pickers (editor Phase 5): "All" plus each
// group. Horizontal and scrollable so it fits the 320px panel.

import React from "react";

export default function CategoryChips({ labels, value, onChange }: { labels: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="tablist" aria-label="Categories" className="editor-chip-scroll -mx-0.5 flex gap-1 overflow-x-auto px-0.5 pr-6 pb-0.5">
      {["All", ...labels].map((l) => (
        <button
          key={l}
          type="button"
          role="tab"
          aria-selected={value === l}
          onClick={() => onChange(l)}
          className={`flex-shrink-0 rounded-editor-full border px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
            value === l ? "border-editor-accent bg-editor-accent/15 text-editor-accent" : "border-editor-border text-editor-text-muted hover:text-editor-text"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
