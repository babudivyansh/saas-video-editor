import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { currentClient } from "@/lib/request-client";
import type { TimelineDoc } from "@/lib/editor/types";
import { editorAspect } from "@/lib/video-studio/editor-aspect";
import { findProject, projectJobs, sceneJob, scenesOf, settingsOf } from "@/lib/video-studio/projects";
import { clipOwner, fail } from "@/lib/video-studio/request";

// POST /api/tools/video-studio/projects/:id/to-editor — an editor project with
// every scene on its timeline, in order, so cuts and lengths can be changed.

const FRAME: Record<TimelineDoc["aspect"], number> = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1 } as Record<TimelineDoc["aspect"], number>;

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  // A news video opens as its finished file: its headline and captions are drawn in.
  const isNews = project.type === "news";
  const scenes = isNews ? [{ id: "news", seconds: project.targetSeconds, prompt: "", assetId: project.resultAssetId }] : scenesOf(project);
  const jobs = await projectJobs(project.id);
  const ids = scenes.map((s) => s.assetId ?? sceneJob(jobs, s)?.outputAssetId ?? null);
  const assets = new Map((await prisma.asset.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) }, userId: user.userId, archivedAt: null, NOT: { moderationStatus: "flagged" } } })).map((a) => [a.id, a]));
  if (ids.some((id) => !id || !assets.has(id))) return fail("Every scene must be in your Assets to open them in the editor.", 409);

  const aspect = editorAspect(settingsOf(project).aspect, null, null);
  const doc: TimelineDoc = { version: 1, fps: 30, aspect, tracks: { video: [], text: [], audio: [], image: [], caption: [], overlay: [] } };
  let at = 0;
  for (const [i, scene] of scenes.entries()) {
    const asset = assets.get(ids[i]!)!;
    if (asset.kind === "image") {
      // Wide enough to cover the frame, like the joined video.
      const shape = asset.width && asset.height ? asset.width / asset.height : FRAME[aspect];
      doc.tracks.image.push({ id: randomUUID(), type: "image", assetId: asset.id, timelineStart: at, duration: scene.seconds, x: 0.5, y: 0.5, scalePct: Math.max(1, shape / FRAME[aspect]), opacity: 1 });
    } else {
      doc.tracks.video.push({ id: randomUUID(), type: "video", assetId: asset.id, timelineStart: at, duration: Math.min(scene.seconds, asset.duration ?? scene.seconds), srcIn: 0, volume: 1, muted: !isNews && !settingsOf(project).sound });
    }
    at += scene.seconds;
  }
  const created = await prisma.project.create({
    data: { userId: user.userId, client: currentClient(), title: project.title.slice(0, 100), productType: "editor", editorDoc: doc as unknown as object, status: "draft", sourceAssetId: ids[0] },
    select: { id: true },
  });
  return NextResponse.json({ editorProjectId: created.id });
}

// Every call creates a project.
export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio:project:to-editor" });
