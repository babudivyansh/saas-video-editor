"use client";

// AI actions on a video clip (editor Phase 7) — the video and overlay
// inspectors' "AI" tab, and the AI tools panel's Video tab for the selected
// clip. Each runs one /api/editor/ai/* route on the part of the clip that is
// on the timeline and lands as ONE undo step (hooks/aiVideoJobs.ts):
//   Smart reframe       follow the speaker: focus keyframes on the clip
//   Auto-enhance colour a fine-tune, like Match colours (free)
//   Upscale             SeedVR2 to 1080p/1440p/4K, swapped onto the clip
//   Remove background   a cut-out (alpha WebM), swapped onto the clip
//   Remove subtitles    the Subtitle Remover, swapped onto the clip
//   Dub                 the voice in another language, under the clip

import React, { useEffect, useState } from "react";
import { Crop, Eraser, Languages, Loader2, ScanFace, Sparkles, Subtitles, Wand2 } from "lucide-react";
import Link from "next/link";
import type { OverlayClip, VideoAdjust, VideoClip } from "@/lib/editor/types";
import { isNeutral } from "@/lib/editor/video-look";
import { DUB_LANGUAGES } from "@/lib/languages";
import { subtitleRemoverCredits } from "@/lib/subtitle-remover-pricing";
import {
  BG_REMOVAL_MAX_SEC, DUB_MAX_SEC, REFRAME_CREDITS, UPSCALE_MAX_SEC, UPSCALE_SHORT_SIDE, UPSCALE_TARGETS,
  bgRemovalCredits, upscaleCredits, type UpscaleTarget,
} from "@/lib/editor/ai-video-pricing";
import { clientAuthToken } from "@/lib/client-session";
import { useEditorStore } from "../../store/editorStore";
import { probeVideoSize, useAssets } from "../panels/shared/assetData";
import { AiJobError, applyReframe, clipRange, jobKey, placeDub, runAiVideoJob, swapClipAsset, useAiJobs, type AiVideoTool } from "../../hooks/aiVideoJobs";
import { Button, PillGroup, PropertyCard, SelectField, showPanelToast } from "../ui";
import { playUiSound } from "../../hooks/useUiSound";

/** AutoClip's default dub rate (credits per started minute); the route charges the admin-set rate. */
const DUB_CREDITS_PER_MIN = 20;
const UPSCALE_LABEL: Record<UpscaleTarget, string> = { "1080p": "1080p", "1440p": "1440p", "2160p": "4K" };

const tag = (text: string, tone: "free" | "paid" | "pro" = "paid") =>
  <span className={`ml-auto flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${tone === "free" ? "bg-editor-accent/15 text-editor-accent" : tone === "pro" ? "bg-warning/15 text-warning" : "bg-editor-elevated text-editor-text-muted"}`}>{text}</span>;

type Track = "video" | "overlay";

