// What an AutoClip run costs, in Clip Minutes — and the one place that charges
// and refunds it (2026-09-26 pricing plan, Stage 3).
//
// A run bills 1 minute per minute of uploaded source, rounded up per video,
// however many clips it produces. The charge is taken in pickJob right after
// the duration probe and BEFORE transcription or face tracking, i.e. before
// any provider money is spent — the exact spot the old analysis credit charge
// sat. At that point the duration is exact, so there is no worst-case hold and
// no settle-down refund to get wrong.
//
// Ledger refIds:
//   auto-clip:<projectId>           minutes, in MinuteTransaction. Same string
//                                    as the legacy credit hold, but a separate
//                                    table — the two can never net against each
//                                    other.
//   auto-clip-overflow:<projectId>  credits paid for a minutes shortfall.
//
// Every refund below is ledger-driven (restoreMinutes / restoreSpend with no
// amount), so it returns exactly what is still held and is safe to call twice.

import { prisma } from "@/lib/prisma";
import { spendMinutes, restoreMinutes, billableSourceMinutes, getMinuteBalances } from "@/lib/minutes";
import { spendCredits, restoreSpend, logToolGeneration } from "@/lib/credits";
import { AUTOCLIP_RERUN_FREE_WINDOW_DAYS, overflowCreditsFor } from "@/lib/plans/tiers";
import { logger } from "@/lib/logger";
import { TOOL_COSTS } from "@/lib/tool-costs";
import { s3KeyFromStoredUrl } from "@/lib/source-url";
import { SAMPLE_KEY_PREFIX } from "@/lib/sample-projects";

/**
 * The AI-spend and margin dashboards aggregate Generation rows, and a run paid
 * in minutes writes none — so without this, AutoClip (the most expensive thing
 * we run) vanished from cost reporting the moment it moved off credits. One row
 * per charged run: creditsCost 0 (it spent minutes), cost = source minutes x the
 * audited per-source-minute cost in lib/tool-costs.ts.
 */
function logRunCost(userId: string, projectId: string, sourceMinutes: number, overflowCredits: number): void {
  const perMinute = TOOL_COSTS["auto-clip"]?.costUsd ?? 0;
  void logToolGeneration({
    userId,
    toolSlug: "auto-clip",
    creditsCost: overflowCredits,
    generationType: "video",
    refId: runMinutesRefId(projectId),
    estimatedCostUsd: sourceMinutes * perMinute,
  });
}

/**
 * Adds a run's measured optional-AI spend (generated B-roll, scene vision...)
 * to the Generation row logRunCost wrote, so the cost dashboards see what the
 * run really spent rather than a flat per-minute guess. Best-effort: a free
 * re-run wrote no row, and then there is nothing to add to.
 */
export async function addRunAiCost(userId: string, projectId: string, usd: number): Promise<void> {
  if (!(usd > 0)) return;
  try {
    await prisma.generation.updateMany({
      where: { userId, toolSlug: "auto-clip", prompt: runMinutesRefId(projectId) },
      data: { estimatedCostUsd: { increment: Math.round(usd * 10_000) / 10_000 } },
    });
  } catch (err) {
    logger.warn("auto-clip", `could not record AI spend for ${projectId}`, err);
  }
}

export const runMinutesRefId = (projectId: string) => `auto-clip:${projectId}`;
export const overflowRefId = (projectId: string) => `auto-clip-overflow:${projectId}`;

/**
 * The identity of a source for the re-run window: its URL without the query
 * string. A project's uploadedVideoUrl is often PRESIGNED (a fresh signature
 * per request), so the same S3 object shows up as a different string each
 * time — comparing whole URLs made a genuine re-run look like a new source.
 */
export function sourceIdentity(url: string): string {
  const q = url.indexOf("?");
  return q === -1 ? url : url.slice(0, q);
}

async function netMinutesHeld(userId: string, refId: string): Promise<number> {
  const rows = await prisma.minuteTransaction.findMany({ where: { userId, refId }, select: { delta: true } });
  return Math.max(0, -rows.reduce((s, r) => s + r.delta, 0));
}

async function netCreditsHeld(userId: string, refId: string): Promise<number> {
  const rows = await prisma.creditTransaction.findMany({ where: { userId, refId }, select: { delta: true } });
  return Math.max(0, -rows.reduce((s, r) => s + r.delta, 0));
}

