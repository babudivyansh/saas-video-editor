import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { ACTIVE_STATUSES, advance } from "@/lib/video-studio/jobs";
import { clipView, WITH_ASSET } from "@/lib/video-studio/view";
import { markWatching } from "@/lib/video-studio/notify";
import { clipOwner, fail } from "@/lib/video-studio/request";

// GET /api/tools/video-studio/jobs?ids=a,b — progress of the caller's own clips.
// Asking also pushes them along, so a watched clip finishes sooner than the sweep.

const MAX_IDS = 24;

async function handleGET(req: NextRequest) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  // Someone is looking, so no notification when a clip ends (lib/video-studio/notify.ts).
  if (!req.nextUrl.searchParams.has("hidden")) await markWatching(user.userId);
  const ids = [...new Set((req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > MAX_IDS) return fail(`Ask about 1 to ${MAX_IDS} clips.`);
  const read = () => prisma.videoJob.findMany({ where: { id: { in: ids }, userId: user.userId }, include: WITH_ASSET, orderBy: [{ createdAt: "desc" }, { position: "asc" }] });
  let jobs = await read();
  const active = jobs.filter((j) => ACTIVE_STATUSES.includes(j.status));
  if (active.length) {
    await Promise.all(active.map((j) => advance(j)));
    jobs = await read();
  }
  return NextResponse.json({ clips: await Promise.all(jobs.map((j) => clipView(j))) });
}

export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "tools:video-studio:jobs" });
