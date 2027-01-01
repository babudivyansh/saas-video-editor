import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { canUseVideoStudio } from "@/lib/video-studio/rollout";
import { withRateLimit } from "@/lib/with-rate-limit";

// GET /api/tools/video-studio/access → { open }: whether to show this user the
// way in. Answers "no" rather than an error, so the hub can ask for everyone.
async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  const open = !!auth && (await canUseVideoStudio(auth.userId, await getUserTier(auth.userId)));
  return NextResponse.json({ open }, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:access" });
