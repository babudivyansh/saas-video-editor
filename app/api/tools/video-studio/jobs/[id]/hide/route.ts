import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { parseS3Url } from "@/lib/s3-url";
import { deleteS3Object } from "@/utils/s3-upload";
import { withRateLimit } from "@/lib/with-rate-limit";
import { clipOwner, fail } from "@/lib/video-studio/request";

// POST /api/tools/video-studio/jobs/:id/hide — take an ended clip off the page.
// A clip that never fitted in Assets exists only here, so its file goes too.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const where = { id: (await params).id, userId: user.userId, status: { in: ["done", "failed", "cancelled", "withheld"] } };
  const job = await prisma.videoJob.findFirst({ where, select: { id: true, status: true, inLibrary: true, outputUrl: true } });
  if (!job) return fail("Clip not found.", 404);
  const onlyHere = job.status === "done" && !job.inLibrary;
  await prisma.videoJob.updateMany({ where, data: { hiddenAt: new Date(), ...(onlyHere ? { outputUrl: null } : {}) } });
  const key = onlyHere && job.outputUrl ? parseS3Url(job.outputUrl)?.key : null;
  if (key) await deleteS3Object(key).catch((e) => logger.warn("video-studio", `deleting ${job.id}'s file failed`, e));
  return NextResponse.json({ ok: true });
}

export const POST = withRateLimit(handlePOST, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:hide" });
