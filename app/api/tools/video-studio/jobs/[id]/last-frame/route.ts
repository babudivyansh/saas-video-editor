import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { withRateLimit } from "@/lib/with-rate-limit";
import { AssetLimitError, adoptExistingS3Object } from "@/lib/asset-service";
import { clipOwner, fail } from "@/lib/video-studio/request";

// POST /api/tools/video-studio/jobs/:id/last-frame — the clip's last picture
// as an image in Assets, to start the next clip from. Asking twice returns the
// same image.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const job = await prisma.videoJob.findFirst({ where: { id: (await params).id, userId: user.userId, status: "done" }, select: { lastFrameKey: true, generationId: true } });
  if (!job?.lastFrameKey) return fail("This clip has no saved last frame.", 404);
  try {
    const { asset, url } = await adoptExistingS3Object({ userId: user.userId, s3Key: job.lastFrameKey, mimeType: "image/jpeg", name: "Last frame.jpg", sourceFeature: "video-studio", sourceJobId: job.generationId ?? undefined });
    if (asset.archivedAt) await prisma.asset.update({ where: { id: asset.id }, data: { archivedAt: null } });
    return NextResponse.json({ image: { id: asset.id, name: asset.name, url } });
  } catch (e) {
    if (e instanceof AssetLimitError) return fail("Your storage is full. Free some space in Assets first.", 413);
    logger.error("video-studio", "saving the last frame failed", e);
    return fail("The last frame wasn't saved. Try again.", 500);
  }
}

export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 60, keyBy: "user", name: "tools:video-studio:last-frame" });
