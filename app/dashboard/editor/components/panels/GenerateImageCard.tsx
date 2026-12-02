"use client";

// "Generate image" in the Media panel (editor Phase 7): Gemini draws a picture
// in the project's shape (POST /api/editor/ai/generate-image, the Image
// Generator's default model and price), it's saved to Assets and dropped on
// the image track at the playhead — one undo step.

import React, { useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { docDimensions, type TimelineDoc } from "@/lib/editor/types";
import { useEditorStore } from "../../store/editorStore";
import { jobKey, runAiVideoJob, useAiJobs } from "../../hooks/aiVideoJobs";
import { addAssetToTimeline } from "./shared/addAssetToTimeline";
import { Button } from "../ui";
import { playUiSound } from "../../hooks/useUiSound";

/** Gemini's nearest supported ratio to the project's frame. */
export function imageRatioFor(doc: Pick<TimelineDoc, "aspect" | "size">): string {
  const { w, h } = docDimensions(doc);
  const r = w / h;
  const options: [string, number][] = [["9:16", 9 / 16], ["2:3", 2 / 3], ["3:4", 3 / 4], ["1:1", 1], ["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9]];
  return options.reduce((best, o) => (Math.abs(o[1] - r) < Math.abs(best[1] - r) ? o : best))[0];
}

export default function GenerateImageCard() {
  const doc = useEditorStore((s) => s.doc);
  const running = useAiJobs((s) => s.running["generate-image:media"]);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ratio = imageRatioFor(doc);

  const generate = async () => {
    setError(null);
    playUiSound("think");
    try {
      const out = await runAiVideoJob("generate-image", jobKey("generate-image", "media"), "Image generation", { prompt: prompt.trim(), ratio });
      if (!out.asset) throw new Error("The picture wasn't saved to your Assets.");
      await addAssetToTimeline(out.asset);
      setPrompt("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Image generation failed");
    }
  };

  return (
    <div className={`flex flex-col gap-2 rounded-editor-md border border-editor-border bg-editor-card p-2.5 ${running ? "editor-thinking" : ""}`}>
      <span className="flex items-center gap-2 text-[12.5px] font-semibold text-editor-text">
        <ImagePlus className="h-4 w-4 text-editor-accent" /> Generate image
        <span className="ml-auto rounded bg-editor-elevated px-1.5 py-0.5 text-[10px] font-bold text-editor-text-muted">2 CREDITS</span>
      </span>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        maxLength={1000}
        rows={2}
        placeholder="Describe the picture — e.g. a cosy coffee shop at golden hour"
        aria-label="Describe the image to generate"
        className="resize-none rounded-editor-sm border border-editor-border bg-editor-elevated px-2 py-1.5 text-[12px] text-editor-text outline-none placeholder:text-editor-text-faint focus:border-editor-accent/60"
      />
      <Button variant="subtle" size="sm" className="w-full" disabled={!!running || !prompt.trim()} onClick={() => void generate()}>
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {running ? `Drawing… ${running.progress > 0 ? `${running.progress}%` : ""}` : `Generate (${ratio}) and add at the playhead`}
      </Button>
      {error && <p role="alert" className="text-[11.5px] text-error">{error}</p>}
    </div>
  );
}
