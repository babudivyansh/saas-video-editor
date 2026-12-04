// Auto Edit pricing and refunds (PRD "Pricing, cost per video, limits").
// One edit = the source length in Clip Minutes (same rate as an AutoClip
// source) + a flat AI-credit fee for the planning, B-roll and render. Both
// spends share one refId per project, so a failure refunds exactly what this
// edit took — never an earlier edit's charge.

import { billableSourceMinutes } from "@/lib/autoclip-pricing";
import { restoreMinutes } from "@/lib/minutes";
import { restoreSpend } from "@/lib/credits";
import { logger } from "@/lib/logger";
import type { TierId } from "@/lib/plans/tiers";

export const AUTO_EDIT_CREDITS = 5;
export const AUTO_EDIT_MAX_SEC = 180;
/** Free plan: shorter takes and a few edits a month (watermarked 720p by the renderer). */
export const AUTO_EDIT_FREE_MAX_SEC = 60;
export const AUTO_EDIT_FREE_PER_MONTH = 3;
/** A little slack over the limit: phones stamp 3:00 takes as 180.04 s. */
const LENGTH_SLACK_SEC = 1;

/** Auto Edit projects are editor projects carrying subtitlesStyle.autoEdit. */
export function isAutoEditProject(subtitlesStyle: unknown): boolean {
  return typeof subtitlesStyle === "object" && subtitlesStyle !== null && "autoEdit" in subtitlesStyle;
}

export function autoEditRefId(projectId: string): string {
  return `auto-edit:${projectId}`;
}

export function autoEditMinutes(durationSec: number): number {
  return billableSourceMinutes(durationSec);
}

/** Null when the take is allowed, else the user-facing reason. */
export function autoEditLengthRefusal(durationSec: number, tier: TierId): string | null {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return "We couldn't read this video's length. Try re-uploading it.";
  if (durationSec < 3) return "This video is too short to edit — upload at least 3 seconds of footage.";
  const max = tier === "free" ? AUTO_EDIT_FREE_MAX_SEC : AUTO_EDIT_MAX_SEC;
  if (durationSec > max + LENGTH_SLACK_SEC) {
    return tier === "free"
      ? "On the Free plan Auto Edit takes videos up to 1 minute. Upgrade for up to 3 minutes, or trim your video."
      : "Auto Edit takes videos up to 3 minutes. For longer videos, use AutoClip to cut them into shorts.";
  }
  return null;
}

/** Quick tweaks re-run an edit for a few credits, each under its own refId. */
export const AUTO_EDIT_TWEAK_CREDITS = 2;
export const AUTO_EDIT_MAX_TWEAKS = 10;

export function autoEditTweakRefId(projectId: string, n: number): string {
  return `auto-edit:${projectId}:tweak-${n}`;
}

/** Give back everything charged under `refId` (minutes and credits). Never throws. */
export async function refundAutoEdit(userId: string, refId: string, why: string): Promise<void> {
  await restoreMinutes({ userId, refId, reason: `refund:auto-edit-${why}` }).catch((e) =>
    logger.error("auto-edit", `minutes refund failed for ${refId}`, e),
  );
  await restoreSpend({ userId, refId, reason: `refund:auto-edit-${why}` }).catch((e) =>
    logger.error("auto-edit", `credit refund failed for ${refId}`, e),
  );
}

// ── AI video shots (Phase 3) ────────────────────────────────────────────────
// PRD pricing: off on Free; Creator pays per shot; Pro has 2 included per
// video, Studio (Agency) 4. A generated 5 s shot costs us ~$0.25, so a paid
// shot is 4 credits (~$0.31 at the $0.0784/credit floor). Each paid shot is
// charged under its own refId, so a shot that isn't made refunds just itself.

export const AUTO_EDIT_VIDEO_SHOT_CREDITS = 4;

export function autoEditIncludedShots(tier: TierId): number {
  return tier === "studio" ? 4 : tier === "pro" ? 2 : 0;
}

/** How many shots this tier may ask for at all (Free: none). */
export function autoEditShotsAllowed(tier: TierId, asked: number): number {
  return tier === "free" ? 0 : Math.max(0, asked);
}

export function autoEditPaidShots(tier: TierId, asked: number): number {
  return Math.max(0, autoEditShotsAllowed(tier, asked) - autoEditIncludedShots(tier));
}

export function autoEditShotRefId(projectId: string, i: number): string {
  return `auto-edit:${projectId}:shot-${i}`;
}

// ── Bulk queue (Phase 4) ────────────────────────────────────────────────────
// The PRD's Agency feature: Studio ("Agency") only. Each edit in a batch is
// priced and refunded exactly like a single one.

export const BULK_MAX_VIDEOS = 10;

export function bulkAllowed(tier: TierId): boolean {
  return tier === "studio";
}
