"use client";

import PlacementControls from "./PlacementControls";
import AiImageCard from "./AiImageCard";
import React from "react";
import { useEditorStore } from "../../store/editorStore";
import type { ImageClip } from "@/lib/editor/types";
import { MAX_FADE_SEC } from "@/lib/editor/types";
import { NumberField, PropertyCard } from "../ui";

export default function ImageClipProps({ clip, activeTab }: { clip: ImageClip; activeTab: string }) {
  const updateClip = useEditorStore((s) => s.updateClip);
  const patch = (p: Partial<ImageClip>) => updateClip("image", clip.id, p);

  if (activeTab === "transform") {
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PlacementControls clip={clip} track="image" />
      </div>
    );
  }

  if (activeTab === "animation") {
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Fade" collapsible={false}>
          <NumberField
            label="Fade in (s)"
            value={clip.fadeIn ?? 0}
            min={0}
            max={MAX_FADE_SEC}
            step={0.1}
            onChange={(v) => patch({ fadeIn: v > 0 ? Math.min(v, MAX_FADE_SEC) : undefined })}
          />
          <NumberField
            label="Fade out (s)"
            value={clip.fadeOut ?? 0}
            min={0}
            max={MAX_FADE_SEC}
            step={0.1}
            onChange={(v) => patch({ fadeOut: v > 0 ? Math.min(v, MAX_FADE_SEC) : undefined })}
          />
        </PropertyCard>
      </div>
    );
  }

  // activeTab === "basic"
  return (
    <div className="flex flex-col gap-1 px-3.5 pb-3">
      <PropertyCard title="Image / sticker" collapsible={false}>
        <NumberField label="Start (s)" value={clip.timelineStart} min={0} step={0.1} onChange={(v) => patch({ timelineStart: v })} />
        <NumberField label="Duration (s)" value={clip.duration} min={0.05} step={0.1} onChange={(v) => patch({ duration: v })} />
      </PropertyCard>
      <AiImageCard clip={clip} />
    </div>
  );
}
