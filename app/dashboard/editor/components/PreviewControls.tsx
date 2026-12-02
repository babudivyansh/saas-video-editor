"use client";

// Player chrome (UI overhaul U3). PlayerTitleBar sits above the stage:
// "Player", the canvas shape, safe zones, GPU, scopes and the canvas colour.
// PreviewControls is the transport under it: timecode on the left; start,
// frame back, play, frame forward, end and loop in the middle; preview zoom
// and full screen on the right. Every select is the editor Dropdown.

import React from "react";
import { Activity, Check, ChevronFirst, ChevronLast, Cpu, Eye, Maximize2, Repeat, ScanLine, StepBack, StepForward, ZoomIn, RectangleHorizontal } from "lucide-react";
import { useEditorStore, type PreviewZoom, type SafeZone } from "../store/editorStore";
import { docDuration } from "@/lib/editor/doc-utils";
import { originalFrame, type Aspect } from "@/lib/editor/types";
import { probeVideoSize, useAssets } from "./panels/shared/assetData";
import { Dropdown } from "./ui";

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

const ZOOMS: { value: string; label: string }[] = [
  { value: "fit", label: "Fit" },
  { value: "0.5", label: "50%" },
  { value: "1.5", label: "150%" },
  { value: "2", label: "200%" },
];
const SAFE_ZONES: { value: SafeZone; label: string }[] = [
  { value: "none", label: "No safe zone" },
  { value: "tiktok", label: "TikTok" },
  { value: "reels", label: "Reels" },
  { value: "shorts", label: "Shorts" },
];
const ASPECTS: { value: Aspect; label: string; hint: string }[] = [
  { value: "9:16", label: "9:16", hint: "Shorts, Reels, TikTok" },
  { value: "4:5", label: "4:5", hint: "Instagram feed" },
  { value: "1:1", label: "1:1", hint: "Square" },
  { value: "16:9", label: "16:9", hint: "YouTube" },
  { value: "original", label: "Original", hint: "First video's shape" },
];

