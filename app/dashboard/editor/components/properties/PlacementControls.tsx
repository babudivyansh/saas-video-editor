"use client";

// Position/size/rotation/opacity for image and overlay clips, with keyframes
// (editor Phase 4). Once a clip has a keyframe, every change here (and on the
// canvas) is written to the keyframe at the playhead — the CapCut model.

import React, { useState } from "react";
import { Crosshair } from "lucide-react";
import { trackClipMotion } from "../../engine/trackMotion";
import { useAssets } from "../panels/shared/assetData";
import { ChevronLeft, ChevronRight, Diamond, FlipHorizontal2, FlipVertical2, Trash2 } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import type { ImageClip, OverlayClip } from "@/lib/editor/types";
import { hasPlaceKeyframeAt, placementPatch, placeStateAt, removePlaceKeyframe, setPlaceKeyframe } from "@/lib/editor/doc-utils";
import { Button, PropertyCard, Slider } from "../ui";

type Placed = ImageClip | OverlayClip;

export default function PlacementControls({ clip, track }: { clip: Placed; track: "image" | "overlay" }) {
  const updateClip = useEditorStore((s) => s.updateClip);
  const currentTime = useEditorStore((s) => s.currentTime);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const local = Math.max(0, Math.min(clip.duration, currentTime - clip.timelineStart));
  const inClip = currentTime >= clip.timelineStart && currentTime <= clip.timelineStart + clip.duration;
  const ps = placeStateAt(clip, local);
  const animated = !!clip.keyframes?.length;
  const onKey = hasPlaceKeyframeAt(clip, local);
  const set = (patch: Parameters<typeof placementPatch>[2]) => updateClip(track, clip.id, placementPatch(clip, local, patch));
  // Each row's ◆ adds or removes the pose keyframe at the playhead (a keyframe
  // holds position, size, rotation and opacity together).
  const kfToggle = {
    // Only while the playhead is over this clip (else it keyed the clip's end).
    disabled: !inClip,
    on: onKey,
    onToggle: () => updateClip(track, clip.id, { keyframes: onKey ? removePlaceKeyframe(clip, local) : setPlaceKeyframe(clip, local) }),
  };
  const maxSize = track === "image" ? 3 : 1.5;
  const { assets: videos } = useAssets("video");
  const [tracking, setTracking] = useState<number | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);
  const pin = async () => {
    setTrackError(null);
    setTracking(0);
    try {
      const doc = useEditorStore.getState().doc;
      const keyframes = await trackClipMotion(doc, clip, (id) => videos.find((v) => v.id === id)?.url, setTracking);
      updateClip(track, clip.id, { keyframes });
    } catch (e) {
      setTrackError(e instanceof Error ? e.message : "Tracking failed");
    } finally {
      setTracking(null);
    }
  };

  const kfs = clip.keyframes ?? [];
  const prev = [...kfs].reverse().find((k) => k.t < local - 1 / 30);
  const next = kfs.find((k) => k.t > local + 1 / 30);

  return (
    <>
      <PropertyCard title="Keyframes" collapsible={false}>
        <div className="flex items-center gap-1.5">
          <Button
            variant={onKey ? "primary" : "subtle"}
            size="sm"
            disabled={!inClip}
            onClick={() =>
              updateClip(track, clip.id, { keyframes: onKey ? removePlaceKeyframe(clip, local) : setPlaceKeyframe(clip, local) })
            }
          >
            <Diamond className="h-3.5 w-3.5" /> {onKey ? "Remove keyframe" : "Add keyframe"}
          </Button>
          <Button variant="ghost" size="sm" disabled={!prev} onClick={() => prev && setCurrentTime(clip.timelineStart + prev.t)} aria-label="Previous keyframe">
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" disabled={!next} onClick={() => next && setCurrentTime(clip.timelineStart + next.t)} aria-label="Next keyframe">
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
          {animated && (
            <Button variant="ghost" size="sm" onClick={() => updateClip(track, clip.id, { keyframes: undefined })} aria-label="Clear all keyframes">
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <Button variant="subtle" size="sm" onClick={pin} disabled={tracking !== null} className={tracking !== null ? "editor-thinking" : ""}>
          <Crosshair className="h-3.5 w-3.5" /> {tracking !== null ? `Tracking… ${Math.round(tracking * 100)}%` : "Pin to object (track motion)"}
        </Button>
        {trackError && <p role="alert" className="text-xs text-red-400">{trackError}</p>}
        <p className="text-[11px] leading-snug text-editor-text-faint">
          {animated
            ? `${kfs.length} keyframe${kfs.length === 1 ? "" : "s"}. Changes below go to the keyframe at the playhead.`
            : "Add a keyframe, move the playhead, change position, size, rotation or opacity: the clip animates between them."}
        </p>
      </PropertyCard>
      <PropertyCard title="Position & size" collapsible={false}>
        <Slider
          label="Size"
          value={Math.min(maxSize, clip.scalePct * ps.scale)}
          min={0.02}
          max={maxSize}
          step={0.01}
          onChange={(v) => set({ scale: v / clip.scalePct })}
          keyframe={kfToggle}
        />
        <Slider label="Left ↔ right" value={ps.x} min={0} max={1} step={0.01} onChange={(v) => set({ x: v })} keyframe={kfToggle} />
        <Slider label="Top ↕ bottom" value={ps.y} min={0} max={1} step={0.01} onChange={(v) => set({ y: v })} keyframe={kfToggle} />
        <Slider label="Rotation (°)" value={ps.rotation} min={-180} max={180} step={1} onChange={(v) => set({ rotation: Math.round(v) })} keyframe={kfToggle} />
        <Slider label="Opacity" value={ps.opacity} min={0} max={1} step={0.05} onChange={(v) => set({ opacity: v })} keyframe={kfToggle} />
        <div className="flex flex-wrap gap-1.5">
          <Button variant={clip.flipH ? "primary" : "subtle"} size="sm" onClick={() => updateClip(track, clip.id, { flipH: clip.flipH ? undefined : true })}>
            <FlipHorizontal2 className="h-3.5 w-3.5" /> Flip horizontal
          </Button>
          <Button variant={clip.flipV ? "primary" : "subtle"} size="sm" onClick={() => updateClip(track, clip.id, { flipV: clip.flipV ? undefined : true })}>
            <FlipVertical2 className="h-3.5 w-3.5" /> Flip vertical
          </Button>
        </div>
        <p className="text-[11px] leading-snug text-editor-text-faint">Or drag, resize and rotate it on the preview.</p>
      </PropertyCard>
    </>
  );
}
