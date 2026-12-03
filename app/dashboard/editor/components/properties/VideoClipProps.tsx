"use client";

// Auto-captioning used to live here (a "generate captions for this clip"
// button) — superseded by the dedicated Caption panel's whole-timeline
// generation flow (see panels/caption/GenerateSection.tsx), which transcribes
// every video clip at once and produces real timeline-synced CaptionClips
// with word-level karaoke data, instead of this clip's one-off plain-text
// TextClips. Removed here rather than left as a second, now-redundant entry point.

import { Crop, Shrink } from "lucide-react";
import React, { useState } from "react";
import { useEditorStore } from "../../store/editorStore";
import type { EffectPreset, FilterPreset, TransitionPreset, VideoAdjust, VideoClip } from "@/lib/editor/types";
import {
  EFFECT_CATEGORIES,
  EFFECT_PRESETS,
  FILTER_CATEGORIES,
  FILTER_PRESETS,
  MAX_FADE_SEC,
  MAX_TRANSITION_SEC,
  MIN_TRANSITION_SEC,
  NEUTRAL_ADJUST,
  SPEED_OPTIONS,
  TRANSITION_DURATION_SEC,
  TRANSITION_PRESETS,
  transitionDuration,
} from "@/lib/editor/types";
import { Button, FieldRow, NumberField, PillGroup, PropertyCard, Segmented, Slider, Switch } from "../ui";
import { isNeutral, withAdjust } from "@/lib/editor/video-look";
import MatchColoursCard from "./MatchColoursCard";
import AiVideoCard from "./AiVideoCard";
import ColorWheels from "./ColorWheels";
import { OrientationCard, PlacementCard } from "./TransformControls";
import CategoryChips from "../panels/effects/CategoryChips";
import { LookFrame, LookTile, useClipLookFrame } from "../panels/effects/lookShared";
import { playPresetSound } from "../../hooks/useUiSound";

