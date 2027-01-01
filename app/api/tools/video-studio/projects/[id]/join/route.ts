import { NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/with-rate-limit";
import { checkScenes } from "@/lib/video-studio/project";
import { findProject, joinKeyOf, ownMedia, projectJobs, projectStage, projectView, scenesOf, settingsOf, startJoin } from "@/lib/video-studio/projects";
import { clipOwner, fail } from "@/lib/video-studio/request";

// POST /api/tools/video-studio/projects/:id/join — make one video of the
// scenes. Free, and allowed whatever the rollout stage: the clips are paid for.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await clipOwner(req);
  if (user instanceof NextResponse) return user;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  const settings = settingsOf(project);
  if (settings.way === "continuous") return fail("This video is one shot, so there's nothing to join.", 409);
  const check = checkScenes(scenesOf(project), settings, project.targetSeconds, true);
  if (!check.ok) return fail(check.error);
  const [jobs, media] = await Promise.all([projectJobs(project.id), ownMedia(user.userId, check.scenes)]);
  const key = joinKeyOf(project, check.scenes, jobs);
  if (!key || check.scenes.some((s) => s.assetId && !media.has(s.assetId))) return fail(project.type === "news" ? "Approve the script and finish every shot first." : "Finish every scene first.", 409);
  const stage = projectStage(project, jobs, key);
  if (stage === "making") return fail("Wait for the running scenes to finish.", 409);
  if (stage !== "done") await startJoin(project);
  return NextResponse.json({ project: await projectView((await findProject(user.userId, project.id))!) }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio:project:join" });
