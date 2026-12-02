"use client";

// Shared card for the Media/Stock/Sticker asset grids, plus the row variant
// used by Stock Audio's list layout. `thumb` is caller-provided (video/img/
// icon element) so this component stays agnostic to media type.

import React from "react";

export default function AssetCard({
  thumb,
  title,
  durationLabel,
  onClick,
  adding,
  attribution,
  layout = "grid",
  aspect = "video",
  dragData,
}: {
  thumb: React.ReactNode;
  title?: string;
  durationLabel?: string;
  onClick: () => void;
  adding?: boolean;
  attribution?: string;
  layout?: "grid" | "row";
  aspect?: "video" | "square";
  /** When set, the card can be dragged onto the timeline (UI overhaul U4). */
  dragData?: { mime: string; value: string };
}) {
  const drag = dragData
    ? {
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
          e.dataTransfer.setData(dragData.mime, dragData.value);
          e.dataTransfer.effectAllowed = "copy";
        },
      }
    : {};
  if (layout === "row") {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={adding}
        title={attribution}
        className="editor-press flex items-center gap-2.5 rounded-editor-md border border-editor-border bg-editor-card px-2.5 py-2 text-left transition-colors hover:border-editor-accent disabled:opacity-50 cursor-pointer"
      >
        <span className="h-8 w-8 flex-shrink-0 overflow-hidden rounded-editor-sm">{thumb}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-editor-text">{title}</span>
          <span className="text-[11px] text-editor-text-faint">{adding ? "Adding…" : durationLabel}</span>
        </span>
      </button>
    );
  }

  // Round 2 (R2): the media fills the tile, the name sits on a bottom
  // gradient, the length is a corner badge, a round "+" appears on hover and
  // video previews play while hovered.
  const hoverPlay = (play: boolean) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const v = e.currentTarget.querySelector("video");
    if (!v) return;
    if (play) {
      v.muted = true;
      v.play().catch(() => {});
    } else {
      v.pause();
      v.currentTime = 0;
    }
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={adding}
      {...drag}
      onMouseEnter={hoverPlay(true)}
      onMouseLeave={hoverPlay(false)}
      title={attribution ?? title}
      aria-label={title ? `Add ${title}` : undefined}
      className="editor-tile group relative block w-full min-w-0 overflow-hidden rounded-[6px] border border-white/[0.06] bg-editor-card text-left transition-colors hover:border-editor-accent/80 disabled:opacity-50 cursor-pointer"
    >
      <div className={`relative flex ${aspect === "square" ? "aspect-square" : "aspect-video"} items-center justify-center bg-black`}>
        {thumb}
        {title && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-1.5 pb-1 pt-5">
            <span className="block truncate text-[11.5px] font-medium text-white">{title}</span>
          </span>
        )}
        {durationLabel && (
          <span className="pointer-events-none absolute left-1 top-1 rounded-[3px] bg-black/70 px-1 font-mono text-[10.5px] tabular-nums text-white">
            {durationLabel}
          </span>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-editor-accent text-[15px] font-bold leading-none text-editor-bg opacity-0 shadow-editor-md transition-opacity group-hover:opacity-100"
        >
          {adding ? "…" : "+"}
        </span>
      </div>
    </button>
  );
}