export default function VideoClipProps({ clip, activeTab }: { clip: VideoClip; activeTab: string }) {
  const updateClip = useEditorStore((s) => s.updateClip);
  const patch = (p: Partial<VideoClip>) => updateClip("video", clip.id, p);
  const applyLookToAll = useEditorStore((s) => s.applyVideoLookToAll);

  if (activeTab === "basic") {
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Video clip" collapsible={false}>
          <NumberField label="Start (s)" value={clip.timelineStart} min={0} step={0.1} onChange={(v) => patch({ timelineStart: v })} />
          <NumberField label="Duration (s)" value={clip.duration} min={0.05} step={0.1} onChange={(v) => patch({ duration: v })} />
          <NumberField label="Trim in (s)" value={clip.srcIn} min={0} step={0.1} onChange={(v) => patch({ srcIn: v })} />
        </PropertyCard>
        <PropertyCard title="Framing" collapsible={false}>
          <Segmented
            stretch
            ariaLabel="Framing"
            value={clip.fit ?? "fill"}
            onChange={(key) => patch({ fit: key === "fit" ? "fit" : undefined })}
            options={[
              { value: "fill", label: <><Crop className="h-3.5 w-3.5" /> Fill (crop)</> },
              { value: "fit", label: <><Shrink className="h-3.5 w-3.5" /> Fit (blur)</> },
            ]}
          />
          {(clip.fit ?? "fill") === "fill" && (
            <>
              <Slider label="Left ↔ right" value={clip.focusX ?? 0.5} min={0} max={1} step={0.01} onChange={(v) => patch({ focusX: v === 0.5 ? undefined : v })} />
              <Slider label="Top ↕ bottom" value={clip.focusY ?? 0.5} min={0} max={1} step={0.01} onChange={(v) => patch({ focusY: v === 0.5 ? undefined : v })} />
            </>
          )}
        </PropertyCard>
      </div>
    );
  }

  if (activeTab === "ai") {
    return (
      <div className="p-3">
        <AiVideoCard clip={clip} track="video" />
      </div>
    );
  }

  if (activeTab === "transform") {
    // Exported by filtergraph.ts transformStatements; previewed by usePlayback.
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PlacementCard value={clip} onChange={(p) => patch(p)} />
        <OrientationCard value={clip} onChange={(p) => patch(p)} />
      </div>
    );
  }

  if (activeTab === "animation") {
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Playback" collapsible={false}>
          {clip.freeze ? (
            <p className="text-[12px] leading-snug text-editor-text-muted">Freeze frame: holds one frame for the whole clip. Trim in picks the frame.</p>
          ) : (
            <FieldRow label="Play in reverse">
              <Switch checked={!!clip.reverse} label="Play in reverse" onChange={(on) => patch({ reverse: on ? true : undefined })} />
            </FieldRow>
          )}
          {clip.reverse && (
            <p className="text-[11px] leading-snug text-editor-text-faint">The preview steps backwards without sound; the export plays it reversed with sound.</p>
          )}
        </PropertyCard>
        <PropertyCard title="Speed">
          <PillGroup
            layoutId="video-speed"
            value={clip.speed ?? 1}
            onChange={(s) => patch({ speed: s === 1 ? undefined : s })}
            options={SPEED_OPTIONS.map((s) => ({ key: s, label: `${s}×` }))}
          />
        </PropertyCard>
        <PropertyCard title="Fade">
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

  if (activeTab === "adjust") {
    const adj = clip.adjust ?? NEUTRAL_ADJUST;
    const setAdj = (p: Partial<VideoAdjust>) => {
      const next = withAdjust(clip.adjust, p);
      patch({ adjust: isNeutral(next) ? undefined : next });
    };
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Filter" collapsible={false}>
          <FilterTiles clip={clip} onPick={(key) => patch({ filter: key === "none" ? undefined : key })} />
        </PropertyCard>
        <PropertyCard title="Fine-tune" collapsible={false}>
          <Slider label="Brightness" value={adj.brightness} min={-0.3} max={0.3} step={0.01} onChange={(v) => setAdj({ brightness: v })} />
          <Slider label="Contrast" value={adj.contrast} min={0.5} max={1.5} step={0.01} onChange={(v) => setAdj({ contrast: v })} />
          <Slider label="Saturation" value={adj.saturation} min={0} max={2} step={0.01} onChange={(v) => setAdj({ saturation: v })} />
          <Slider label="Warmth" value={adj.warmth} min={-1} max={1} step={0.05} onChange={(v) => setAdj({ warmth: v })} />
          <Slider label="Sharpen" value={adj.sharpen ?? 0} min={0} max={1} step={0.05} onChange={(v) => setAdj({ sharpen: v || undefined })} />
          <Slider label="Vignette" value={adj.vignette ?? 0} min={0} max={1} step={0.05} onChange={(v) => setAdj({ vignette: v || undefined })} />
          {!!adj.sharpen && <p className="text-[11px] leading-snug text-editor-text-faint">Sharpening shows in the GPU preview and the export.</p>}
          <div className="flex gap-1.5">
            <Button variant="subtle" size="sm" className="flex-1" disabled={isNeutral(clip.adjust)} onClick={() => patch({ adjust: undefined })}>Reset</Button>
            <Button variant="subtle" size="sm" className="flex-1" onClick={() => applyLookToAll({ filter: clip.filter, adjust: clip.adjust })}>Use on all video clips</Button>
          </div>
        </PropertyCard>
        <ColorWheels grade={adj.grade} onChange={(grade) => setAdj({ grade })} />
        <MatchColoursCard clip={clip} />
      </div>
    );
  }

  if (activeTab === "audio") {
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Audio" collapsible={false}>
          <Slider label="Volume" value={clip.volume} min={0} max={1} step={0.05} onChange={(v) => patch({ volume: v })} />
          <FieldRow label="Mute">
            <Switch checked={clip.muted} onChange={(v) => patch({ muted: v })} />
          </FieldRow>
        </PropertyCard>
      </div>
    );
  }

  if (activeTab === "effects") {
    const part = clip.effectStart !== undefined || clip.effectEnd !== undefined;
    return (
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Effect">
          <EffectTiles clip={clip} onPick={(key) => patch({ effect: key === "none" ? undefined : key })} />
          {clip.effect && clip.effect !== "none" && (
            <>
              <Slider label="Strength" value={clip.effectStrength ?? 1} min={0.1} max={1} step={0.05} onChange={(v) => patch({ effectStrength: v >= 1 ? undefined : v })} />
              <PillGroup
                layoutId="video-effect-where"
                value={part ? "part" : "whole"}
                onChange={(k) => patch(k === "whole" ? { effectStart: undefined, effectEnd: undefined } : { effectStart: 0, effectEnd: Math.min(clip.duration, 2) })}
                options={[{ key: "whole", label: "Whole clip" }, { key: "part", label: "Part of it" }]}
              />
              {part && (
                <>
                  <NumberField label="From (s)" value={clip.effectStart ?? 0} min={0} max={clip.duration} step={0.1}
                    onChange={(v) => patch({ effectStart: Math.min(v, (clip.effectEnd ?? clip.duration) - 0.1) })} />
                  <NumberField label="To (s)" value={clip.effectEnd ?? clip.duration} min={0} max={clip.duration} step={0.1}
                    onChange={(v) => patch({ effectEnd: Math.max(v, (clip.effectStart ?? 0) + 0.1) })} />
                </>
              )}
            </>
          )}
          <p className="text-[11px] leading-snug text-editor-text-faint">Hover a tile to see it move. Burned into the export; the canvas shows a close preview.</p>
        </PropertyCard>
        <PropertyCard title="Transition (out)">
          <TransitionTiles clip={clip} onPick={(key) => patch({ transitionOut: key === "none" ? undefined : key })} />
          {clip.transitionOut && clip.transitionOut !== "none" && (
            <Slider
              label="Length (s)"
              value={transitionDuration(clip)}
              min={MIN_TRANSITION_SEC}
              max={MAX_TRANSITION_SEC}
              step={0.1}
              onChange={(v) => patch({ transitionDurationSec: Math.abs(v - TRANSITION_DURATION_SEC) < 0.01 ? undefined : Math.round(v * 10) / 10 })}
            />
          )}
          <p className="text-[11px] leading-snug text-editor-text-faint">Hover a tile to see the move into the next clip. Exported as shown; the canvas plays it as a fade.</p>
        </PropertyCard>
      </div>
    );
  }

  return null;
}

