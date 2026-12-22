import { NextResponse } from "next/server";
import { withApi } from "@/lib/api-handler";
import { RECAP_YEAR_END, RECAP_YEAR_START } from "@/lib/holiday-recap";
import { prisma } from "@/lib/prisma";
import { parseS3Url } from "@/lib/s3-url";
import { downloadS3ObjectToBuffer } from "@/utils/s3-upload";

// The best clip's thumbnail, served from our own origin. The Wrapped story is
// drawn on a canvas and saved as a PNG; a picture from the storage bucket's
// domain would lock that canvas. Takes no input: it is always the signed-in
// user's own best clip of 2026, the one /api/holiday/wrapped names.

export const GET = withApi(async (_req, { auth }) => {
  const best = await prisma.clip.findFirst({
    where: {
      status: "ready", score: { not: null }, createdAt: { gte: RECAP_YEAR_START, lt: RECAP_YEAR_END },
      project: { userId: auth.userId, demoSlug: null },
    },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    select: { thumbnailUrl: true },
  });
  const loc = best?.thumbnailUrl ? parseS3Url(best.thumbnailUrl) : null;
  if (!loc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await downloadS3ObjectToBuffer(loc.key);
  const type = /\.png$/i.test(loc.key) ? "image/png" : /\.webp$/i.test(loc.key) ? "image/webp" : "image/jpeg";
  return new NextResponse(new Uint8Array(body), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
});
