"use client";

// Full-screen export page (redesign 2026-10): pre-export checks, then
// confirm credit cost → wait for autosave to flush → POST
// /api/editor/render → poll the project every 3s → download link.
// The server renders from the saved editorDoc in the DB, never from a client
// payload, so the "waiting for save" gate matters.

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/app/components/AuthContext";
import { useEditorStore } from "../store/editorStore";
import { docDuration } from "@/lib/editor/doc-utils";
import { hasBlockingCheck, runExportChecks } from "@/lib/editor/export-checks";
import { docDimensions, type TrackKind } from "@/lib/editor/types";
import { useInsufficientCredits } from "@/app/components/billing/CreditModalContext";
import { useReviewPromptTrigger } from "@/app/components/reviews/ReviewPromptProvider";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { clientAuthToken } from "@/lib/client-session";
import { useUpgradePrompt } from "@/app/components/captions/useUpgradePrompt";
import { effectivePlan } from "@/lib/plans/effective-plan";
import { tierAtLeast, TIER_LABEL } from "@/lib/plans/tiers";
import { EXPORT_SIZES, FRAME_RATES, type ExportSize } from "@/lib/editor/types";
import { EXPORT_4K_MAX_SECONDS, EXPORT_4K_MIN_TIER, exportFrame, type ExportQuality } from "@/lib/editor/export-quality";
import { downloadHref } from "@/lib/download-file";

type Stage = "confirm" | "waiting-save" | "rendering" | "done" | "error";

const CREDIT_COST = 1;
const POLL_MS = 3000;

