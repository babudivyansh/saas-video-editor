import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { env } from "@/lib/env";
import { pausedUntil } from "@/lib/video-studio/misuse";
import { canUseVideoStudio, getVideoStudioConfig, isPaused } from "@/lib/video-studio/rollout";
import type { CreateResult } from "@/lib/video-studio/jobs";
import type { TierId } from "@/lib/plans/tiers";

export const fail = (error: string, status = 400, extra?: Record<string, unknown>) => NextResponse.json({ error, ...extra }, { status });

/** Signed in and allowed by the rollout stage. Someone who isn't gets a 404, not a hint that it exists. */
export async function studioUser(req: NextRequest): Promise<{ userId: string; tier: TierId } | NextResponse> {
  const auth = await getAuthUser(req);
  if (!auth) return fail("Unauthorized", 401);
  const tier = await getUserTier(auth.userId);
  if (!(await canUseVideoStudio(auth.userId, tier))) return fail("Not found", 404);
  return { userId: auth.userId, tier };
}

/** The answer for a batch that createClips refused. */
export function createFailure(r: Extract<CreateResult, { ok: false }>): NextResponse {
  if (r.reason === "insufficient_credits") return fail(`You need ${r.needed} credits and have ${r.balance}.`, 402, { code: "insufficient_credits", needed: r.needed, balance: r.balance });
  if (r.reason === "daily_limit") return fail("Video Studio is busy today. Please try again tomorrow.", 503, { code: "daily_limit" });
  if (r.reason === "scene_busy") return fail("That scene is already being made.", 409);
  if (r.reason === "tool_disabled") return fail("Video Studio is temporarily unavailable.", 503);
  return fail("This request was already used.", 409);
}

/** Reasons nobody, or this user, can start anything right now. Null when they can. */
export async function startBlocked(userId: string): Promise<NextResponse | null> {
  if (!env.FAL_KEY || isPaused(await getVideoStudioConfig())) return fail("Video Studio is temporarily unavailable. Please try again later.", 503, { code: "paused" });
  const until = await pausedUntil(userId);
  return until ? fail("Video Studio is paused on your account for up to 24 hours, because several requests broke our content policy.", 403, { code: "account_paused", until: until.toISOString() }) : null;
}

/** For a user's own existing clips: these stay readable and cancellable whatever the stage. */
export async function clipOwner(req: NextRequest): Promise<{ userId: string } | NextResponse> {
  const auth = await getAuthUser(req);
  return auth ? { userId: auth.userId } : fail("Unauthorized", 401);
}
