import { NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/with-rate-limit";
import { cancelClip, STARTED_CANCELS_PER_DAY } from "@/lib/video-studio/jobs";
import { clipOwner, fail } from "@/lib/video-studio/request";

// DELETE /api/tools/video-studio/jobs/:id — cancel a clip and refund it.

async function handleDELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const result = await cancelClip(user.userId, (await params).id);
  if (result.ok) return NextResponse.json({ ok: true });
  if (result.reason === "not_found") return fail("Clip not found.", 404);
  if (result.reason === "limit") return fail(`You can cancel ${STARTED_CANCELS_PER_DAY} running clips a day. This one will finish and be saved.`, 429, { code: "cancel_limit" });
  return fail("This clip is already being finished, so it can't be cancelled.", 409, { code: "too_late" });
}

export const DELETE = withRateLimit(handleDELETE, { limit: 20, windowSec: 60, keyBy: "user", name: "tools:video-studio:cancel" });
