"use client";

// Static reference for the shortcuts wired up in hooks/useKeyboardShortcuts.ts
// — kept in sync manually since that hook has no introspectable shortcut list.

import React from "react";

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Ctrl/Cmd + K", action: "Search commands or ask AI" },
  { keys: "?", action: "Show keyboard shortcuts" },
  { keys: "Space", action: "Play / pause" },
  { keys: "S", action: "Split clip at playhead" },
  { keys: "Delete / Backspace", action: "Delete selected clips" },
  { keys: "Shift + Delete", action: "Ripple delete: remove and close the gap" },
  { keys: "Q / W", action: "Remove the part before / after the playhead" },
  { keys: "M", action: "Add or remove a marker at the playhead" },
  { keys: "I / O / Alt + X", action: "Set range in / out, clear the range" },
  { keys: "J / K / L", action: "Back one second / pause / play" },
  { keys: "N", action: "Snapping on or off" },
  { keys: "Alt + drag a clip", action: "Slip: move the footage inside the clip" },
  { keys: "Drag on empty timeline", action: "Box-select clips" },
  { keys: "Shift + click", action: "Select several clips" },
  { keys: "Ctrl + G / Ctrl + Shift + G", action: "Group / ungroup selected clips" },
  { keys: "Ctrl/Cmd + Z", action: "Undo" },
  { keys: "Ctrl/Cmd + Y or Shift+Z", action: "Redo" },
  { keys: "Ctrl/Cmd + C", action: "Copy selected clip" },
  { keys: "Ctrl/Cmd + D", action: "Duplicate selected clip" },
  { keys: "Ctrl/Cmd + V", action: "Paste at playhead" },
  { keys: "←  /  →", action: "Nudge playhead one frame" },
  { keys: "Shift + ←  /  →", action: "Nudge playhead one second" },
  { keys: "Home  /  End", action: "Jump to start / end" },
  { keys: "Ctrl/Cmd + scroll", action: "Zoom the timeline" },
];

export default function KeyboardPanel() {
  return (
    <div className="flex flex-col gap-1.5 p-3">
      <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-editor-text-muted">Keyboard shortcuts</p>
      {SHORTCUTS.map((s) => (
        <div
          key={s.keys}
          className="flex items-center justify-between gap-3 rounded-editor-md border border-editor-border bg-editor-card px-3 py-2"
        >
          <span className="text-xs text-editor-text">{s.action}</span>
          <kbd className="whitespace-nowrap rounded-editor-sm border border-editor-border-strong bg-editor-elevated px-2 py-0.5 text-[11px] font-semibold text-editor-text-muted">
            {s.keys}
          </kbd>
        </div>
      ))}
      <p className="mt-2 px-1 text-[10px] leading-snug text-editor-text-faint">
        Shortcuts are disabled while typing in a text field so they never interrupt editing.
      </p>
    </div>
  );
}