export default function ExportModal() {
  const { user, refreshUser } = useAuth();
  const upgrade = useUpgradePrompt();
  const [quality, setQuality] = useState<ExportQuality>("1080p");
  const can4k = tierAtLeast(effectivePlan(user).tier, EXPORT_4K_MIN_TIER);
  const insufficientCredits = useInsufficientCredits();
  const setExportOpen = useEditorStore((s) => s.setExportOpen);
  const projectId = useEditorStore((s) => s.projectId);
  const doc = useEditorStore((s) => s.doc);
  const saveState = useEditorStore((s) => s.saveState);
  const setFps = useEditorStore((s) => s.setFps);
  const setNormalizeAudio = useEditorStore((s) => s.setNormalizeAudio);
  const setCleanVoice = useEditorStore((s) => s.setCleanVoice);
  const setExportOptions = useEditorStore((s) => s.setExportOptions);
  const select = useEditorStore((s) => s.select);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);

  const [stage, setStage] = useState<Stage>("confirm");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const fireReviewPrompt = useReviewPromptTrigger();
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const close = () => {
    if (poll.current) clearInterval(poll.current);
    setExportOpen(false);
  };

  // If the user clicked Export while a save was pending, start once it flushes.
  // "conflict" and "error" will never resolve to "saved" on their own — surface
  // them immediately instead of leaving the modal on "Saving your latest
  // changes…" forever.
  useEffect(() => {
    if (stage !== "waiting-save") return;
    if (saveState === "saved") startRender();
    else if (saveState === "conflict") {
      setError("This project was saved from another tab or device since you opened it. Reload the latest version from the editor before exporting.");
      setStage("error");
    } else if (saveState === "error") {
      setError("Your latest changes couldn't be saved, so we can't export yet. Check your connection and try again.");
      setStage("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, saveState]);

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
  }, []);

  async function startRender() {
    setStage("rendering");
    setProgress(0);
    try {
      const token = clientAuthToken();
      const res = await fetch("/api/editor/render", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, quality }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 402) {
          insufficientCredits.open({ required: data.required, balance: data.balance, action: "Export" });
          setStage("confirm");
          return;
        }
        throw new Error(data.message ?? data.error ?? "Export failed to start");
      }

      poll.current = setInterval(async () => {
        try {
          const r = await fetch(`/api/projects/${projectId}`, {
            headers: { Authorization: `Bearer ${clientAuthToken()}` },
          });
          const { project } = await r.json();
          setProgress(project.progress ?? 0);
          if (project.status === "completed" && project.videoUrl) {
            if (poll.current) clearInterval(poll.current);
            setVideoUrl(project.videoUrl);
            setStage("done");
            refreshUser();
            // Fired once, right on the export-complete screen — never
            // mid-render. lib/reviews/prompt-triggers.ts owns eligibility/
            // throttling; this only asks and shows the modal if it says yes.
            fireReviewPrompt("export_complete", { featureHint: "ai_video_editor" }).catch(() => { /* non-critical */ });
          } else if (project.status === "failed") {
            if (poll.current) clearInterval(poll.current);
            setError(
              project.failureReason
                ? `${project.failureReason} Your credit was refunded.`
                : "Render failed — your credit was refunded.",
            );
            setStage("error");
            refreshUser();
          }
        } catch {
          /* transient poll error — keep polling */
        }
      }, POLL_MS);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
      setStage("error");
    }
  }

  const onConfirm = () => {
    if (hasBlockingCheck(runExportChecks(doc))) return;
    if ((user?.credits ?? 0) < CREDIT_COST) {
      close();
      insufficientCredits.open({ required: CREDIT_COST, balance: user?.credits ?? 0, action: "Export" });
      return;
    }
    if (saveState !== "saved") setStage("waiting-save");
    else startRender();
  };

  const duration = docDuration(doc);
  const checks = runExportChecks(doc);
  const blocked = hasBlockingCheck(checks);
  const frame = exportFrame(docDimensions(doc), quality);
  const resolution = `${frame.w}×${frame.h}`;
  const tooLong4k = duration > EXPORT_4K_MAX_SECONDS;

  // Full-screen like the upgrade page (no drawers). It can't be dismissed while
  // a render is being started — the server is already charging for it.
  const busy = stage === "rendering" || stage === "waiting-save";
  const step = stage === "waiting-save" ? 0 : stage === "rendering" ? (progress >= 95 ? 2 : 1) : stage === "done" ? 3 : -1;

  const showMe = (at?: number, clip?: { track: TrackKind; id: string }) => {
    if (at != null) setCurrentTime(at);
    if (clip) select({ track: clip.track, clipId: clip.id });
    close();
  };

  return (
    // A compact dialog over the editor (UI overhaul U6): the full-screen
    // page left two thirds of the screen empty.
    <Modal open onClose={busy ? () => {} : close} title="Export" maxWidth="max-w-[820px]">
      <div className="grid w-full gap-5 md:grid-cols-[minmax(0,1fr)_340px]">
        {/* Left: what's going out, and what we checked */}
        <div className="flex flex-col gap-4">
          <section>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">What you&apos;re exporting</p>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Shape" value={doc.aspect === "original" ? "Original" : doc.aspect} />
              <Stat label="Length" value={fmtLen(duration)} />
              <Stat label="Resolution" value={resolution} />
              <Stat label="Format" value="MP4" />
            </div>
          </section>
          <section>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">Checked before export</p>
            <ul className="flex flex-col gap-2">
              {checks.map((c) => (
                <li key={c.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13.5px]">
                  <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${
                    c.level === "ok" ? "bg-success/15 text-success" : c.level === "block" ? "bg-error/15 text-error" : c.level === "warn" ? "bg-warning/15 text-warning" : "bg-surface-3 text-fg-muted"
                  }`}>{c.level === "ok" ? "✓" : c.level === "info" ? "i" : "!"}</span>
                  <span className="flex-1 text-fg">{c.message}</span>
                  {(c.at != null || c.clip) && !busy && (
                    <button type="button" onClick={() => showMe(c.at, c.clip)} className="flex-shrink-0 text-[12.5px] font-semibold text-primary hover:underline">Show me</button>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-fg-subtle">Warnings don&apos;t stop the export — they&apos;re things people often miss.</p>
          </section>
        </div>

        {/* Right: the action and its progress */}
        <aside className="flex flex-col gap-3.5 rounded-xl border border-line bg-surface-1/40 p-4">
          {stage === "confirm" && (
            <>
              <h2 className="text-[17px] font-bold text-fg">Ready to export</h2>
              <p className="text-[13px] leading-relaxed text-fg-muted">
                Rendering happens on our servers — you can keep editing while it runs. Preview and export are closely matched, though text may differ by a pixel or two.
              </p>
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">Quality</span>
                <div className="grid grid-cols-2 rounded-xl border border-line bg-surface-1 p-1 text-[13px] font-semibold" role="radiogroup" aria-label="Quality">
                  <button type="button" role="radio" aria-checked={quality === "1080p"} onClick={() => setQuality("1080p")} className={`rounded-lg py-2 ${quality === "1080p" ? "bg-fg text-bg" : "text-fg-muted hover:text-fg"}`}>1080p</button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={quality === "4k"}
                    disabled={can4k && tooLong4k}
                    onClick={() => (can4k ? setQuality("4k") : upgrade())}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 disabled:opacity-40 ${quality === "4k" ? "bg-fg text-bg" : "text-fg-muted hover:text-fg"}`}
                  >
                    4K{!can4k && <span className="rounded-full border border-warning/30 bg-warning/10 px-1.5 text-[11px] text-warning">{TIER_LABEL[EXPORT_4K_MIN_TIER]}</span>}
                  </button>
                </div>
                {can4k && tooLong4k && <p className="text-[12px] text-fg-subtle">4K takes videos up to {EXPORT_4K_MAX_SECONDS / 60} minutes.</p>}
                {quality === "4k" && <p className="text-[12px] text-fg-subtle">4K renders take several times longer than 1080p.</p>}
              </div>
              {/* Frame rate is saved on the project (doc.fps) and read by the render. */}
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">Frame rate</span>
                <div className="grid grid-cols-4 rounded-xl border border-line bg-surface-1 p-1 text-[13px] font-semibold" role="radiogroup" aria-label="Frame rate">
                  {FRAME_RATES.map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={(doc.fps ?? 30) === f}
                      onClick={() => setFps(f)}
                      className={`rounded-lg py-2 ${(doc.fps ?? 30) === f ? "bg-fg text-bg" : "text-fg-muted hover:text-fg"}`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                {(doc.fps ?? 30) === 60 && <p className="text-[12px] text-fg-subtle">60 fps renders take about twice as long.</p>}
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">File size</span>
                <div className="grid grid-cols-3 rounded-xl border border-line bg-surface-1 p-1 text-[13px] font-semibold" role="radiogroup" aria-label="File size">
                  {(Object.keys(EXPORT_SIZES) as ExportSize[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={(doc.exportSize ?? "balanced") === k}
                      onClick={() => setExportOptions({ exportSize: k })}
                      className={`rounded-lg py-2 ${(doc.exportSize ?? "balanced") === k ? "bg-fg text-bg" : "text-fg-muted hover:text-fg"}`}
                    >
                      {EXPORT_SIZES[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <label className={`flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13px] text-fg-muted ${doc.range ? "" : "opacity-50"}`}>
                <span>
                  <b className="text-fg">Export only the in/out range</b>
                  <span className="block text-[12px] text-fg-subtle">
                    {doc.range ? `${doc.range.start.toFixed(1)}s to ${doc.range.end.toFixed(1)}s` : "Set a range with I and O on the timeline first."}
                  </span>
                </span>
                <input type="checkbox" disabled={!doc.range} checked={!!doc.exportRange && !!doc.range} onChange={(e) => setExportOptions({ exportRange: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13px] text-fg-muted">
                <span>
                  <b className="text-fg">Normalise loudness</b>
                  <span className="block text-[12px] text-fg-subtle">Evens the mix out to -14 LUFS, the level TikTok, Reels and YouTube play at.</span>
                </span>
                <input type="checkbox" checked={!!doc.normalizeAudio} onChange={(e) => setNormalizeAudio(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13px] text-fg-muted">
                <span>
                  <b className="text-fg">Clean up voice</b>
                  <span className="block text-[12px] text-fg-subtle">Removes background noise and hum, and makes the voice clearer.</span>
                </span>
                <input type="checkbox" checked={!!doc.cleanVoice} onChange={(e) => setCleanVoice(e.target.checked ? (doc.cleanVoice ?? { denoise: "light" }) : null)} className="h-4 w-4 accent-[var(--primary)]" />
              </label>
              <div className="flex items-center justify-between rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13px] text-fg-muted">
                <span><b className="text-fg">{CREDIT_COST} credit</b> · refunded if the render fails</span>
                <span className="text-fg-subtle">{(user?.credits ?? 0).toLocaleString()} left</span>
              </div>
              <Button type="button" onClick={onConfirm} disabled={blocked} className="w-full">Export video ({CREDIT_COST} credit)</Button>
              <Button type="button" variant="secondary" onClick={close} className="w-full">Back to editing</Button>
            </>
          )}

          {(busy || stage === "done") && (
            <>
              <h2 className="text-[17px] font-bold text-fg">{stage === "done" ? "Your video is ready" : "Rendering your video"}</h2>
              <div role="status" aria-live="polite" className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between text-[13px]">
                  <b className="text-[15px] text-fg">{stage === "done" ? 100 : progress}%</b>
                  <span className="text-fg-subtle">{stage === "waiting-save" ? "saving your latest changes" : stage === "done" ? "done" : "on our servers"}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stage === "done" ? 100 : progress} aria-label="Export progress">
                  <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${stage === "done" ? 100 : Math.max(progress, 4)}%` }} />
                </div>
                <ol className="flex flex-col gap-2 text-[13px]">
                  {["Saving your latest changes", `Rendering ${resolution}`, "Saving to your Assets"].map((label, i) => (
                    <li key={label} className={`flex items-center gap-2.5 ${i > step ? "text-fg-subtle" : "text-fg"}`}>
                      <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[12px] font-bold ${i < step ? "bg-success/15 text-success" : i === step ? "bg-primary text-on-primary" : "bg-surface-3 text-fg-subtle"}`}>{i < step ? "✓" : i + 1}</span>
                      {label}
                    </li>
                  ))}
                </ol>
              </div>
              {stage === "done" && videoUrl ? (
                <>
                  <a href={downloadHref(videoUrl, `clipiro-export-${resolution}.mp4`)} download={`clipiro-export-${resolution}.mp4`}
                     className="inline-flex w-full items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                    Download MP4
                  </a>
                  <Button type="button" variant="secondary" onClick={close} className="w-full">Back to editing</Button>
                </>
              ) : (
                <p className="text-[12px] text-fg-subtle">Keep this open or come back later — the finished video is saved to your Assets either way.</p>
              )}
            </>
          )}

          {stage === "error" && (
            <>
              <h2 className="text-[17px] font-bold text-fg">Export didn&apos;t finish</h2>
              <p role="alert" className="text-sm text-error">{error}</p>
              <Button type="button" onClick={() => { setError(null); setStage("confirm"); }} className="w-full">Try again</Button>
              <Button type="button" variant="secondary" onClick={close} className="w-full">Back to editing</Button>
            </>
          )}
        </aside>
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface-1 px-3 py-2.5">
      <p className="text-[12px] text-fg-subtle">{label}</p>
      <p className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-fg">{value}</p>
    </div>
  );
}

function fmtLen(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
