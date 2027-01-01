"use client";
import { useEffect, useRef, useState } from "react";
import type { ClipView } from "@/lib/video-studio/view";
import { modelName } from "./ModelPicker";
import { isActive } from "./useVideoClips";

// One clip: being made, finished or failed. A finished clip plays silently on
// hover or focus, and with its own controls (and sound) once pressed.

const STAGE_TEXT = { waiting: "Waiting for a free slot", creating: "Creating your clip", saving: "Saving to your Assets" } as const;

function elapsed(from: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(from)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const cardButton = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[12px] font-semibold text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-50";

export function ClipCard({ clip, onCancel, onDownload, onRunAgain, onDelete, onCaptions, onEditor, onLastFrame, onFinish, onReport, finishCredits, busy }: {
  clip: ClipView;
  onCancel: () => void;
  onDownload: () => void;
  onRunAgain: () => void;
  onDelete: () => void;
  onCaptions: () => void;
  onEditor: () => void;
  onLastFrame: () => void;
  onFinish: () => void;
  onReport: () => void;
  /** What turning this draft into 1080p costs; null when it can't be. */
  finishCredits: number | null;
  busy?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [opened, setOpened] = useState(false);
  const [broken, setBroken] = useState(false);
  const active = isActive(clip);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);

  const { settings } = clip;
  const [w, h] = (settings.aspect ?? "9:16").split(":").map(Number);
  const label = settings.prompt.length > 90 ? `${settings.prompt.slice(0, 87)}…` : settings.prompt;

  function preview(play: boolean) {
    const v = videoRef.current;
    if (!v || opened) return;
    if (!play) { v.pause(); v.currentTime = 0; return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    v.muted = true;
    void v.play().catch(() => {});
  }
  function open() {
    const v = videoRef.current;
    if (!v) return;
    setOpened(true);
    v.muted = false;
    v.currentTime = 0;
    void v.play().catch(() => {});
    v.focus();
  }

  return (
    <li className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line bg-surface-1 p-2.5">
      <div className="relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-black/40" style={active || (clip.url && !broken) ? { aspectRatio: `${w} / ${h}`, maxHeight: 420 } : { minHeight: 120 }}
           onMouseEnter={() => preview(true)} onMouseLeave={() => preview(false)}>
        {clip.url && !broken ? (
          <>
            <video ref={videoRef} src={clip.url} poster={clip.thumbnailUrl ?? undefined} preload="metadata" playsInline loop={!opened} controls={opened} tabIndex={opened ? 0 : -1}
                   aria-label={`AI video: ${label}`} onError={() => setBroken(true)} className="h-full w-full object-contain" />
            {!opened && (
              <button type="button" onClick={open} onFocus={() => preview(true)} onBlur={() => preview(false)} aria-label={`Play with sound: ${label}`}
                      className="absolute inset-0 flex items-end justify-start p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white"><svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg></span>
              </button>
            )}
          </>
        ) : active ? (
          <div className="flex flex-col items-center gap-3 p-4 text-center">
            <span aria-hidden="true" className={`h-7 w-7 rounded-full border-2 border-line-strong ${clip.stage === "waiting" ? "" : "border-t-primary motion-safe:animate-spin"}`} />
            <p className="text-[13px] font-semibold text-fg">{STAGE_TEXT[clip.stage as keyof typeof STAGE_TEXT]}</p>
            <p className="text-[12px] tabular-nums text-fg-subtle">{elapsed(clip.createdAt, now)}</p>
          </div>
        ) : (
          <p className="p-4 text-center text-[13px] text-fg-muted">{broken ? "This link has expired. Reload the page to play the clip." : clip.message ?? "This clip didn't work. Your credits are back."}</p>
        )}
        {clip.draft && <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">Draft</span>}
      </div>
      <div className="min-w-0">
        <p className="line-clamp-2 text-[12.5px] text-fg" title={settings.prompt}>{settings.prompt}</p>
        <p className="mt-0.5 truncate text-[11.5px] text-fg-subtle">{modelName(settings.modelId)} · {clip.seconds} s · {settings.quality} · {clip.credits} credits{clip.stage === "failed" || clip.stage === "cancelled" || clip.stage === "withheld" ? " refunded" : ""}</p>
      </div>
      {clip.draft?.expiresAt && <p className="text-[12px] text-fg-subtle">Draft. Finish it in 1080p before {new Date(clip.draft.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}.</p>}
      {clip.storageFull && <p className="text-[12px] text-warning">Your storage is full, so this clip isn&apos;t in Assets. Free some space, or download it here.</p>}
      <div className="mt-auto flex flex-wrap gap-1.5">
        {active ? (
          <button type="button" className={cardButton} onClick={onCancel} disabled={busy || clip.stage === "saving"}>{busy ? "Cancelling…" : "Cancel"}</button>
        ) : (
          <>
            {clip.url && finishCredits !== null && <button type="button" className={`${cardButton} w-full border-primary/60 text-fg`} onClick={onFinish} disabled={busy}>Finish in 1080p · {finishCredits} credits</button>}
            {clip.url && clip.assetId && <button type="button" className={cardButton} onClick={onCaptions} disabled={busy}>Add captions</button>}
            {clip.url && clip.assetId && <button type="button" className={cardButton} onClick={onEditor} disabled={busy}>Open in editor</button>}
            {clip.url && <button type="button" className={cardButton} onClick={onDownload}>Download</button>}
            <button type="button" className={cardButton} onClick={onRunAgain}>{clip.stage === "done" ? "Run again" : "Try again"}</button>
            <button type="button" className={cardButton} onClick={onDelete} disabled={busy}>{clip.stage === "done" ? "Delete" : "Dismiss"}</button>
            {clip.hasLastFrame && <button type="button" className={cardButton} onClick={onLastFrame} disabled={busy}>Use last frame</button>}
            {clip.assetId && <button type="button" className={cardButton} onClick={onReport}>Report</button>}
          </>
        )}
      </div>
    </li>
  );
}
