"use client";

// Drag handle between two workspace regions (UI overhaul U0). It sits in the
// 4px gutter, shows an accent line on hover, and reports the new size from
// the size at press plus the pointer's travel. Double-click resets. Arrow
// keys step 16px, so the split can be moved without a mouse.

import React from "react";

export default function ResizeHandle({
  direction,
  getSize,
  onResize,
  onReset,
  invert = false,
  label,
  className = "",
}: {
  /** "x" = a vertical bar dragged sideways; "y" = a horizontal bar dragged up/down. */
  direction: "x" | "y";
  getSize: () => number;
  onResize: (size: number) => void;
  onReset?: () => void;
  /** The region grows when the pointer moves left / up. */
  invert?: boolean;
  label: string;
  className?: string;
}) {
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = direction === "x" ? e.clientX : e.clientY;
    const startSize = getSize();
    const move = (ev: PointerEvent) => {
      const d = (direction === "x" ? ev.clientX : ev.clientY) - start;
      onResize(startSize + (invert ? -d : d));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.body.classList.remove("editor-resizing");
    };
    document.body.style.cursor = direction === "x" ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";
    // Size transitions would make the region lag behind the pointer.
    document.body.classList.add("editor-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const grow = direction === "x" ? (invert ? "ArrowLeft" : "ArrowRight") : invert ? "ArrowUp" : "ArrowDown";
    const shrink = direction === "x" ? (invert ? "ArrowRight" : "ArrowLeft") : invert ? "ArrowDown" : "ArrowUp";
    if (e.key === grow) onResize(getSize() + 16);
    else if (e.key === shrink) onResize(getSize() - 16);
    else return;
    e.preventDefault();
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={direction === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      title={`${label} · double-click to reset`}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={`group/resize editor-focus relative z-30 flex flex-shrink-0 touch-none items-center justify-center outline-none ${
        direction === "x" ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`rounded-full bg-transparent transition-colors group-hover/resize:bg-editor-accent/70 group-active/resize:bg-editor-accent ${
          direction === "x" ? "h-10 w-[3px]" : "h-[3px] w-10"
        }`}
      />
    </div>
  );
}
