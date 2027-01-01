import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { serializeOneAsset } from "@/lib/asset-serialize";
import { currentClient } from "@/lib/request-client";
import type { TimelineDoc } from "@/lib/editor/types";
import { clipOwner, fail } from "@/lib/video-studio/request";
import { editorAspect } from "@/lib/video-studio/editor-aspect";
import type { ClipSettings } from "@/lib/video-studio/settings";

// POST /api/tools/video-studio/jobs/:id/to-editor — a new editor project with
// the clip on its timeline. Nothing is copied; the asset comes back so the
// editor's media list has it on first paint.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const job = await prisma.videoJob.findFirst({ where: { id: (await params).id, userId: user.userId, status: "done" }, include: { outputAsset: true } });
  const asset = job?.outputAsset;
  if (!job || !asset || asset.archivedAt) return fail("This clip isn't in your Assets.", 404);

  const doc: TimelineDoc = {
    version: 1, fps: 30,
    aspect: editorAspect((job.settings as unknown as ClipSettings).aspect, asset.width, asset.height),
    tracks: {
      video: [{ id: randomUUID(), type: "video", timelineStart: 0, duration: asset.duration ?? job.seconds, assetId: asset.id, srcIn: 0, volume: 1, muted: false }],
      text: [], audio: [], image: [], caption: [], overlay: [],
    },
  };
  const project = await prisma.project.create({
    data: {
      userId: user.userId, client: currentClient(), title: asset.name.replace(/\.[^.]+$/, "").slice(0, 100) || "AI video",
      productType: "editor", editorDoc: doc as unknown as object, status: "draft", sourceAssetId: asset.id,
    },
    select: { id: true },
  });
  return NextResponse.json({ editorProjectId: project.id, asset: await serializeOneAsset(asset) });
}

// Every call creates a project.
export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio:to-editor" });