// ── Picture pickers ──
// The same tiles as the left Filters / Effects / Transitions panels, drawn on
// a frame of THIS clip, so the inspector shows what each preset looks like
// instead of a list of names.

function TileGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-3 gap-2">{children}</div>;
}

function FilterTiles({ clip, onPick }: { clip: VideoClip; onPick: (key: FilterPreset) => void }) {
  const frame = useClipLookFrame(clip);
  const [cat, setCat] = useState("All");
  const current = clip.filter ?? "none";
  const keys = cat === "All" ? (Object.keys(FILTER_PRESETS) as FilterPreset[]) : FILTER_CATEGORIES.find((c) => c.label === cat)?.keys ?? [];
  return (
    <>
      <CategoryChips labels={FILTER_CATEGORIES.map((c) => c.label)} value={cat} onChange={setCat} />
      <TileGrid>
        {keys.map((key) => (
          <LookTile
            key={key}
            label={FILTER_PRESETS[key].label}
            active={current === key}
            className=""
            onClick={() => {
              playPresetSound("filter", key);
              onPick(key);
            }}
          >
            <LookFrame src={frame} className="transition-transform duration-300 group-hover:scale-110" style={{ filter: FILTER_PRESETS[key].css }} />
          </LookTile>
        ))}
      </TileGrid>
    </>
  );
}

function EffectTiles({ clip, onPick }: { clip: VideoClip; onPick: (key: EffectPreset) => void }) {
  const frame = useClipLookFrame(clip);
  const [cat, setCat] = useState("All");
  const current = clip.effect ?? "none";
  const keys =
    cat === "All"
      ? (Object.keys(EFFECT_PRESETS) as EffectPreset[])
      : ["none" as EffectPreset, ...(EFFECT_CATEGORIES.find((c) => c.label === cat)?.keys ?? [])];
  return (
    <>
      <CategoryChips labels={EFFECT_CATEGORIES.map((c) => c.label)} value={cat} onChange={setCat} />
      <TileGrid>
        {keys.map((key) => (
          <LookTile
            key={key}
            label={EFFECT_PRESETS[key].label}
            active={current === key}
            className="editor-fx-tile"
            onClick={() => {
              playPresetSound("effect", key);
              onPick(key);
            }}
          >
            <LookFrame src={frame} className={`editor-fx-frame ${EFFECT_PRESETS[key].previewClass ?? ""}`} />
          </LookTile>
        ))}
      </TileGrid>
    </>
  );
}

function TransitionTiles({ clip, onPick }: { clip: VideoClip; onPick: (key: TransitionPreset) => void }) {
  const frame = useClipLookFrame(clip);
  const current = clip.transitionOut ?? "none";
  return (
    <TileGrid>
      {(Object.keys(TRANSITION_PRESETS) as TransitionPreset[])
        .filter((key) => key === "none" || TRANSITION_PRESETS[key].xfade !== null)
        .map((key) => (
          <LookTile
            key={key}
            label={key === "none" ? "Cut" : TRANSITION_PRESETS[key].label}
            active={current === key}
            className="editor-tx-tile"
            onClick={() => {
              playPresetSound("transition", key);
              onPick(key);
            }}
          >
            <LookFrame src={frame} />
            {key !== "none" && (
              <span className={`editor-tx-incoming tx-${key} absolute inset-0 flex items-center justify-center bg-[#2e3b3a] text-[12px] font-bold text-editor-text`}>
                {key === "dipToBlack" ? "" : "NEXT"}
              </span>
            )}
          </LookTile>
        ))}
    </TileGrid>
  );
}
