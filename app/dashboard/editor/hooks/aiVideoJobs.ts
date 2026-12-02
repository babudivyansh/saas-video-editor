"use client";

// Client side of the editor's AI video tools (editor Phase 7). Starts a job on
// one of the /api/editor/ai/* routes, polls /api/editor/ai/jobs/{id} until
// the result is ready, and applies it to the timeline as ONE undo step:
//   - a new Asset swapped onto the clip (upscale, background, subtitles),
//   - focus keyframes written onto the clip (smart reframe),
//   - a new clip placed on the timeline (B-roll on an overlay lane, a dub on
//     the audio track with the clip's own sound muted, a generated image).
//
// Jobs live in a small store outside the components, so a job keeps going
// (and still lands on the timeline) when the user selects another clip or
// closes the panel. Its button shows progress again on return.

import { create } from "zustand";
import { clientAuthToken } from "@/lib/client-session";
import { MAX_OVERLAY_LANES, type FocusKeyframe, type OverlayClip, type VideoClip } from "@/lib/editor/types";
import { useEditorStore } from "../store/editorStore";
import { recordSourceDuration } from "../store/sourceDurations";
import { registerAsset, type AssetRow } from "../components/panels/shared/assetData";

export type AiVideoTool = "reframe" | "upscale" | "remove-background" | "remove-subtitles" | "dub" | "broll" | "generate-image";

interface RunningJob {
  progress: number;
  label: string;
}

interface AiJobsState {
  running: Record<string, RunningJob>;
  set: (key: string, job: RunningJob | null) => void;
}

export const useAiJobs = create<AiJobsState>((set) => ({
  running: {},
  set: (key, job) =>
    set((s) => {
      const running = { ...s.running };
      if (job) running[key] = job;
      else delete running[key];
      return { running };
    }),
}));

export const jobKey = (tool: AiVideoTool, target: string) => `${tool}:${target}`;

export class AiJobError extends Error {
  constructor(message: string, readonly status?: number, readonly upgrade?: boolean) {
    super(message);
  }
}

const auth = () => ({ Authorization: `Bearer ${clientAuthToken()}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface JobOutcome {
  asset: AssetRow | null;
  result: Record<string, unknown> | null;
}

/**
 * Starts `tool` with `body` and waits for it. Tracks progress under `key`.
 * One idempotency key per click: a retried request can't charge twice.
 */
export async function runAiVideoJob(tool: AiVideoTool, key: string, label: string, body: Record<string, unknown>): Promise<JobOutcome> {
  const jobs = useAiJobs.getState();
  if (jobs.running[key]) throw new AiJobError("This is already running.");
  jobs.set(key, { progress: 0, label });
  try {
    const res = await fetch(`/api/editor/ai/${tool}`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, idempotencyKey: crypto.randomUUID() }),
    });
    const data = (await res.json().catch(() => ({}))) as { jobId?: string; error?: string; upgradeUrl?: string };
    if (!res.ok || !data.jobId) throw new AiJobError(data.error ?? `${label} couldn't start.`, res.status, res.status === 403 && !!data.upgradeUrl);

    // Jobs take seconds (an image) to many minutes (a dub). Polls stretch out
    // a little as the job runs on.
    const started = Date.now();
    for (let i = 0; Date.now() - started < 40 * 60 * 1000; i++) {
      await sleep(i < 10 ? 2000 : 4000);
      const poll = await fetch(`/api/editor/ai/jobs/${encodeURIComponent(data.jobId)}`, { headers: auth() }).catch(() => null);
      if (!poll) continue;
      const p = (await poll.json().catch(() => ({}))) as { status?: string; progress?: number; error?: string; asset?: AssetRow | null; result?: Record<string, unknown> | null };
      if (!poll.ok && poll.status !== 429) throw new AiJobError(p.error ?? `${label} failed.`);
      if (p.status === "processing") {
        useAiJobs.getState().set(key, { progress: p.progress ?? 0, label });
        continue;
      }
      if (p.status === "error") throw new AiJobError(p.error ?? `${label} failed. Your credits were refunded.`);
      if (p.status === "done") {
        if (p.asset) {
          registerAsset(p.asset);
          if (p.asset.duration) recordSourceDuration(p.asset.id, p.asset.duration);
        }
        return { asset: p.asset ?? null, result: p.result ?? null };
      }
    }
    throw new AiJobError(`${label} is taking longer than expected — the result will be in your Assets when it's done.`);
  } finally {
    useAiJobs.getState().set(key, null);
  }
}