export function PlayerTitleBar() {
  const aspect = useEditorStore((s) => s.doc.aspect);
  const setAspect = useEditorStore((s) => s.setAspect);
  const firstVideoAssetId = useEditorStore((s) => s.doc.tracks.video[0]?.assetId ?? null);
  const { assets: videoAssets } = useAssets("video");
  const firstVideoUrl = videoAssets.find((a) => a.id === firstVideoAssetId)?.url ?? null;
  const safeZone = useEditorStore((s) => s.safeZone);
  const setSafeZone = useEditorStore((s) => s.setSafeZone);
  const background = useEditorStore((s) => s.doc.background ?? "#000000");
  const setBackground = useEditorStore((s) => s.setBackground);
  const gpu = useEditorStore((s) => s.gpuPreview);
  const setGpu = useEditorStore((s) => s.setGpuPreview);
  const scopes = useEditorStore((s) => s.scopesOpen);
  const setScopes = useEditorStore((s) => s.setScopesOpen);

  // "Original" takes the first video's own shape, read from the file itself.
  const pickAspect = (a: Aspect) => {
    if (a !== "original") return setAspect(a);
    if (!firstVideoUrl) return;
    probeVideoSize(firstVideoUrl)
      .then(({ w, h }) => setAspect("original", originalFrame(w, h)))
      .catch(() => {});
  };

  // Round 2 (R4): the shape stays out front; everything else about how the
  // preview looks lives in one View menu.
  const [viewOpen, setViewOpen] = React.useState(false);
  const viewRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!viewOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!viewRef.current?.contains(e.target as Node)) setViewOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setViewOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [viewOpen]);
  const viewActive = safeZone !== "none" || gpu || scopes;

  return (
    <div className="editor-region-title justify-between">
      <span className="text-editor-text">Player</span>
      <div className="flex items-center gap-1.5">
        <Dropdown
          size="xs"
          ariaLabel="Aspect ratio"
          title="Canvas shape"
          icon={<RectangleHorizontal className="h-3.5 w-3.5" />}
          value={aspect}
          minWidth={200}
          onChange={pickAspect}
          options={ASPECTS.map((a) => ({ ...a, disabled: a.value === "original" && !firstVideoUrl }))}
        />
        <div ref={viewRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={viewOpen}
            onClick={() => setViewOpen((o) => !o)}
            className={`editor-focus inline-flex h-7 items-center gap-1.5 rounded-editor-sm border px-2 text-[12px] font-medium transition-colors cursor-pointer ${
              viewActive ? "border-editor-accent/50 text-editor-accent" : "border-editor-border bg-editor-card text-editor-text hover:border-editor-border-strong"
            }`}
          >
            <Eye className="h-3.5 w-3.5" /> View
          </button>
          {viewOpen && (
            <div role="menu" aria-label="Preview view" className="editor-menu absolute right-0 top-full z-50 mt-1 w-60">
              <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-editor-text-faint">Safe zone</p>
              {SAFE_ZONES.map((z) => (
                <button
                  key={z.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={safeZone === z.value}
                  onClick={() => setSafeZone(z.value)}
                  className="editor-menu-item"
                >
                  <span className="flex w-4 justify-center">{safeZone === z.value && <Check className="h-3.5 w-3.5 text-editor-accent" />}</span>
                  <ScanLine className="h-3.5 w-3.5" /> {z.label}
                </button>
              ))}
              <div className="editor-menu-sep" />
              <button type="button" role="menuitemcheckbox" aria-checked={gpu} onClick={() => setGpu(!gpu)} className="editor-menu-item" title="Colour comes from the export's own filter settings">
                <span className="flex w-4 justify-center">{gpu && <Check className="h-3.5 w-3.5 text-editor-accent" />}</span>
                <Cpu className="h-3.5 w-3.5" /> GPU preview (beta)
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={scopes}
                onClick={() => {
                  // Scopes read the GPU preview's graded frame, so they turn it on.
                  if (!scopes && !gpu) setGpu(true);
                  setScopes(!scopes);
                }}
                className="editor-menu-item"
              >
                <span className="flex w-4 justify-center">{scopes && <Check className="h-3.5 w-3.5 text-editor-accent" />}</span>
                <Activity className="h-3.5 w-3.5" /> Colour scopes
              </button>
              <div className="editor-menu-sep" />
              <label className="editor-menu-item" title="Shows behind gaps and shrunk clips, and is exported">
                <span className="w-4" />
                <span className="relative flex h-4 w-4 overflow-hidden rounded-[3px] border border-editor-border-strong" style={{ background }}>
                  <input type="color" value={background} onChange={(e) => setBackground(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Canvas colour" />
                </span>
                Canvas colour
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const transportBtn = "editor-focus flex h-8 w-8 items-center justify-center rounded-editor-sm text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text cursor-pointer";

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

  const frame = 1 / fps;
  const fullScreen = () => {
    const area = document.querySelector('[data-testid="preview-stage"]')?.closest("main");
    if (!area) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else area.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="grid h-11 w-full flex-shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-editor-border px-3">
      <span className="flex min-w-0">
        <span className="truncate rounded-full border border-editor-border bg-editor-bg/60 px-2.5 py-1 font-mono text-[12px] tabular-nums text-editor-text-faint" title="hours:minutes:seconds:frames">
          <span className="text-editor-text">{fmtTimecode(currentTime, fps)}</span>
          <span className="max-sm:hidden"> / {fmtTimecode(totalDuration, fps)}</span>
        </span>
      </span>

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => setCurrentTime(hasRange && loop ? useEditorStore.getState().doc.range!.start : 0)}
          aria-label="Go to start"
          title="Go to start (Home)"
          className={transportBtn}
        >
          <ChevronFirst className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => setCurrentTime(Math.max(0, currentTime - frame))} aria-label="Previous frame" title="Previous frame (←)" className={`${transportBtn} max-sm:hidden`}>
          <StepBack className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause (Space)" : "Play (Space)"}
          className="editor-focus mx-1 flex h-9 w-9 items-center justify-center rounded-full bg-editor-accent text-editor-bg transition-colors hover:bg-editor-accent-hover cursor-pointer"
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
        <button type="button" onClick={() => setCurrentTime(Math.min(totalDuration, currentTime + frame))} aria-label="Next frame" title="Next frame (→)" className={`${transportBtn} max-sm:hidden`}>
          <StepForward className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => setCurrentTime(docDuration(useEditorStore.getState().doc))} aria-label="Go to end" title="Go to end (End)" className={transportBtn}>
          <ChevronLast className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setLoop(!loop)}
          aria-pressed={loop}
          aria-label="Loop playback"
          title={loop ? (hasRange ? "Looping the in/out range" : "Looping the whole timeline") : "Loop playback"}
          className={`editor-focus ml-1 flex h-8 w-8 items-center justify-center rounded-editor-sm transition-colors cursor-pointer ${loop ? "bg-editor-accent/15 text-editor-accent" : "text-editor-text-muted hover:bg-white/5 hover:text-editor-text"}`}
        >
          <Repeat className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-1 max-md:hidden">
        <Dropdown
          size="xs"
          ariaLabel="Preview zoom"
          icon={<ZoomIn className="h-3.5 w-3.5" />}
          value={String(zoom)}
          onChange={(v) => setZoom(v === "fit" ? "fit" : (Number(v) as PreviewZoom))}
          options={ZOOMS}
        />
        <button type="button" onClick={fullScreen} aria-label="Full screen preview" title="Full screen (Esc to leave)" className={transportBtn}>
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
