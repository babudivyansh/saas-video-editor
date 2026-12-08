// The editor's clip tools (EDIT-T2), like the web editor's (app/dashboard/
// editor/hooks/aiVideoJobs.ts): each works on the part of the selected clip
// that's on the timeline and lands as ONE undo step.
//   Dub (Pro)              the dubbed voice under the clip, its own sound off
//   Remove subtitles (Pro) the clip pointed at the cleaned file
//   Voice changer          an audio clip pointed at the new voice
//   Enhance speech         an audio clip pointed at the cleaned voice
//   Remove vocals          an audio clip pointed at the instrumental
// Dub and subtitle removal run on the web editor's AI routes (POST /jobs
// { type: "editor-ai" }); the audio tools are the AI tools, on the clip's whole
// file (so its trim still lines up), priced by the file's length.

import { DUB_LANGUAGES, FILE_TOOLS, PLAN_LABEL, audioToolCredits, dubCredits, fileToolCredits, planAtLeast, type AudioClip, type Job, type VideoClip } from "@clipiro/shared";
import { useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { create } from "zustand";
import { BottomSheet, Button, OptionList, ProgressBar, useToast } from "@/components";
import { assets, jobs } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { pollMs } from "@/lib/poll";
import { startJob } from "@/lib/startJob";
import { text } from "@/theme";
import { useCreateContext, useVoices } from "../create/queries";
import { findClip, newId, updateClip } from "./docOps";
import { useEditor } from "./store";

export type ClipTool = "dub" | "remove-subtitles" | "voice-changer" | "enhance-speech" | "vocal-remover";
const AUDIO_TOOLS: readonly ClipTool[] = ["voice-changer", "enhance-speech", "vocal-remover"];
const onAudio = (t: ClipTool) => AUDIO_TOOLS.includes(t);

/** Jobs keep going (and still land) when the panel closes; the button shows progress again. */
export const useClipJobs = create<{ running: Partial<Record<ClipTool, { progress: number; clipId: string }>>; set: (t: ClipTool, v: { progress: number; clipId: string } | null) => void }>((set) => ({
  running: {},
  set: (t, v) => set((s) => ({ running: { ...s.running, [t]: v ?? undefined } })),
}));

class ToolError extends Error {}

const sourceSec = (c: { duration: number; speed?: number }) => c.duration * (c.speed ?? 1);

/** What the selected clip lets each tool do, or why not. */
export function clipToolTarget(tool: ClipTool) {
  const { doc, selected } = useEditor.getState();
  const clip = findClip(doc, selected);
  if (onAudio(tool)) return clip?.type === "audio" ? { clip: clip as AudioClip, problem: null } : { clip: null, problem: "Select an audio clip (a voiceover or music) first." };
  if (clip?.type !== "video") return { clip: null, problem: "Select a video clip first." };
  if (tool === "dub" && (clip as VideoClip).speed && (clip as VideoClip).speed !== 1) return { clip: null, problem: "Set the clip back to 1× speed to dub it." };
  return { clip: clip as VideoClip, problem: null };
}

async function follow(tool: ClipTool, clipId: string, jobId: string): Promise<Job> {
  const job = await jobs.waitFor(jobId, { intervalMs: pollMs.tool, onProgress: (j) => useClipJobs.getState().set(tool, { progress: j.progress, clipId }) });
  if (job.status !== "done" || !job.result?.assetId) throw new ToolError(job.error ?? "That didn’t work. Your credits were refunded.");
  return job;
}

/** Runs a tool on a clip and puts the result on the timeline. Resolves to the toast line. */
export async function runClipTool(tool: ClipTool, o: { targetLang?: string; voiceId?: string }): Promise<string> {
  const { clip, problem } = clipToolTarget(tool);
  if (!clip) throw new ToolError(problem!);
  if (useClipJobs.getState().running[tool]) throw new ToolError("This is already running.");
  useClipJobs.getState().set(tool, { progress: 0, clipId: clip.id });
  try {
    const { jobId } =
      tool === "voice-changer"
        ? await startJob({ type: "voice-changer", assetId: clip.assetId, voiceId: o.voiceId!, removeNoise: false, speed: 1 })
        : tool === "enhance-speech" || tool === "vocal-remover"
          ? await startJob({ type: tool, assetId: clip.assetId })
          : await startJob({ type: "editor-ai", tool, assetId: clip.assetId, srcIn: clip.srcIn, duration: clip.duration, speed: (clip as VideoClip).speed ?? 1, targetLang: o.targetLang });
    const job = await follow(tool, clip.id, jobId);
    const asset = await assets.get(job.result!.assetId!);
    const store = useEditor.getState();
    const live = store.doc.tracks[onAudio(tool) ? "audio" : "video"].find((c) => c.id === clip.id) as VideoClip | AudioClip | undefined;
    if (!live) throw new ToolError("The clip was deleted while this ran. The result is in your Assets.");
    store.addMedia([asset]);
    if (tool === "dub") {
      const v = live as VideoClip;
      store.edit((d) => {
        const audio: AudioClip = { id: newId(), type: "audio", assetId: asset.id, timelineStart: v.timelineStart, duration: v.duration, srcIn: 0, volume: 1, name: `Dub · ${job.result!.label ?? ""}`.trim() };
        return updateClip<VideoClip>({ ...d, tracks: { ...d.tracks, audio: [...d.tracks.audio, audio] } }, "video", v.id, { muted: true });
      });
      return `Dub added under the clip, and the clip’s own sound is off.`;
    }
    if (tool === "remove-subtitles") {
      const offset = job.result!.srcInOffset ?? 0;
      store.edit((d) => updateClip<VideoClip>(d, "video", live.id, { assetId: asset.id, srcIn: Math.max(0, Math.round((live.srcIn - offset) * 1000) / 1000) }));
      return "Subtitles removed from the clip.";
    }
    store.edit((d) => updateClip<AudioClip>(d, "audio", live.id, { assetId: asset.id }));
    return tool === "voice-changer" ? "New voice on the clip." : tool === "enhance-speech" ? "Speech cleaned up on the clip." : "Vocals removed from the clip.";
  } finally {
    useClipJobs.getState().set(tool, null);
  }
}

const TITLES: Record<ClipTool, string> = { dub: "Dub the clip", "remove-subtitles": "Remove subtitles", "voice-changer": "Voice changer", "enhance-speech": "Enhance speech", "vocal-remover": "Remove vocals" };

/** Options and price for one tool, then Run. Undo puts the clip back. */
export function ClipToolSheet({ tool, onClose }: { tool: ClipTool | null; onClose: () => void }) {
  const toast = useToast();
  const { height } = useWindowDimensions();
  const ctx = useCreateContext();
  const voices = useVoices();
  const running = useClipJobs((s) => (tool ? s.running[tool] : undefined));
  const [lang, setLang] = useState<string | null>(null);
  const [voiceId, setVoiceId] = useState<string | null>(null);
  if (!tool) return null;

  const { clip, problem } = clipToolTarget(tool);
  // The audio tools work on the clip's whole file.
  const fileSec = clip ? (useEditor.getState().media[clip.assetId]?.durationSec ?? clip.duration) : 0;
  const sec = !clip ? 0 : onAudio(tool) ? fileSec : sourceSec(clip as { duration: number; speed?: number });
  const minPlan = tool === "voice-changer" ? FILE_TOOLS["voice-changer"].minPlan : onAudio(tool) ? "free" : "pro";
  const locked = !!ctx.data && !planAtLeast(ctx.data.plan, minPlan);
  const cost =
    tool === "dub" ? dubCredits(sec)
    : tool === "remove-subtitles" ? fileToolCredits("subtitle-remover", sec)
    : tool === "voice-changer" ? fileToolCredits("voice-changer", sec)
    : audioToolCredits(tool === "enhance-speech" ? "enhance" : "vocal", sec);
  const voiceList = (voices.data?.voices ?? []).filter((v) => !v.id.startsWith("clone:"));
  const ready = !problem && !locked && (tool === "dub" ? !!lang : tool === "voice-changer" ? !!voiceId : true);

  const go = async () => {
    try {
      const done = runClipTool(tool, { targetLang: lang ?? undefined, voiceId: voiceId ?? undefined });
      onClose();
      toast(await done, "success");
    } catch (e) {
      toast(e instanceof ToolError ? e.message : apiErrorMessage(e), "error");
    }
  };

  return (
    <BottomSheet visible onClose={onClose} title={TITLES[tool]}>
      {running ? (
        <View style={{ gap: 10 }} accessibilityLiveRegion="polite">
          <Text style={text.caption}>{TITLES[tool]}… It lands on the timeline when it’s done, even if you close this.</Text>
          <ProgressBar value={running.progress} label={`${TITLES[tool]} progress`} />
        </View>
      ) : (
        <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
          {problem ? <Text style={text.body}>{problem}</Text> : null}
          {locked ? <Text style={text.body}>{TITLES[tool]} is on {PLAN_LABEL[minPlan]} and up.</Text> : null}
          {!problem && !locked ? (
            <Text style={text.caption}>
              {onAudio(tool) ? `Works on the clip’s whole file (${Math.round(sec)} s).` : `Works on the ${Math.round(sec)} s of this clip on the timeline.`} {cost} AI credit{cost === 1 ? "" : "s"}
              {ctx.data ? ` · you have ${ctx.data.aiCredits}` : ""}. Refunded if it fails; Undo puts the clip back.
            </Text>
          ) : null}
          {tool === "dub" && !problem && !locked ? (
            <OptionList accessibilityLabel="Language" value={lang} onChange={setLang} options={DUB_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
          ) : null}
          {tool === "voice-changer" && !problem && !locked ? (
            <OptionList accessibilityLabel="Voice" value={voiceId} onChange={setVoiceId} options={voiceList.map((v) => ({ value: v.id, label: v.name, detail: v.description ?? undefined }))} />
          ) : null}
        </ScrollView>
      )}
      {!running && !problem && !locked ? <Button label={`Run · ${cost} credit${cost === 1 ? "" : "s"}`} fullWidth disabled={!ready} onPress={() => void go()} /> : null}
    </BottomSheet>
  );
}
