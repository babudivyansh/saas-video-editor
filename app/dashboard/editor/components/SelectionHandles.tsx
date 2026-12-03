"use client";

// On-canvas resize and rotate handles for the selected visual clip (editor
// Phase 3): image, overlay video or the main video. Corner handles scale
// about the centre; the knob above rotates (snapping to every 45° within 4°).
// The whole gesture is one undo step (commitDrag).

import { capturePointer } from "../hooks/capturePointer";
import React, { useLayoutEffect, useRef, useState } from "react";
import { useEditorStore } from "../store/editorStore";
import type { ImageClip, OverlayClip, VideoClip } from "@/lib/editor/types";
import { TRANSFORM_LIMITS } from "@/lib/editor/types";
import { placementPatch, placeStateAt, videoClipAt } from "@/lib/editor/doc-utils";

type Target =
  | { track: "image"; clip: ImageClip }
  | { track: "overlay"; clip: OverlayClip }
  | { track: "video"; clip: VideoClip };

const SNAP_DEG = 4;

export default function SelectionHandles({ stageW, stageH }: { stageW: number; stageH: number }) {
  const selection = useEditorStore((s) => s.selection);
  const doc = useEditorStore((s) => s.doc);
  const currentTime = useEditorStore((s) => s.currentTime);
  const updateClip = useEditorStore((s) => s.updateClip);
  const commitDrag = useEditorStore((s) => s.commitDrag);
  const [elH, setElH] = useState<number | null>(null);
  const drag = useRef<{
    kind: "scale" | "rotate";
    cx: number;
    cy: number;
    startDist: number;
    startScale: number;
    before: ReturnType<typeof structuredClone<typeof doc>>;
    startDoc: typeof doc;
  } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  let target: Target | null = null;
  if (selection?.track === "image") {
    const clip = doc.tracks.image.find((c) => c.id === selection.clipId);
    if (clip && currentTime >= clip.timelineStart && currentTime < clip.timelineStart + clip.duration) target = { track: "image", clip };
  } else if (selection?.track === "overlay") {
    const clip = doc.tracks.overlay.find((c) => c.id === selection.clipId);
    if (clip && currentTime >= clip.timelineStart && currentTime < clip.timelineStart + clip.duration) target = { track: "overlay", clip };
  } else if (selection?.track === "video") {
    const active = videoClipAt(doc, currentTime);
    if (active && active.id === selection.clipId) target = { track: "video", clip: active };
  }

  // Images and overlays size by width; their height comes from the drawn element.
  const targetId = target && target.track !== "video" ? target.clip.id : null;
  useLayoutEffect(() => {
    if (!targetId) return;
    const el = document.querySelector<HTMLElement>(`[data-sel-id="${targetId}"]`);
    const h = el?.offsetHeight ?? null;
    if (h !== elH) setElH(h);
  });

  // No handles on a locked clip or a clip on a locked track.
  if (!target || target.clip.locked || doc.trackState?.[target.track]?.locked) return null;

  let cx: number, cy: number, w: number, h: number, rot: number;
  if (target.track === "video") {
    const s = target.clip.scale ?? 1;
    w = stageW * s;
    h = stageH * s;
    cx = stageW / 2 + (target.clip.offsetX ?? 0) * stageW;
    cy = stageH / 2 + (target.clip.offsetY ?? 0) * stageH;
    rot = target.clip.rotationDeg ?? 0;
  } else {
    const ps = placeStateAt(target.clip, currentTime - target.clip.timelineStart);
    w = stageW * target.clip.scalePct * ps.scale;
    h = elH ?? w;
    cx = stageW * ps.x;
    cy = stageH * ps.y;
    rot = ps.rotation;
  }
  const current = target;

  const begin = (e: React.PointerEvent, kind: "scale" | "rotate") => {
    e.stopPropagation();
    e.preventDefault();
    const rect = frameRef.current?.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const pcx = rect.left + cx;
    const pcy = rect.top + cy;
    drag.current = {
      kind,
      cx: pcx,
      cy: pcy,
      startDist: Math.max(4, Math.hypot(e.clientX - pcx, e.clientY - pcy)),
      startScale: current.track === "video" ? current.clip.scale ?? 1 : placeStateAt(current.clip, useEditorStore.getState().currentTime - current.clip.timelineStart).scale,
      before: structuredClone(useEditorStore.getState().doc),
      startDoc: useEditorStore.getState().doc,
    };
    capturePointer(e.target as HTMLElement, e.pointerId);
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "scale") {
      const ratio = Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / d.startDist;
      if (current.track === "video") {
        const v = Math.min(TRANSFORM_LIMITS.scale[1], Math.max(TRANSFORM_LIMITS.scale[0], d.startScale * ratio));
        updateClip("video", current.clip.id, { scale: Math.abs(v - 1) < 0.01 ? undefined : Math.round(v * 100) / 100 }, false);
      } else {
        // Scale is a multiplier on the size the clip had when the drag began.
        const local = useEditorStore.getState().currentTime - current.clip.timelineStart;
        const clip = useEditorStore.getState().doc.tracks[current.track].find((c) => c.id === current.clip.id) as ImageClip | OverlayClip | undefined;
        if (!clip) return;
        const mult = Math.min(5, Math.max(0.1, d.startScale * ratio));
        if (clip.keyframes?.length) {
          updateClip(current.track, clip.id, placementPatch(clip, local, { scale: mult }), false);
        } else {
          const base = (d.before.tracks[current.track] as (ImageClip | OverlayClip)[]).find((c) => c.id === clip.id)?.scalePct ?? clip.scalePct;
          const v = Math.min(3, Math.max(0.02, base * ratio));
          updateClip(current.track, clip.id, { scalePct: Math.round(v * 1000) / 1000 }, false);
        }
      }
    } else {
      // 0° = knob straight up.
      let deg = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      const nearest = Math.round(deg / 45) * 45;
      if (Math.abs(deg - nearest) < SNAP_DEG) deg = nearest;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      if (current.track === "video") {
        updateClip("video", current.clip.id, { rotationDeg: Math.round(deg) === 0 ? undefined : Math.round(deg) }, false);
      } else {
        const s = useEditorStore.getState();
        const clip = s.doc.tracks[current.track].find((c) => c.id === current.clip.id) as ImageClip | OverlayClip | undefined;
        if (clip) updateClip(current.track, clip.id, placementPatch(clip, s.currentTime - clip.timelineStart, { rotation: Math.round(deg) }), false);
      }
    }
  };

  const end = () => {
    // Only a gesture that changed something is an undo step.
    if (drag.current && useEditorStore.getState().doc !== drag.current.startDoc) commitDrag(drag.current.before);
    drag.current = null;
  };

  // White handles with an accent ring: corners and edge midpoints all scale
  // about the centre (clips keep their proportions); the knob rotates.
  const handle = "absolute h-2.5 w-2.5 rounded-full border-[1.5px] border-editor-accent bg-white shadow-[0_1px_3px_rgba(0,0,0,0.6)]";
  const edges = [
    { k: "n", style: { left: "50%", top: -5, marginLeft: -5 }, cursor: "cursor-ns-resize" },
    { k: "s", style: { left: "50%", bottom: -5, marginLeft: -5 }, cursor: "cursor-ns-resize" },
    { k: "w", style: { top: "50%", left: -5, marginTop: -5 }, cursor: "cursor-ew-resize" },
    { k: "e", style: { top: "50%", right: -5, marginTop: -5 }, cursor: "cursor-ew-resize" },
  ] as const;
  return (
    <div
      ref={frameRef}
      aria-hidden="true"
      className="pointer-events-none absolute z-40"
      // The click after a handle drag would bubble to the stage and deselect.
      onClick={(e) => e.stopPropagation()}
      style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h, transform: `rotate(${rot}deg)` }}
    >
      <div className="absolute inset-0 rounded-[2px] border border-editor-accent/90" />
      {(["nw", "ne", "sw", "se"] as const).map((c) => (
        <span
          key={c}
          onPointerDown={(e) => begin(e, "scale")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className={`${handle} pointer-events-auto ${c === "nw" || c === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"}`}
          style={{
            left: c.endsWith("w") ? -5 : undefined,
            right: c.endsWith("e") ? -5 : undefined,
            top: c.startsWith("n") ? -5 : undefined,
            bottom: c.startsWith("s") ? -5 : undefined,
          }}
        />
      ))}
      {w > 60 && h > 60 && edges.map((ed) => (
        <span
          key={ed.k}
          onPointerDown={(e) => begin(e, "scale")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className={`${handle} pointer-events-auto ${ed.cursor}`}
          style={ed.style}
        />
      ))}
      <span className="absolute left-1/2 top-[-20px] h-3.5 w-px -translate-x-1/2 bg-editor-accent/80" />
      <span
        onPointerDown={(e) => begin(e, "rotate")}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        title="Rotate"
        className={`${handle} pointer-events-auto left-1/2 top-[-28px] h-3 w-3 -translate-x-1/2 cursor-grab`}
      />
    </div>
  );
}
