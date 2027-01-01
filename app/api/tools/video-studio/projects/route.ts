import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { checkPrompt } from "@/lib/video-studio/classify";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { checkLongSettings } from "@/lib/video-studio/project";
import { createNews } from "@/lib/video-studio/news-project";
import { projectView } from "@/lib/video-studio/projects";
import { writeScenes } from "@/lib/video-studio/scene-writer";
import { clipOwner, fail, startBlocked, studioUser } from "@/lib/video-studio/request";

// /api/tools/video-studio/projects
//   GET    the caller's long and news videos, newest first
//   POST   write the scene list, or the news script, for a new one. Nothing is charged.

const LIST = 24;

async function handleGET(req: NextRequest) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const rows = await prisma.videoStudioProject.findMany({
    where: { userId: user.userId, hiddenAt: null }, orderBy: { createdAt: "desc" }, take: LIST,
    select: { id: true, type: true, title: true, targetSeconds: true, status: true, createdAt: true },
  });
  return NextResponse.json({ projects: rows });
}

async function handlePOST(req: NextRequest) {
  const user = await studioUser(req);
  if (user instanceof NextResponse) return user;
  const blocked = await startBlocked(user.userId);
  if (blocked) return blocked;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.type === "news") return createNews(user, body);
  const check = checkLongSettings(body, user.tier);
  if (!check.ok) return fail(check.error, check.requiredTier ? 403 : 400, check.requiredTier ? { code: "plan_required", requiredTier: check.requiredTier } : undefined);

  const { settings, targetSeconds } = check;
  const verdict = await checkPrompt(settings.idea);
  if (!verdict.allowed) {
    await recordBlocked(user.userId, "words", verdict.reason, { prompt: settings.idea.slice(0, 500), model: settings.modelId });
    return fail(verdict.reason, 422, { code: "policy_blocked" });
  }
  const scenes = await writeScenes(settings, targetSeconds);
  if (!scenes) return fail("The scene list wasn't written. Try again.", 503);
  const project = await prisma.videoStudioProject.create({
    data: {
      userId: user.userId, type: "long", title: settings.idea.replace(/\s+/g, " ").slice(0, 80), targetSeconds,
      settings: settings as unknown as Prisma.InputJsonValue, scenes: scenes as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ project: await projectView(project) }, { status: 201 });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:projects" });
export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio:projects:create" });
