import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { ACTIVE_STATUSES } from "@/lib/video-studio/status";
import { advance, startQueued } from "@/lib/video-studio/jobs";
import { markWatching } from "@/lib/video-studio/notify";
import { checkNewsShots } from "@/lib/video-studio/news";
import { newsEdit } from "@/lib/video-studio/news-project";
import { checkScenes, isAiScene } from "@/lib/video-studio/project";
import { findProject, ownMedia, projectView, settingsOf } from "@/lib/video-studio/projects";
import { clipOwner, fail } from "@/lib/video-studio/request";

// /api/tools/video-studio/projects/:id
//   GET     the video with its scenes. Asking also pushes running scenes along.
//   PATCH   save an edited scene list
//   DELETE  take it off the page; its clips stay in Assets

type Ctx = { params: Promise<{ id: string }> };

async function handleGET(req: NextRequest, { params }: Ctx) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  const active = await prisma.videoJob.findMany({ where: { projectId: project.id, status: { in: ACTIVE_STATUSES } } });
  if (active.length || project.status === "joining") await markWatching(user.userId);
  await Promise.all(active.map((j) => advance(j)));
  if (active.some((j) => j.status === "queued")) await startQueued(user.userId);
  return NextResponse.json({ project: await projectView(project) });
}

async function handlePATCH(req: NextRequest, { params }: Ctx) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { scenes?: unknown; news?: Record<string, unknown> };
  const check = checkScenes(body.scenes, settingsOf(project), project.targetSeconds, false);
  if (!check.ok) return fail(check.error);
  if (project.type === "news") {
    const shots = checkNewsShots(check.scenes, project.targetSeconds);
    if (shots) return fail(shots);
  } else if (check.scenes.some((s) => s.plain)) return fail("Plain cards are for news videos.");
  const text = project.type === "news" && body.news && typeof body.news === "object" ? newsEdit(project, body.news) : null;
  if (text && "error" in text) return fail(text.error);
  const media = await ownMedia(user.userId, check.scenes);
  if (check.scenes.some((s) => s.assetId && !media.has(s.assetId))) return fail("That photo or clip isn't in your Assets.");
  // A scene being made can't be taken out from under its clip.
  const making = await prisma.videoJob.findMany({ where: { projectId: project.id, status: { in: ACTIVE_STATUSES } }, select: { sceneId: true } });
  if (making.some((j) => !check.scenes.some((s) => s.id === j.sceneId && isAiScene(s)))) return fail("Wait for that scene to finish, or cancel it first.", 409);
  // A list that is being joined must stay as it is.
  const { count } = await prisma.videoStudioProject.updateMany({ where: { id: project.id, status: { not: "joining" } }, data: { ...text?.data, scenes: check.scenes as unknown as Prisma.InputJsonValue } });
  if (!count) return fail("The scenes are being joined. Try again in a moment.", 409);
  return NextResponse.json({ project: await projectView((await findProject(user.userId, project.id))!) });
}

async function handleDELETE(req: NextRequest, { params }: Ctx) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  if (project.status === "joining" || (await prisma.videoJob.count({ where: { projectId: project.id, status: { in: ACTIVE_STATUSES } } }))) return fail("Wait for it to finish, or cancel its scenes first.", 409);
  await prisma.videoStudioProject.update({ where: { id: project.id }, data: { hiddenAt: new Date() } });
  return NextResponse.json({ ok: true });
}

export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "tools:video-studio:project" });
export const PATCH = withRateLimit(handlePATCH, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:project:edit" });
export const DELETE = withRateLimit(handleDELETE, { limit: 30, windowSec: 60, keyBy: "user", name: "tools:video-studio:project:delete" });
