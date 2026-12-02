"use client";

// Sticky label cell for one timeline lane (UI overhaul U1): its own column
// and fill, the track's icon in its colour, its name, and the track switches
// — hide (leaves it out of preview and export), lock (no moves, trims or
// deletes) and, for tracks with sound, mute. Right-click for the same
// switches plus "Show empty tracks".

import React from "react";
import { Video, Image as ImageIcon, Type, Music2, Captions, PictureInPicture2, Eye, EyeOff, Lock, LockOpen, Volume2, VolumeX, Rows3, Magnet } from "lucide-react";
import type { TrackKind } from "@/lib/editor/types";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutPrefs } from "../../store/layoutPrefs";
import { ContextMenu, ContextMenuItem, useContextMenu } from "@/app/components/ui/ContextMenu";
import { TRACK_HEADER_PX } from "./geometry";

const TRACK_ICONS: Record<TrackKind, React.ReactNode> = {
  video: <Video className="h-3.5 w-3.5" />,
  overlay: <PictureInPicture2 className="h-3.5 w-3.5" />,
  image: <ImageIcon className="h-3.5 w-3.5" />,
  text: <Type className="h-3.5 w-3.5" />,
  audio: <Music2 className="h-3.5 w-3.5" />,
  caption: <Captions className="h-3.5 w-3.5" />,
};

const TRACK_TEXT_COLOR: Record<TrackKind, string> = {
  video: "text-editor-track-video",
  overlay: "text-editor-track-overlay",
  image: "text-editor-track-image",
  text: "text-editor-track-text",
  audio: "text-editor-track-audio",
  caption: "text-editor-track-caption",
};

/** Tracks whose clips carry sound. */
const HAS_AUDIO: TrackKind[] = ["video", "overlay", "audio"];

function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={`editor-focus flex h-5 w-5 items-center justify-center rounded-[4px] transition-colors cursor-pointer ${
        on ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-faint hover:bg-white/5 hover:text-editor-text"
      }`}
    >
      {children}
    </button>
  );
}

export default function TrackHeader({
  kind,
  label,
  heightPx,
  switches = true,
  main = false,
  clipCount,
}: {
  kind: TrackKind;
  label: string;
  heightPx: number;
  switches?: boolean;
  /** The main video lane (magnet, taller). */
  main?: boolean;
  clipCount: number;
}) {
  const state = useEditorStore((s) => s.doc.trackState?.[kind]);
  const setTrackState = useEditorStore((s) => s.setTrackState);
  const magnet = useEditorStore((s) => !!s.doc.magnet);
  const showEmpty = useLayoutPrefs((s) => s.showEmptyTracks);
  const setShowEmpty = useLayoutPrefs((s) => s.setShowEmptyTracks);
  const menu = useContextMenu();
  const hidden = !!state?.hidden;
  const locked = !!state?.locked;
  const muted = !!state?.muted;
  // The switches act on the whole track, even on a lane row ("Overlay 2").
  const name = kind === "overlay" ? "Overlay" : label;

  return (
    <div
      role="rowheader"
      aria-label={`${label} track, ${clipCount} clip${clipCount === 1 ? "" : "s"}${locked ? ", locked" : ""}${hidden ? ", hidden" : ""}`}
      onContextMenu={(e) => menu.show(e)}
      className={`group/th sticky left-0 z-20 flex flex-shrink-0 flex-col justify-center gap-1 border-r border-editor-border bg-editor-panel px-2.5 transition-colors hover:bg-[#0f1714] ${hidden ? "opacity-60" : ""}`}
      style={{ width: TRACK_HEADER_PX, height: heightPx + 6 }}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className={`flex-shrink-0 ${TRACK_TEXT_COLOR[kind]}`}>{TRACK_ICONS[kind]}</span>
        <span className="truncate text-[12px] font-medium text-editor-text-muted">{label}</span>
        {main && magnet && (
          <span title="Main track magnet on" className="ml-auto flex-shrink-0 text-editor-accent">
            <Magnet className="h-3 w-3" />
          </span>
        )}
      </div>
      {switches && (
        <div className={`-ml-0.5 flex items-center gap-0.5 transition-opacity group-hover/th:opacity-100 group-focus-within/th:opacity-100 ${locked || hidden || muted ? "opacity-100" : "opacity-40"}`}>
          <Toggle on={locked} label={locked ? `Unlock ${name} track` : `Lock ${name} track`} onClick={() => setTrackState(kind, { locked: !locked })}>
            {locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
          </Toggle>
          <Toggle on={hidden} label={hidden ? `Show ${name} track` : `Hide ${name} track`} onClick={() => setTrackState(kind, { hidden: !hidden })}>
            {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          </Toggle>
          {HAS_AUDIO.includes(kind) && (
            <Toggle on={muted} label={muted ? `Unmute ${name} track` : `Mute ${name} track`} onClick={() => setTrackState(kind, { muted: !muted })}>
              {muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            </Toggle>
          )}
        </div>
      )}
      <ContextMenu surface="editor" open={menu.open} x={menu.x} y={menu.y} onClose={menu.close}>
        <ContextMenuItem icon={locked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />} onClick={() => { menu.close(); setTrackState(kind, { locked: !locked }); }}>
          {locked ? `Unlock ${name} track` : `Lock ${name} track`}
        </ContextMenuItem>
        <ContextMenuItem icon={hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />} onClick={() => { menu.close(); setTrackState(kind, { hidden: !hidden }); }}>
          {hidden ? `Show ${name} track` : `Hide ${name} track`}
        </ContextMenuItem>
        {HAS_AUDIO.includes(kind) && (
          <ContextMenuItem icon={muted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />} onClick={() => { menu.close(); setTrackState(kind, { muted: !muted }); }}>
            {muted ? `Unmute ${name} track` : `Mute ${name} track`}
          </ContextMenuItem>
        )}
        <ContextMenuItem icon={<Rows3 className="h-4 w-4" />} onClick={() => { menu.close(); setShowEmpty(!showEmpty); }}>
          {showEmpty ? "Hide empty tracks" : "Show empty tracks"}
        </ContextMenuItem>
      </ContextMenu>
    </div>
  );
}