export default function AiVideoCard({ clip, track }: { clip: VideoClip | OverlayClip; track: Track }) {
  const aspect = useEditorStore((s) => s.doc.aspect);
  const running = useAiJobs((s) => s.running);
  const { assets } = useAssets("video");
  const asset = assets.find((a) => a.id === clip.assetId);
  const [probed, setProbed] = useState<{ url: string; w: number; h: number } | null>(null);
  const [target, setTarget] = useState<UpscaleTarget>("1080p");
  const [subsMode, setSubsMode] = useState<"bottom" | "auto">("bottom");
  const [subject, setSubject] = useState<"person" | "object">("person");
  const [lang, setLang] = useState(DUB_LANGUAGES[0]!.label);
  const [error, setError] = useState<{ text: string; upgrade?: boolean } | null>(null);
  const [enhancing, setEnhancing] = useState(false);

  // The source's size prices an upscale (and hides targets it already meets).
  useEffect(() => {
    let live = true;
    const url = asset?.url;
    if (url) probeVideoSize(url).then((s) => { if (live) setProbed({ url, ...s }); }).catch(() => {});
    return () => { live = false; };
  }, [asset?.url]);
  const size = probed && probed.url === asset?.url ? probed : null;

  const video = track === "video" ? (clip as VideoClip) : null;
  const sourceSec = clip.duration * (clip.speed ?? 1);
  const key = (tool: AiVideoTool) => jobKey(tool, clip.id);
  const progress = (tool: AiVideoTool) => running[key(tool)];
  const anyRunning = (["reframe", "upscale", "remove-background", "remove-subtitles", "dub"] as const).some((t) => progress(t));

  const run = async (tool: AiVideoTool, label: string, body: Record<string, unknown>, apply: (out: Awaited<ReturnType<typeof runAiVideoJob>>) => string) => {
    setError(null);
    playUiSound("think");
    try {
      const out = await runAiVideoJob(tool, key(tool), label, body);
      const message = apply(out);
      playUiSound("magic");
      showPanelToast(`${message} · Ctrl+Z to undo`);
    } catch (e) {
      setError({ text: e instanceof Error ? e.message : `${label} failed`, upgrade: e instanceof AiJobError && e.upgrade });
    }
  };

  const enhanceColour = async () => {
    if (!video) return;
    setError(null);
    setEnhancing(true);
    try {
      const res = await fetch("/api/editor/ai/enhance-colour", {
        method: "POST",
        headers: { Authorization: `Bearer ${clientAuthToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...clipRange(video), filter: video.filter }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't enhance the colours — try again.");
      const adjust = { ...(video.adjust ?? {}), ...(data.adjust as VideoAdjust) };
      useEditorStore.getState().updateClip("video", video.id, { adjust: isNeutral(adjust) ? undefined : adjust });
      playUiSound("magic");
      showPanelToast(isNeutral(adjust) ? "The colours already look good" : "Colours enhanced · fine-tune it in Adjust, or Ctrl+Z");
    } catch (e) {
      setError({ text: e instanceof Error ? e.message : "Couldn't enhance the colours" });
    } finally {
      setEnhancing(false);
    }
  };

  const short = size ? Math.min(size.w, size.h) : 0;
  const upscaleTargets = UPSCALE_TARGETS.filter((t) => !short || UPSCALE_SHORT_SIDE[t] > short);
  const upscaleTarget = upscaleTargets.includes(target) ? target : upscaleTargets[0];
  const upscalePrice = size && upscaleTarget ? upscaleCredits(size.w, size.h, sourceSec, 30, upscaleTarget) : null;
  const langCode = DUB_LANGUAGES.find((l) => l.label === lang)?.code ?? "es";
  const fixedAspect = aspect !== "original";

  const actionButton = (tool: AiVideoTool, idle: string, busy: string, onClick: () => void, disabled = false) => {
    const p = progress(tool);
    return (
      <Button variant="subtle" size="sm" className={`w-full ${p ? "editor-thinking" : ""}`} disabled={!!p || disabled} onClick={onClick}>
        {p ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {p ? `${busy} ${p.progress > 0 ? `${p.progress}%` : ""}` : idle}
      </Button>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {video && (
        <PropertyCard title="Framing" collapsible={false}>
          <div className="flex items-center gap-2 text-[12.5px] text-editor-text">
            <ScanFace className="h-4 w-4 text-editor-accent" /> Smart reframe {tag(`${REFRAME_CREDITS} CREDIT`)}
          </div>
          <p className="text-[10.5px] leading-snug text-editor-text-faint">
            Finds the speaker and moves the crop to keep them in frame, like AutoClip does.
          </p>
          {!fixedAspect ? (
            <p className="text-[11px] text-editor-text-muted">Pick a project shape (9:16, 1:1…) first — an “Original” project has nothing to crop.</p>
          ) : (
            actionButton("reframe", video.focusKeyframes?.length ? "Reframe again" : `Follow the speaker (${aspect})`, "Finding faces…", () =>
              void run("reframe", "Smart reframe", { ...clipRange(video), aspect }, (out) => `Reframe set: ${applyReframe(video.id, out)} camera points`))
          )}
          {!!video.focusKeyframes?.length && (
            <Button variant="ghost" size="sm" className="w-full" onClick={() => useEditorStore.getState().updateClip("video", video.id, { focusKeyframes: undefined })}>
              <Crop className="h-3.5 w-3.5" /> Back to a fixed crop
            </Button>
          )}
        </PropertyCard>
      )}

      <PropertyCard title="Look" collapsible={false}>
        {video && (
          <>
            <div className="flex items-center gap-2 text-[12.5px] text-editor-text">
              <Wand2 className="h-4 w-4 text-editor-accent" /> Auto-enhance colour {tag("FREE", "free")}
            </div>
            <Button variant="subtle" size="sm" className={`w-full ${enhancing ? "editor-thinking" : ""}`} disabled={enhancing} onClick={() => void enhanceColour()}>
              {enhancing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {enhancing ? "Measuring…" : "Enhance colours"}
            </Button>
          </>
        )}
        <div className="mt-1 flex items-center gap-2 text-[12.5px] text-editor-text">
          <Sparkles className="h-4 w-4 text-editor-accent" /> Upscale {tag("PRO", "pro")}
        </div>
        {upscaleTargets.length === 0 ? (
          <p className="text-[11px] text-editor-text-muted">This clip is already 4K.</p>
        ) : (
          <>
            <PillGroup
              layoutId={`upscale-target-${track}`}
              value={upscaleTarget!}
              onChange={(k) => setTarget(k as UpscaleTarget)}
              options={upscaleTargets.map((t) => ({ key: t, label: UPSCALE_LABEL[t] }))}
            />
            {actionButton(
              "upscale",
              `Upscale to ${UPSCALE_LABEL[upscaleTarget!]}${upscalePrice ? ` · ${upscalePrice} credits` : ""}`,
              "Upscaling…",
              () => void run("upscale", "Upscale", { ...clipRange(clip), target: upscaleTarget }, (out) => { swapClipAsset(track, clip.id, out); return `Upscaled to ${UPSCALE_LABEL[upscaleTarget!]}`; }),
              sourceSec > UPSCALE_MAX_SEC,
            )}
            {sourceSec > UPSCALE_MAX_SEC && <p className="text-[10.5px] text-editor-text-faint">Upscale works on up to {UPSCALE_MAX_SEC} s at a time — split the clip first.</p>}
          </>
        )}
      </PropertyCard>

      <PropertyCard title="Clean up" collapsible={false}>
        <div className="flex items-center gap-2 text-[12.5px] text-editor-text">
          <Eraser className="h-4 w-4 text-editor-accent" /> Remove background {tag("PRO", "pro")}
        </div>
        <PillGroup
          layoutId={`matte-subject-${track}`}
          value={subject}
          onChange={(k) => setSubject(k as "person" | "object")}
          options={[{ key: "person", label: "A person" }, { key: "object", label: "Anything else" }]}
        />
        {actionButton(
          "remove-background",
          `Cut out the ${subject === "person" ? "person" : "subject"} · ${bgRemovalCredits(sourceSec, 30)} credits`,
          "Cutting out…",
          () => void run("remove-background", "Background removal", { ...clipRange(clip), subject }, (out) => { swapClipAsset(track, clip.id, out); return "Background removed"; }),
          sourceSec > BG_REMOVAL_MAX_SEC,
        )}
        <p className="text-[10.5px] leading-snug text-editor-text-faint">
          {track === "overlay" ? "The cut-out shows the clips below it." : "Tip: on an overlay lane the cut-out sits on top of your other footage."}
        </p>

        <div className="mt-1 flex items-center gap-2 text-[12.5px] text-editor-text">
          <Subtitles className="h-4 w-4 text-editor-accent" /> Remove subtitles {tag("PRO", "pro")}
        </div>
        <PillGroup
          layoutId={`subs-mode-${track}`}
          value={subsMode}
          onChange={(k) => setSubsMode(k as "bottom" | "auto")}
          options={[{ key: "bottom", label: "Bottom captions" }, { key: "auto", label: "Anywhere (AI)" }]}
        />
        {actionButton(
          "remove-subtitles",
          `Remove burned-in text · ${subtitleRemoverCredits(sourceSec, subsMode)} credits`,
          "Removing text…",
          () => void run("remove-subtitles", "Subtitle removal", { ...clipRange(clip), mode: subsMode }, (out) => { swapClipAsset(track, clip.id, out); return "Subtitles removed"; }),
        )}
      </PropertyCard>

      {video && (
        <PropertyCard title="Language" collapsible={false}>
          <div className="flex items-center gap-2 text-[12.5px] text-editor-text">
            <Languages className="h-4 w-4 text-editor-accent" /> Dub {tag("PRO", "pro")}
          </div>
          <SelectField label="Into" value={lang} options={DUB_LANGUAGES.map((l) => l.label)} onChange={setLang} />
          {actionButton(
            "dub",
            `Dub into ${lang} · ${Math.max(1, Math.ceil(sourceSec / 60)) * DUB_CREDITS_PER_MIN} credits`,
            "Dubbing…",
            () => void run("dub", "Dubbing", { ...clipRange(video), targetLang: langCode }, (out) => { placeDub(video.id, out); return `Dubbed into ${lang}; the original sound is muted`; }),
            (video.speed ?? 1) !== 1 || sourceSec > DUB_MAX_SEC,
          )}
          <p className="text-[10.5px] leading-snug text-editor-text-faint">
            {(video.speed ?? 1) !== 1 ? "Set the clip to 1× speed to dub it." : "Adds the new voice on the audio track and mutes this clip. Takes a few minutes."}
          </p>
        </PropertyCard>
      )}

      {error && (
        <p role="alert" className="px-0.5 text-[11.5px] text-error">
          {error.text}{" "}
          {error.upgrade && <Link href="/pricing" className="font-semibold text-editor-accent hover:underline">See plans</Link>}
        </p>
      )}
      <p className="px-0.5 text-[10.5px] leading-snug text-editor-text-faint">
        {anyRunning ? "You can keep editing — the result lands on this clip when it’s ready. " : ""}
        Works on the part of the clip that&apos;s on the timeline. Results are saved to Assets; Ctrl+Z puts the original back.
      </p>
    </div>
  );
}
