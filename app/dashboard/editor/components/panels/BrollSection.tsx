"use client";

// "Generate B-roll" in the AI tools → Video tab (editor Phase 7). Takes the
// captions over the marked range (I/O), the selected caption, or the caption
// under the playhead, has AutoClip's B-roll generator draw a cutaway for what
// is being said, and lays it over that stretch on an overlay lane — one undo
// step. With no captions, the user describes the shot instead.

import React, { useState } from "react";
import { Clapperboard, Loader2 } from "lucide-react";
import { docDimensions, type CaptionClip, type TimelineDoc } from "@/lib/editor/types";
import { BROLL_CREDITS, BROLL_MAX_SEC, BROLL_MIN_SEC } from "@/lib/editor/ai-video-pricing";
import { useEditorStore } from "../../store/editorStore";
import { jobKey, placeBroll, runAiVideoJob, useAiJobs } from "../../hooks/aiVideoJobs";
import { Button, showPanelToast } from "../ui";
import { playUiSound } from "../../hooks/useUiSound";

type FixedAspect = "9:16" | "16:9" | "1:1" | "4:5";

/** The B-roll's shape: the project's, or the nearest one for an "Original" project. */
export function brollAspect(doc: Pick<TimelineDoc, "aspect" | "size">): FixedAspect {
  if (doc.aspect !== "original") return doc.aspect;
  const { w, h } = docDimensions(doc);
  return w > h * 1.2 ? "16:9" : h > w * 1.2 ? "9:16" : "1:1";
}

/** Where the B-roll goes and what is said there. */
export function brollTarget(doc: TimelineDoc, selectedCaptionId: string | null, playhead: number): { start: number; end: number; text: string; source: string } {
  const caps = doc.tracks.caption;
  const overlapping = (s: number, e: number) => caps.filter((c) => c.timelineStart < e && c.timelineStart + c.duration > s);
  const join = (cs: CaptionClip[]) => cs.map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
  if (doc.range && doc.range.end > doc.range.start) {
    return { start: doc.range.start, end: doc.range.end, text: join(overlapping(doc.range.start, doc.range.end)), source: "the marked range" };
  }
  const selected = selectedCaptionId ? caps.find((c) => c.id === selectedCaptionId) : undefined;
  const cue = selected ?? caps.find((c) => playhead >= c.timelineStart && playhead < c.timelineStart + c.duration);
  if (cue) return { start: cue.timelineStart, end: cue.timelineStart + cue.duration, text: cue.text, source: selected ? "the selected caption" : "the caption at the playhead" };
  return { start: playhead, end: playhead + 3, text: "", source: "the playhead" };
}

export default function BrollSection() {
  const doc = useEditorStore((s) => s.doc);
  const selection = useEditorStore((s) => s.selection);
  const playhead = useEditorStore((s) => s.currentTime);
  const running = useAiJobs((s) => s.running["broll:timeline"]);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);

  const target = brollTarget(doc, selection?.track === "caption" ? selection.clipId : null, playhead);
  const length = Math.min(BROLL_MAX_SEC, Math.max(BROLL_MIN_SEC, target.end - target.start));
  const canRun = !running && (!!target.text || !!prompt.trim());

  const generate = async () => {
    setError(null);
    playUiSound("think");
    try {
      const out = await runAiVideoJob("broll", jobKey("broll", "timeline"), "B-roll", {
        text: target.text, prompt: prompt.trim() || undefined, aspect: brollAspect(doc), durationSec: length,
      });
      placeBroll(out, target.start, length);
      playUiSound("magic");
      showPanelToast("B-roll added on an overlay lane · Ctrl+Z to undo");
    } catch (e) {
      setError(e instanceof Error ? e.message : "B-roll failed");
    }
  };

  return (
    <div className={`flex flex-col gap-2 rounded-editor-md border border-editor-border bg-editor-card p-2.5 ${running ? "editor-thinking" : ""}`}>
      <span className="flex items-center gap-2 text-[12.5px] font-semibold text-editor-text">
        <Clapperboard className="h-4 w-4 text-editor-accent" /> Generate B-roll
        <span className="ml-auto rounded bg-editor-elevated px-1.5 py-0.5 text-[10px] font-bold text-editor-text-muted">{BROLL_CREDITS} CREDIT</span>
      </span>
      {target.text ? (
        <p className="text-[11px] leading-snug text-editor-text-muted">
          For {target.source}: <span className="text-editor-text">“{target.text.slice(0, 120)}{target.text.length > 120 ? "…" : ""}”</span>
        </p>
      ) : (
        <p className="text-[11px] leading-snug text-editor-text-muted">No captions here — describe the shot, or mark a range with I and O over captioned speech.</p>
      )}
      <input
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        maxLength={200}
        placeholder={target.text ? "Optional: describe the shot" : "e.g. a busy street market at dusk"}
        aria-label="Describe the B-roll shot"
        className="rounded-editor-sm border border-editor-border bg-editor-elevated px-2 py-1.5 text-[12px] text-editor-text outline-none placeholder:text-editor-text-faint focus:border-editor-accent/60"
      />
      <Button variant="subtle" size="sm" className="w-full" disabled={!canRun} onClick={() => void generate()}>
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {running ? `Drawing the shot… ${running.progress > 0 ? `${running.progress}%` : ""}` : `Add ${length.toFixed(1)} s of B-roll`}
      </Button>
      <p className="text-[10.5px] leading-snug text-editor-text-faint">A generated still with a slow camera move, laid over the speech on an overlay lane (up to {BROLL_MAX_SEC} s).</p>
      {error && <p role="alert" className="text-[11.5px] text-error">{error}</p>}
    </div>
  );
}
