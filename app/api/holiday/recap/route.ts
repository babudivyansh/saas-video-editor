import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApi, parseBody } from "@/lib/api-handler";
import { withRateLimit } from "@/lib/with-rate-limit";
import { adoptExistingS3Object, AssetLimitError } from "@/lib/asset-service";
import { invalidateDashboardSummary } from "@/lib/dashboard-summary-cache";
import { RECAP_CANDIDATES, RECAP_MAX_CLIPS, RECAP_YEAR_END, RECAP_YEAR_START, buildRecapDoc, recapMonth, type RecapClip } from "@/lib/holiday-recap";
import { prisma } from "@/lib/prisma";
import { currentClient } from "@/lib/request-client";
import { parseS3Url } from "@/lib/s3-url";
import { getAssetReadUrl } from "@/utils/s3-upload";

// "Your year in 60 seconds" (dashboard Home, Christmas / New Year sales).
//   GET   the user's best clips of 2026, to choose from
//   POST  {clipIds, season} → a new editor project made of them
// Free: nothing is rendered or generated here, the user exports it themselves.

const yearsClips = (userId: string) => ({
  status: "ready",
  videoUrl: { not: null },
  createdAt: { gte: RECAP_YEAR_START, lt: RECAP_YEAR_END },
  project: { userId, demoSlug: null },
});

async function signed(url: string | null): Promise<string | null> {
  const loc = url ? parseS3Url(url) : null;
  return loc ? getAssetReadUrl(loc.key).catch(() => null) : null;
}

export const GET = withApi(async (_req, { auth }) => {
  const clips = await prisma.clip.findMany({
    where: yearsClips(auth.userId),
    orderBy: [{ score: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: RECAP_CANDIDATES,
    select: { id: true, title: true, score: true, thumbnailUrl: true, videoUrl: true, durationSec: true, createdAt: true },
  });
  const out = await Promise.all(clips.map(async (c) => ({
    id: c.id,
    title: c.title,
    score: c.score,
    month: recapMonth(c.createdAt),
    createdAt: c.createdAt.toISOString(),
    durationSec: c.durationSec,
    thumbnailUrl: await signed(c.thumbnailUrl),
    videoUrl: await signed(c.videoUrl),
  })));
  return NextResponse.json({ clips: out, max: RECAP_MAX_CLIPS });
});

const Body = z.object({
  clipIds: z.array(z.string().min(1).max(64)).min(1).max(RECAP_MAX_CLIPS),
  season: z.enum(["xmas", "ny"]),
});

async function create(req: NextRequest, { auth }: { auth: { userId: string } }) {
  const { clipIds, season } = await parseBody(req, Body);
  const clips = await prisma.clip.findMany({
    where: { ...yearsClips(auth.userId), id: { in: [...new Set(clipIds)] } },
    select: { id: true, projectId: true, index: true, title: true, videoUrl: true, durationSec: true, aspectRatio: true, createdAt: true },
  });
  if (clips.length !== new Set(clipIds).size) return NextResponse.json({ error: "One of those clips isn't available any more" }, { status: 404 });

  const picked: RecapClip[] = [];
  try {
    // One at a time: adopting checks the storage quota against what is already there.
    for (const c of clips) {
      const loc = parseS3Url(c.videoUrl!);
      if (!loc) return NextResponse.json({ error: "Could not open one of those clips" }, { status: 409 });
      const { asset } = await adoptExistingS3Object({
        userId: auth.userId,
        s3Key: loc.key,
        mimeType: "video/mp4",
        name: c.title || `AutoClip ${c.index + 1}`,
        duration: c.durationSec,
        sourceFeature: "autoclip",
        sourceProjectId: c.projectId,
        sourceClipId: c.id,
        skipModeration: true, // derived from a source that was already moderated
      });
      picked.push({ assetId: asset.id, title: c.title, durationSec: c.durationSec, aspectRatio: c.aspectRatio, createdAt: c.createdAt });
    }
  } catch (err) {
    if (err instanceof AssetLimitError) return NextResponse.json({ error: err.message }, { status: 413 });
    throw err;
  }

  const doc = buildRecapDoc(picked, season, randomUUID);
  const project = await prisma.project.create({
    data: {
      userId: auth.userId,
      client: currentClient(),
      title: "My 2026 in 60 seconds",
      productType: "editor",
      editorDoc: doc as unknown as object,
      status: "draft",
      sourceAssetId: picked[0].assetId,
    },
    select: { id: true },
  });
  await invalidateDashboardSummary(auth.userId).catch(() => {});
  return NextResponse.json({ projectId: project.id });
}

export const POST = withRateLimit(withApi(create), { limit: 5, windowSec: 60, keyBy: "user", name: "holiday:recap" });
