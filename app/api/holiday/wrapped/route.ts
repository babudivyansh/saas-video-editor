import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseS3Url } from "@/lib/s3-url";
import { getAssetReadUrl } from "@/utils/s3-upload";

// "Your 2026 on Clipiro" — the Wrapped popup on dashboard Home during the
// Christmas / New Year sales. Only the signed-in user's own AutoClip work in
// calendar 2026 (IST), demo projects excluded. Real counts, nothing estimated.

const YEAR_START = new Date("2026-01-01T00:00:00+05:30");
const YEAR_END = new Date("2027-01-01T00:00:00+05:30");

export async function GET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const inYear = { gte: YEAR_START, lt: YEAR_END };
  const ownProject = { userId: auth.userId, demoSlug: null };

  const [videos, clips, best] = await Promise.all([
    prisma.project.count({ where: { ...ownProject, productType: "auto-clip", createdAt: inYear } }),
    prisma.clip.aggregate({
      where: { status: "ready", createdAt: inYear, project: ownProject },
      _count: { _all: true },
      _sum: { durationSec: true },
    }),
    prisma.clip.findFirst({
      where: { status: "ready", createdAt: inYear, score: { not: null }, project: ownProject },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      select: { title: true, score: true, thumbnailUrl: true },
    }),
  ]);

  // Thumbnails are written by our own pipeline; stored unsigned, so re-sign.
  let thumb: string | null = null;
  if (best?.thumbnailUrl) {
    const loc = parseS3Url(best.thumbnailUrl);
    thumb = loc ? await getAssetReadUrl(loc.key).catch(() => null) : null;
  }

  return NextResponse.json({
    year: 2026,
    videos,
    clips: clips._count._all,
    shortMinutes: Math.round((clips._sum.durationSec ?? 0) / 60),
    best: best ? { title: best.title, score: best.score, thumbnailUrl: thumb } : null,
  });
}
