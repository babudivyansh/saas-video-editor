"use client";

// Transport and view controls under the preview (editor Phase 3): go to
// start, play/pause, timecode with frames, loop, zoom, platform safe zones,
// canvas colour and full screen.

import React from "react";
import { Activity, Cpu, Maximize2, Repeat, ScanLine, ZoomIn } from "lucide-react";
import { useEditorStore, type PreviewZoom, type SafeZone } from "../store/editorStore";

/**
 * hh:mm:ss:ff at the project frame rate, the pro-editor timecode. The old
 * m:ss:ff read "0:38:26" for a 38-second clip, which looked like 38 minutes.
 */
export function fmtTimecode(t: number, fps: number): string {
  const whole = Math.floor(t);
  const h = Math.floor(whole / 3600);
  const m = Math.floor(whole / 60) % 60;
  const s = whole % 60;
  const f = Math.min(fps - 1, Math.floor((t - whole) * fps));
  return [h, m, s, f].map((n) => n.toString().padStart(2, "0")).join(":");
}

const ZOOMS: { key: PreviewZoom; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: 0.5, label: "50%" },
  { key: 1.5, label: "150%" },
  { key: 2, label: "200%" },
];
const SAFE_ZONES: { key: SafeZone; label: string }[] = [
  { key: "none", label: "No safe zone" },
  { key: "tiktok", label: "TikTok" },
  { key: "reels", label: "Reels" },
  { key: "shorts", label: "Shorts" },
];

const selectClass =
  "h-7 cursor-pointer rounded-editor-sm border border-editor-border bg-editor-card px-1.5 text-[11px] text-editor-text-muted outline-none hover:text-editor-text focus-visible:ring-2 focus-visible:ring-editor-accent";

export default function PreviewControls({ totalDuration }: { totalDuration: number }) {
  const playing = useEditorStore((s) => s.playing);
  const setPlaying = useEditorStore((s) => s.setPlaying);
  const currentTime = useEditorStore((s) => s.currentTime);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const fps = useEditorStore((s) => s.doc.fps ?? 30);
  const loop = useEditorStore((s) => s.loopPlayback);
  const setLoop = useEditorStore((s) => s.setLoopPlayback);
  const hasRange = useEditorStore((s) => !!s.doc.range);
  const zoom = useEditorStore((s) => s.previewZoom);
  const setZoom = useEditorStore((s) => s.setPreviewZoom);
  const safeZone = useEditorStore((s) => s.safeZone);
  const setSafeZone = useEditorStore((s) => s.setSafeZone);
  const background = useEditorStore((s) => s.doc.background ?? "#000000");
  const setBackground = useEditorStore((s) => s.setBackground);
  const gpu = useEditorStore((s) => s.gpuPreview);
  const setGpu = useEditorStore((s) => s.setGpuPreview);
  const scopes = useEditorStore((s) => s.scopesOpen);
  const setScopes = useEditorStore((s) => s.setScopesOpen);

  const fullScreen = () => {
    const area = document.querySelector('[data-testid="preview-stage"]')?.parentElement?.parentElement;
    if (!area) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else area.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="flex w-full flex-shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-2">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setCurrentTime(hasRange && loop ? useEditorStore.getState().doc.range!.start : 0)}
          aria-label="Go to start"
          className="rounded-full p-2 text-editor-text-muted transition-colors hover:bg-editor-card hover:text-editor-text cursor-pointer"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
            <path d="M6 5h2v14H6zM20 5l-10 7 10 7V5z" />
          </svg>
        </button>
        <button
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? "Pause" : "Play"}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-editor-accent text-editor-bg transition-colors hover:bg-editor-accent-hover cursor-pointer"
        >
          {playing ? (
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
              <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 translate-x-[1px]">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
        <span className="font-mono text-xs tabular-nums text-editor-text-faint" title="hours:minutes:seconds:frames">
          <span className="text-editor-text">{fmtTimecode(currentTime, fps)}</span> / {fmtTimecode(totalDuration, fps)}
        </span>
        <button
          type="button"
          onClick={() => setLoop(!loop)}
          aria-pressed={loop}
          title={loop ? (hasRange ? "Looping the in/out range" : "Looping the whole timeline") : "Loop playback"}
          className={`rounded-editor-sm p-1.5 transition-colors cursor-pointer ${loop ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-muted hover:bg-editor-card hover:text-editor-text"}`}
        >
          <Repeat className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-1.5 max-md:hidden">
        <label className="flex items-center gap-1 text-editor-text-faint" title="Preview zoom">
          <ZoomIn className="h-3.5 w-3.5" />
          <span className="sr-only">Preview zoom</span>
          <select
            className={selectClass}
            value={String(zoom)}
            onChange={(e) => setZoom(e.target.value === "fit" ? "fit" : (Number(e.target.value) as PreviewZoom))}
          >
            {ZOOMS.map((z) => (
              <option key={String(z.key)} value={String(z.key)}>{z.label}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-editor-text-faint" title="Show where each app's buttons and captions cover the video">
          <ScanLine className="h-3.5 w-3.5" />
          <span className="sr-only">Safe zone</span>
          <select className={selectClass} value={safeZone} onChange={(e) => setSafeZone(e.target.value as SafeZone)}>
            {SAFE_ZONES.map((z) => (
              <option key={z.key} value={z.key}>{z.label}</option>
            ))}
          </select>
        </label>
        <label
          className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-editor-sm border border-editor-border"
          title="Canvas colour (shows behind gaps and shrunk clips, and is exported)"
          style={{ background }}
        >
          <span className="sr-only">Canvas colour</span>
          <input type="color" value={background} onChange={(e) => setBackground(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
        </label>
        <button
          type="button"
          onClick={() => setGpu(!gpu)}
          aria-pressed={gpu}
          title={gpu ? "GPU preview on (beta): colour comes from the export's own filter settings" : "GPU preview (beta)"}
          className={`flex items-center gap-1 rounded-editor-sm px-1.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${gpu ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-muted hover:bg-editor-card hover:text-editor-text"}`}
        >
          <Cpu className="h-3.5 w-3.5" /> GPU
        </button>
        <button
          type="button"
          onClick={() => {
            // Scopes read the GPU preview's graded frame, so they turn it on.
            if (!scopes && !gpu) setGpu(true);
            setScopes(!scopes);
          }}
          aria-pressed={scopes}
          title="Colour scopes: histogram, waveform, vectorscope"
          className={`flex items-center gap-1 rounded-editor-sm px-1.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${scopes ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-muted hover:bg-editor-card hover:text-editor-text"}`}
        >
          <Activity className="h-3.5 w-3.5" /> Scopes
        </button>
        <button
          type="button"
          onClick={fullScreen}
          aria-label="Full screen preview"
          title="Full screen (Esc to leave)"
          className="rounded-editor-sm p-1.5 text-editor-text-muted transition-colors hover:bg-editor-card hover:text-editor-text cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
