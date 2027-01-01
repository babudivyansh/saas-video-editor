import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { canUseVideoStudio } from "@/lib/video-studio/rollout";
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

/** For a user's own existing clips: these stay readable and cancellable whatever the stage. */
export async function clipOwner(req: NextRequest): Promise<{ userId: string } | NextResponse> {
  const auth = await getAuthUser(req);
  return auth ? { userId: auth.userId } : fail("Unauthorized", 401);
}