/**
 * A project of this user's, on the same source, that was PAID for within the
 * free re-run window — or null. "Paid" means minutes or overflow credits are
 * still held for it: a run that failed was refunded, and re-running a refunded
 * source is a first run, not a re-run.
 */
export async function findPaidRunOfSameSource(
  userId: string,
  uploadedVideoUrl: string,
  excludeProjectId: string,
): Promise<string | null> {
  const since = new Date(Date.now() - AUTOCLIP_RERUN_FREE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const candidates = await prisma.project.findMany({
    where: {
      userId,
      // Exactly the object, bare or with any query — never a longer path that
      // merely starts the same ("…/a.mp4" must not match "…/a.mp4.bak").
      OR: [
        { uploadedVideoUrl: sourceIdentity(uploadedVideoUrl) },
        { uploadedVideoUrl: { startsWith: `${sourceIdentity(uploadedVideoUrl)}?` } },
      ],
      id: { not: excludeProjectId },
      updatedAt: { gte: since },
    },
    select: { id: true },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
  for (const c of candidates) {
    if ((await netMinutesHeld(userId, runMinutesRefId(c.id))) > 0) return c.id;
    if ((await netCreditsHeld(userId, overflowRefId(c.id))) > 0) return c.id;
  }
  return null;
}

/**
 * A user's FIRST run on one of our sample videos (lib/sample-projects.ts) is
 * free (conversion plan, 2026-11-26): a sample is 10 minutes, which would have
 * eaten most of a new account's 15 free minutes just to see what AutoClip does.
 * One free run per sample per account, so three at most (~$0.30 of compute);
 * running the same sample again is charged as usual.
 */
export async function isFreeSampleRun(userId: string, uploadedVideoUrl: string, projectId: string): Promise<boolean> {
  const key = s3KeyFromStoredUrl(uploadedVideoUrl);
  if (!key || !key.startsWith(SAMPLE_KEY_PREFIX)) return false;
  const earlier = await prisma.project.count({
    where: {
      userId,
      id: { not: projectId },
      status: { notIn: ["draft", "failed"] },
      OR: [
        { uploadedVideoUrl: sourceIdentity(uploadedVideoUrl) },
        { uploadedVideoUrl: { startsWith: `${sourceIdentity(uploadedVideoUrl)}?` } },
        { uploadedVideoUrl: { endsWith: `/${key}` } },
      ],
    },
  });
  return earlier === 0;
}

export type RunCharge =
  | { ok: true; minutes: number; overflowCredits: number; freeRerunOf?: string; alreadyCharged?: boolean; freeSample?: boolean }
  | { ok: false; needed: number; available: number; overflowCredits: number; overQuote?: boolean };

/**
 * The most a run may take, when the person agreed to a price before it started
 * (Clipiro AI's card, lib/assistant/autoclip-run.ts). Set on the server only:
 * the create routes have no field for it.
 */
export interface RunQuote {
  /** Clip Minutes shown for the whole video. 0 = shown as free. */
  minutes: number;
  /** AI credits shown for the minutes they're missing. 0 = none agreed. */
  credits: number;
}

/**
 * Charge a run for its source length. Idempotent per project: a retried pick
 * attempt (the queue retries non-final failures without refunding) finds the
 * charge already held and does not take it again.
 */
export async function chargeRunMinutes(params: {
  userId: string;
  projectId: string;
  uploadedVideoUrl: string;
  durationSec: number;
  /** The user opted in to paying a minutes shortfall in AI credits. */
  allowCreditOverflow?: boolean;
  quote?: RunQuote;
}): Promise<RunCharge> {
  const { userId, projectId, uploadedVideoUrl, durationSec, quote } = params;
  const refId = runMinutesRefId(projectId);
  const measured = billableSourceMinutes(durationSec);
  // The file can come out a moment longer than its site or its upload said
  // (60:00.4 for "60:00"), which would bill a minute nobody was shown.
  const needed = quote && measured === quote.minutes + 1 ? quote.minutes : measured;

  const [heldMinutes, heldOverflow] = await Promise.all([
    netMinutesHeld(userId, refId),
    netCreditsHeld(userId, overflowRefId(projectId)),
  ]);
  if (heldMinutes > 0 || heldOverflow > 0) {
    return { ok: true, minutes: heldMinutes, overflowCredits: heldOverflow, alreadyCharged: true };
  }

  const rerunOf = await findPaidRunOfSameSource(userId, uploadedVideoUrl, projectId);
  if (rerunOf) return { ok: true, minutes: 0, overflowCredits: 0, freeRerunOf: rerunOf };

  if (await isFreeSampleRun(userId, uploadedVideoUrl, projectId)) {
    // Still a real run for the cost dashboards: we pay for it.
    logRunCost(userId, projectId, needed, 0);
    return { ok: true, minutes: 0, overflowCredits: 0, freeSample: true };
  }

  // More than that isn't rounding: it's a different price, so it has to be asked again.
  if (quote && needed > quote.minutes) {
    return { ok: false, needed, available: quote.minutes, overflowCredits: 0, overQuote: true };
  }
  if (needed === 0) return { ok: true, minutes: 0, overflowCredits: 0 };

  const spend = await spendMinutes({ userId, amount: needed, reason: "spend:auto-clip", refId });
  if (spend.ok) {
    logRunCost(userId, projectId, needed, 0);
    return { ok: true, minutes: needed, overflowCredits: 0 };
  }

  const available = spend.balances.total;
  const overflowCredits = overflowCreditsFor(needed - available);
  if (!params.allowCreditOverflow || (quote && overflowCredits > quote.credits)) return { ok: false, needed, available, overflowCredits };

  // Overflow: use every minute the user has, pay the rest in credits. Two
  // meters can't share one transaction here, so the minutes go first and are
  // handed back if the credit half fails.
  if (available > 0) {
    const part = await spendMinutes({ userId, amount: available, reason: "spend:auto-clip", refId });
    // The balance moved between the two calls (a concurrent run). Report the
    // shortfall rather than guess at a new split.
    if (!part.ok) return { ok: false, needed, available: part.balances.total, overflowCredits };
  }
  const credit = await spendCredits({
    userId, amount: overflowCredits, reason: "spend:auto-clip-overflow", refId: overflowRefId(projectId),
  });
  if (!credit.ok) {
    if (available > 0) {
      await restoreMinutes({ userId, refId, reason: "refund:auto-clip-overflow-failed" }).catch((e) =>
        logger.error("auto-clip", `could not return minutes after a failed overflow for ${projectId}`, e));
    }
    return { ok: false, needed, available, overflowCredits };
  }
  // One row for the whole run: the provider cost is the full source length,
  // whichever mix of minutes and credits paid for it.
  logRunCost(userId, projectId, needed, overflowCredits);
  return { ok: true, minutes: available, overflowCredits };
}

/** Return everything a run still holds in minutes and overflow credits. */
export async function refundRunMinutes(userId: string, projectId: string, reason: string): Promise<{ minutes: number; credits: number }> {
  const [minutes, credits] = await Promise.all([
    restoreMinutes({ userId, refId: runMinutesRefId(projectId), reason }).catch((e) => {
      logger.error("auto-clip", `minute refund failed for ${projectId}`, e);
      return 0;
    }),
    restoreSpend({ userId, refId: overflowRefId(projectId), reason }).catch((e) => {
      logger.error("auto-clip", `overflow credit refund failed for ${projectId}`, e);
      return 0;
    }),
  ]);
  return { minutes, credits };
}

/**
 * Start-time pre-check, used only when the source duration is already known
 * (an uploaded or library asset). Charges nothing — pickJob does that — but
 * lets the create route refuse a run the user can't pay for BEFORE the project
 * is claimed and queued. Free re-runs always pass.
 */
export async function precheckRunMinutes(params: {
  userId: string;
  projectId: string;
  uploadedVideoUrl: string;
  durationSec: number;
  allowCreditOverflow?: boolean;
}): Promise<{ ok: true } | { ok: false; needed: number; available: number; overflowCredits: number }> {
  const needed = billableSourceMinutes(params.durationSec);
  const { total } = await getMinuteBalances(params.userId);
  if (total >= needed) return { ok: true };
  if (await findPaidRunOfSameSource(params.userId, params.uploadedVideoUrl, params.projectId)) return { ok: true };
  if (await isFreeSampleRun(params.userId, params.uploadedVideoUrl, params.projectId)) return { ok: true };
  const overflowCredits = overflowCreditsFor(needed - total);
  if (params.allowCreditOverflow) {
    const { getBalances } = await import("@/lib/credits");
    if ((await getBalances(params.userId)).total >= overflowCredits) return { ok: true };
  }
  return { ok: false, needed, available: total, overflowCredits };
}
