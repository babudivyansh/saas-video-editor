"use client";

// One lane's well (UI overhaul U1): a rounded, darker channel with the
// start gutter tinted, holding the lane's clips and, on the main video lane,
// the transition chips at each cut.

import { capturePointer } from "../../hooks/capturePointer";
import React from "react";
import { useEditorStore } from "../../store/editorStore";
import { MAX_TRANSITION_SEC, MIN_TRANSITION_SEC, TRANSITION_PRESETS, transitionDuration, type TimelineDoc, type TrackKind } from "@/lib/editor/types";
import { useAssets } from "../panels/shared/assetData";
import TimelineClip from "./TimelineClip";
import { TIMELINE_ORIGIN_PX, TRACK_HEIGHT_PX, xOf } from "./geometry";

export { TRACK_HEIGHT_PX };

/** The well behind a lane's clips, shared with CaptionTrack. */
export function LaneWell({ kind, hidden, children, empty }: { kind: TrackKind; hidden?: boolean; children?: React.ReactNode; empty?: React.ReactNode }) {
  return (
    <div className={`editor-lane relative ${hidden ? "opacity-40" : ""}`} style={{ height: TRACK_HEIGHT_PX[kind] }} data-lane={kind}>
      {/* The lead-in before second 0: tinted so the timeline's start reads. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 rounded-l-[6px] bg-white/[0.025]" style={{ width: TIMELINE_ORIGIN_PX }} />
      {empty}
      {children}
    </div>
  );
}

export default function TimelineTrack({ kind, lane }: { kind: TrackKind; lane?: number }) {
  const allClips = useEditorStore((s) => s.doc.tracks[kind]);
  // Overlay rows each show one lane.
  const clips = lane === undefined ? allClips : allClips.filter((c) => c.type === "overlay" && c.lane === lane);
  const zoom = useEditorStore((s) => s.zoom);
  const select = useEditorStore((s) => s.select);
  const setActivePanel = useEditorStore((s) => s.setActivePanel);
  // Fetched once per track (not per-clip) so N clips of the same asset don't
  // each trigger their own /api/assets request.
  const { assets } = useAssets(kind === "audio" ? "audio" : kind === "image" ? "image" : "video");
  const hidden = useEditorStore((s) => !!s.doc.trackState?.[kind]?.hidden);
  const updateClip = useEditorStore((s) => s.updateClip);
  const commitDrag = useEditorStore((s) => s.commitDrag);
  // Dragging a transition chip sets its length; a drag must not also count as a click.
  const chipDrag = React.useRef<{ clipId: string; x: number; dur: number; moved: boolean; before: TimelineDoc } | null>(null);
  const justDragged = React.useRef(false);

  return (
    <LaneWell
      kind={kind}
      hidden={hidden}
      empty={
        kind === "video" && clips.length === 0 ? (
          <span className="pointer-events-none absolute inset-y-1.5 right-2 flex items-center justify-center rounded-[5px] border border-dashed border-white/15 text-[12px] text-editor-text-faint" style={{ left: TIMELINE_ORIGIN_PX }}>
            Drag a video here from the library, or click it to add
          </span>
        ) : null
      }
    >
      {clips.map((clip) => {
        const assetId = "assetId" in clip ? clip.assetId : undefined;
        const asset = assetId ? assets.find((a) => a.id === assetId) : undefined;
        return (
          <TimelineClip key={clip.id} clip={clip} track={kind} assetUrl={asset?.url} assetName={asset?.name} />
        );
      })}
      {/* A chip on every cut between touching video clips: the transition there, or + to add one. */}
      {kind === "video" && clips.slice(0, -1).map((clip, i) => {
        const next = clips[i + 1];
        const at = clip.timelineStart + clip.duration;
        if (Math.abs(next.timelineStart - at) > 0.05) return null;
        const t = clip.type === "video" ? clip.transitionOut : undefined;
        const dur = clip.type === "video" ? transitionDuration(clip) : 0;
        return (
          <React.Fragment key={`cut-${clip.id}`}>
            {/* The span the crossfade covers in the export (from the cut into the next clip). */}
            {t && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-1 z-10 rounded-editor-sm border border-[var(--primary)]/60 bg-[var(--primary)]/20"
                style={{ left: xOf(at, zoom), width: Math.min(dur, next.duration) * zoom }}
              />
            )}
            <button
              type="button"
              title={t ? `Transition: ${TRANSITION_PRESETS[t].label} · ${dur.toFixed(1)} s — drag to change its length` : "Add a transition at this cut"}
              aria-label={t ? `Transition at ${at.toFixed(1)} s: ${TRANSITION_PRESETS[t].label}, ${dur.toFixed(1)} seconds` : `Add a transition at ${at.toFixed(1)} s`}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (!t || e.button !== 0) return;
                chipDrag.current = { clipId: clip.id, x: e.clientX, dur, moved: false, before: structuredClone(useEditorStore.getState().doc) };
                capturePointer(e.currentTarget, e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = chipDrag.current;
                if (!d) return;
                const dx = e.clientX - d.x;
                if (!d.moved && Math.abs(dx) < 3) return;
                d.moved = true;
                const v = Math.min(MAX_TRANSITION_SEC, Math.max(MIN_TRANSITION_SEC, d.dur + dx / zoom));
                updateClip("video", d.clipId, { transitionDurationSec: Math.round(v * 10) / 10 }, false);
              }}
              onPointerUp={() => {
                const d = chipDrag.current;
                chipDrag.current = null;
                if (d?.moved) {
                  commitDrag(d.before);
                  // The click that ends this drag must not open the panel.
                  justDragged.current = true;
                  setTimeout(() => { justDragged.current = false; }, 0);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (justDragged.current) return;
                select({ track: "video", clipId: clip.id });
                setActivePanel("transition");
              }}
              className={`absolute top-1/2 z-20 flex h-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-editor-bg px-1.5 text-[11px] font-bold ${t ? "cursor-ew-resize bg-[var(--primary)] text-editor-bg" : "w-5 bg-editor-elevated text-editor-text hover:bg-editor-card"}`}
              style={{ left: xOf(at, zoom) }}
            >
              {t ? TRANSITION_PRESETS[t].label.split(" ")[0] : "+"}
            </button>
          </React.Fragment>
        );
      })}
    </LaneWell>
  );
}
