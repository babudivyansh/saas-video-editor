import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { normalizeDoc, type TimelineDoc } from "@/lib/editor/types";
import { captionsToSrt } from "@/lib/editor/srt";
import { isAutoEditProject } from "@/lib/auto-edit/billing";

// GET /api/auto-edit/srt?projectId=... — the finished edit's captions as an
// .srt file, read from the saved editor doc (so edits made later in the
// editor are included).

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const projectId = req.nextUrl.searchParams.get("projectId") ?? "";
  const p = await prisma.project.findFirst({
    where: { id: projectId, userId: auth.userId, productType: "editor" },
    select: { title: true, editorDoc: true, subtitlesStyle: true },
  });
  if (!p || !isAutoEditProject(p.subtitlesStyle) || !p.editorDoc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const doc = normalizeDoc(p.editorDoc as unknown as TimelineDoc);
  if (doc.tracks.caption.length === 0) return NextResponse.json({ error: "This edit has no captions" }, { status: 404 });
  const name = (p.title.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "captions").toLowerCase();
  return new NextResponse(captionsToSrt(doc.tracks.caption), {
    headers: {
      "Content-Type": "application/x-subrip; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.srt"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const GET = withRateLimit(handleGET, { limit: 30, windowSec: 60, keyBy: "user", name: "auto-edit:srt" });
