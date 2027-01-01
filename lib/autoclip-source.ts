// What AutoClip accepts as a source video, checked in the browser before an
// upload starts — the server only said no after the whole file had gone up.
// Shared by the AutoClip page and Home's launch box so they can't drift.

import {
  PLAN_NAME,
  TIER_MAX_AUTOCLIP_SOURCE_SECONDS,
  formatBytes,
  maxUploadBytesForTier,
  type TierId,
} from "@/lib/plans/tiers";

export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/mov", "video/webm"];
export const ACCEPTED_VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm"];
/** Was 60 until 2027-01-01: phone videos are often 30-50 s, and the pipeline
 *  only ever needed one clip's worth of footage. */
export const MIN_SOURCE_SEC = 15;
/** Under this there is one clip in the video, not several: see fitRunToSource. */
export const ONE_CLIP_SOURCE_SEC = 60;
/** Where a video too short for AutoClip can still go: it has no minimum. */
export const TOO_SHORT_HREF = "/dashboard/captions";

/** True when a run from this video makes one finished clip. */
export function makesOneClip(sec: number | null | undefined): boolean {
  return sec != null && Number.isFinite(sec) && sec >= MIN_SOURCE_SEC && sec < ONE_CLIP_SOURCE_SEC;
}

/**
 * What a run asks for once the source's real length is known. A video under a
 * minute becomes one clip: all of it, or as much as the chosen length allows.
 * Longer videos keep the settings as they are.
 *
 * minDuration sits a second under the target so rounding in the picked start
 * and end can't drop the only clip for being a hair short.
 */
export function fitRunToSource<T extends { minDuration: number; maxDuration: number; clipCount: number }>(durationSec: number, run: T): T {
  if (durationSec >= ONE_CLIP_SOURCE_SEC) return run;
  const maxDuration = Math.min(run.maxDuration, durationSec);
  return { ...run, maxDuration, minDuration: Math.max(1, maxDuration - 1), clipCount: 1 };
}

// The limits are the plan's own (lib/plans/tiers.ts), the same numbers the
// server enforces and /pricing advertises. These used to be a flat 500 MB and
// 90 minutes, which blocked Creator, Pro and Studio users from the 1-5 GB,
// 2-6 hour sources their plan includes. When the plan isn't known yet (auth
// still loading) the check defers to the server rather than guess low.
const UNKNOWN_PLAN: TierId = "studio";

const planLabel = (tier: TierId) => PLAN_NAME[tier];

/** "30 min" / "1 h" / "2 h 30 min". */
function formatLength(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "MP4, MOV or WebM · up to 2 GB · 15 sec to 4 h", for the drop zone's hint. */
export function sourceLimitsHint(tier: TierId | null | undefined): string {
  const plan = tier ?? UNKNOWN_PLAN;
  return `MP4, MOV or WebM · up to ${formatBytes(maxUploadBytesForTier(plan))} · ${MIN_SOURCE_SEC} sec to ${formatLength(TIER_MAX_AUTOCLIP_SOURCE_SECONDS[plan])}`;
}

const isVideoFile = (f: { type: string; name: string }) =>
  ACCEPTED_VIDEO_TYPES.includes(f.type) || ACCEPTED_VIDEO_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext));

/** Type and size, which are known the moment a file is chosen. */
export function sourceFileError(f: { type: string; name: string; size: number }, tier: TierId | null | undefined): string | null {
  if (!isVideoFile(f)) return "That file isn't a supported video. Use MP4, MOV or WebM.";
  const plan = tier ?? UNKNOWN_PLAN;
  const maxBytes = maxUploadBytesForTier(plan);
  if (f.size > maxBytes) {
    return `That video is over ${formatBytes(maxBytes)}, the ${planLabel(plan)} plan's limit. Trim or compress it, or upgrade for larger files.`;
  }
  return null;
}

/**
 * True when a file is refused only because of the PLAN (too big or too long),
 * which is an upgrade moment, not a mistake: the launch box and the AutoClip
 * page then show the trial offer instead of a red error.
 */
export function overPlanLimit(
  f: { size: number } | null,
  sec: number | null | undefined,
  tier: TierId | null | undefined,
): boolean {
  if (!tier) return false; // plan still loading: the checks above defer too
  if (f && f.size > maxUploadBytesForTier(tier)) return true;
  return sec != null && Number.isFinite(sec) && sec > TIER_MAX_AUTOCLIP_SOURCE_SECONDS[tier];
}

/** Why a video was turned away, for the refusal log (UserEvent "source_refused"). */
export const SOURCE_REFUSALS = ["type", "size", "short", "long"] as const;
export type SourceRefusal = (typeof SOURCE_REFUSALS)[number];

/** The reason behind sourceFileError / sourceDurationError, or null when the video is fine. */
export function sourceRefusal(
  f: { type: string; name: string; size: number } | null,
  sec: number | null | undefined,
  tier: TierId | null | undefined,
): SourceRefusal | null {
  if (f && sourceFileError(f, tier)) return isVideoFile(f) ? "size" : "type";
  if (sourceDurationError(sec, tier)) return sec! < MIN_SOURCE_SEC ? "short" : "long";
  return null;
}

/** Length, once the file's metadata (or a library asset's record) has it. */
export function sourceDurationError(sec: number | null | undefined, tier: TierId | null | undefined): string | null {
  if (sec == null || !Number.isFinite(sec)) return null;
  if (sec < MIN_SOURCE_SEC) return `That video is under ${MIN_SOURCE_SEC} seconds, too short for AutoClip. You can still add captions to it in Caption Studio.`;
  const plan = tier ?? UNKNOWN_PLAN;
  const maxSec = TIER_MAX_AUTOCLIP_SOURCE_SECONDS[plan];
  if (sec > maxSec) {
    return `That video is over ${formatLength(maxSec)}, the ${planLabel(plan)} plan's limit. Trim it, or upgrade for longer videos.`;
  }
  return null;
}

/** A local video's length from its metadata; null if the browser can't read it. */
export function readVideoDuration(file: File, timeoutMs = 5000): Promise<number | null> {
  return new Promise((resolve) => {
    const el = document.createElement("video");
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => finish(null);
    setTimeout(() => finish(null), timeoutMs);
    el.src = url;
  });
}