type SourceClip = Pick<VideoClip, "id" | "assetId" | "srcIn" | "duration" | "speed">;

/** The clip's on-timeline range, as every clip route reads it. */
export const clipRange = (c: SourceClip) => ({ assetId: c.assetId, srcIn: c.srcIn, duration: c.duration, speed: c.speed ?? 1 });

function liveClip(track: "video" | "overlay", clipId: string): VideoClip | OverlayClip {
  const clip = (useEditorStore.getState().doc.tracks[track] as (VideoClip | OverlayClip)[]).find((c) => c.id === clipId);
  if (!clip) throw new AiJobError("The clip was deleted while this ran. The result is in your Assets.");
  return clip;
}

/**
 * Points the clip at the new file. The file starts at the clip's old srcIn
 * (the tools work on just the part on the timeline), so srcIn moves back by
 * that offset. One undo step restores the original.
 */
export function swapClipAsset(track: "video" | "overlay", clipId: string, out: JobOutcome): void {
  if (!out.asset) throw new AiJobError("The result wasn't saved to your Assets.");
  const clip = liveClip(track, clipId);
  const offset = typeof out.result?.srcInOffset === "number" ? out.result.srcInOffset : 0;
  useEditorStore.getState().updateClip(track, clipId, { assetId: out.asset.id, srcIn: Math.max(0, Math.round((clip.srcIn - offset) * 1000) / 1000) });
}

/** Smart reframe: the camera path as the clip's moving focus (fill framing). */
export function applyReframe(clipId: string, out: JobOutcome): number {
  liveClip("video", clipId);
  const kfs = out.result?.focusKeyframes as FocusKeyframe[] | undefined;
  if (!kfs?.length) throw new AiJobError("No camera path came back.");
  useEditorStore.getState().updateClip("video", clipId, { focusKeyframes: kfs, fit: undefined, focusX: undefined, focusY: undefined });
  return kfs.length;
}

/** The dubbed voice under the clip, and the clip's own sound off — one undo step. */
export function placeDub(clipId: string, out: JobOutcome): void {
  if (!out.asset) throw new AiJobError("The dub wasn't saved to your Assets.");
  const clip = liveClip("video", clipId) as VideoClip;
  const store = useEditorStore.getState();
  const before = store.doc.tracks.audio.length;
  store.addAudioClip({
    type: "audio",
    id: crypto.randomUUID(),
    assetId: out.asset.id,
    timelineStart: clip.timelineStart,
    duration: clip.duration,
    srcIn: 0,
    volume: 1,
    name: `Dub · ${String(out.result?.label ?? "")}`.trim(),
  });
  // addAudioClip took the undo snapshot; muting rides along in the same step.
  if (useEditorStore.getState().doc.tracks.audio.length > before) {
    store.updateClip("video", clipId, { muted: true }, false);
  } else {
    throw new AiJobError("The audio track is full. The dub is in your Assets.");
  }
}

/** B-roll over [start, start + duration], full frame, silent, on the lowest free overlay lane. */
export function placeBroll(out: JobOutcome, start: number, duration: number): void {
  if (!out.asset) throw new AiJobError("The B-roll wasn't saved to your Assets.");
  const store = useEditorStore.getState();
  const length = Math.min(duration, out.asset.duration ?? duration);
  const busy = new Set(
    store.doc.tracks.overlay.filter((o) => start < o.timelineStart + o.duration && start + length > o.timelineStart).map((o) => o.lane),
  );
  let lane = 0;
  while (busy.has(lane) && lane < MAX_OVERLAY_LANES - 1) lane++;
  store.addOverlayClip({
    type: "overlay",
    id: crypto.randomUUID(),
    assetId: out.asset.id,
    timelineStart: start,
    duration: Math.max(0.05, length),
    srcIn: 0,
    volume: 0,
    muted: true,
    x: 0.5,
    y: 0.5,
    scalePct: 1,
    lane,
    name: "AI B-roll",
  });
}
