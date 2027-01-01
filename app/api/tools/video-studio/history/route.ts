import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { ACTIVE_STATUSES } from "@/lib/video-studio/jobs";
import { clipView, WITH_ASSET } from "@/lib/video-studio/view";
import { clipOwner } from "@/lib/video-studio/request";

// GET /api/tools/video-studio/history?cursor=<id> — the caller's clips, newest
// first: finished ones and any still being made, so a reload picks them up.

const PAGE = 12;

async function handleGET(req: NextRequest) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const cursor = req.nextUrl.searchParams.get("cursor");
  const own = cursor ? await prisma.videoJob.findFirst({ where: { id: cursor, userId: user.userId }, select: { id: true } }) : null;
  const rows = await prisma.videoJob.findMany({
    where: {
      // A long video's scenes are shown with it.
      userId: user.userId, hiddenAt: null, projectId: null,
      OR: [
        { status: { in: ACTIVE_STATUSES } },
        // A clip that failed while the page was closed still says so, for a day.
        { status: { in: ["failed", "withheld"] }, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
        // Deleting the clip from Assets takes it out of history too. Over the
        // storage limit there is no Asset, and history is where it lives.
        { status: "done", OR: [{ inLibrary: false }, { outputAsset: { archivedAt: null } }] },
      ],
    },
    include: WITH_ASSET, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PAGE + 1, ...(own ? { cursor: { id: own.id }, skip: 1 } : {}),
  });
  const page = rows.slice(0, PAGE);
  return NextResponse.json({ clips: await Promise.all(page.map((j) => clipView(j))), nextCursor: rows.length > PAGE ? page[page.length - 1].id : null });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:history" });
