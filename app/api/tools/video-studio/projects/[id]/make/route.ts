import { NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getVideoModel } from "@/lib/models/videoModels";
import { getModelOverrides } from "@/lib/model-overrides";
import { checkPrompt } from "@/lib/video-studio/classify";
import { illustrationPrompt } from "@/lib/video-studio/news";
import { planNews } from "@/lib/video-studio/news-project";
import { makeNewsVoice, storedNews } from "@/lib/video-studio/news-voice";
import { createClips, startQueued, type ClipDraft } from "@/lib/video-studio/jobs";
import { getBalances } from "@/lib/credits";
import { prisma } from "@/lib/prisma";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { chainedFrom, checkLongSettings, checkScenes, isAiScene, priceScene, sceneSettings } from "@/lib/video-studio/project";
import { findProject, projectJobs, projectView, sceneJob, scenesOf, settingsOf } from "@/lib/video-studio/projects";
import { createFailure, fail, startBlocked, studioUser } from "@/lib/video-studio/request";

// POST /api/tools/video-studio/projects/:id/make { sceneId?, idempotencyKey, expectedCredits }
// Without a sceneId: every AI scene that has no clip yet. With one: a new take
// of that scene. The plan, prices and words are all checked again here.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await studioUser(req);
  if (user instanceof NextResponse) return user;
  const blocked = await startBlocked(user.userId);
  if (blocked) return blocked;
  const project = await findProject(user.userId, (await params).id);
  if (!project) return fail("Video not found.", 404);
  if (project.status === "joining") return fail("The scenes are being joined. Try again in a moment.", 409);

  const body = (await req.json().catch(() => ({}))) as { approved?: unknown; sceneId?: unknown; idempotencyKey?: unknown; expectedCredits?: unknown };
  const key = typeof body.idempotencyKey === "string" && /^[\w-]{8,64}$/.test(body.idempotencyKey) ? body.idempotencyKey : null;
  if (!key) return fail("Reload the page and try again.");

  const settings = settingsOf(project);
  const fits = checkLongSettings({ ...settings, targetSeconds: project.targetSeconds }, user.tier);
  if (!fits.ok) return fail(fits.error, fits.requiredTier ? 403 : 400, fits.requiredTier ? { code: "plan_required", requiredTier: fits.requiredTier } : undefined);
  const model = getVideoModel(settings.modelId)!;
  const override = (await getModelOverrides())[model.id];
  if (override?.enabled === false) return fail(`${model.displayName} is temporarily unavailable.`, 503, { code: "model_off" });

  const check = checkScenes(scenesOf(project), settings, project.targetSeconds, true);
  if (!check.ok) return fail(check.error);
  const { scenes } = check;
  const isNews = project.type === "news";
  if (isNews && body.sceneId && (storedNews(project).sensitive || !project.approvedAt)) return fail("Approve the script first. Shots on sensitive topics can't be made by AI.", 422, { code: "own_media_needed" });
  const news = isNews && !body.sceneId ? await planNews(project, scenes, body) : null;
  if (news instanceof NextResponse) return news;
  const jobs = await projectJobs(project.id);
  const wanted = scenes.map((s, i) => ({ s, i })).filter(({ s }) => isAiScene(s) && (body.sceneId ? s.id === body.sceneId : !sceneJob(jobs, s)));
  // A news video with every shot ready can still need its script approved or its voice made.
  if (!wanted.length && !news) return fail(body.sceneId ? "That scene isn't made by AI." : "Every scene is ready.", 409);

  const prices = wanted.map(({ i }) => priceScene(settings, scenes, i, override?.creditCost ?? undefined));
  const credits = prices.reduce((n, p) => n + p.credits, 0) + (news?.voiceCredits ?? 0);
  if (body.expectedCredits !== credits) return fail("The price has changed. Check it and try again.", 409, { code: "price_changed", credits });

  const verdict = !wanted.length ? { allowed: true as const } : await checkPrompt(wanted.map(({ s }) => s.prompt).join("\n"));
  if (!verdict.allowed) {
    await recordBlocked(user.userId, "words", verdict.reason, { projectId: project.id, model: model.id });
    return fail(verdict.reason, 422, { code: "policy_blocked" });
  }

  if (news) {
    // Checked for the whole video first, so the voice isn't bought for shots that can't be.
    const { total } = await getBalances(user.userId);
    if (total < credits) return fail(`You need ${credits} credits and have ${total}.`, 402, { code: "insufficient_credits", needed: credits, balance: total });
    // Only the text that was just checked is approved: an edit made meanwhile isn't.
    const { count } = await prisma.videoStudioProject.updateMany({ where: { id: project.id, status: { not: "joining" }, script: project.script, sourceText: project.sourceText, title: project.title }, data: { approvedAt: new Date() } });
    if (!count) return fail("The script changed while it was being checked. Try again.", 409);
    if (news.needsVoice) {
      const voice = await makeNewsVoice((await findProject(user.userId, project.id))!, news.news, news.voice);
      if (!voice.ok) return fail(voice.error, voice.status, voice.code ? { code: voice.code } : undefined);
    }
    if (!wanted.length) return NextResponse.json({ project: await projectView((await findProject(user.userId, project.id))!) }, { status: 202 });
  }

  const drafts: ClipDraft[] = wanted.map(({ s, i }, n) => {
    const before = chainedFrom(scenes, i, settings.chain);
    const inBatch = before ? wanted.findIndex((w) => w.s.id === before.id) : -1;
    return {
      kind: "text", settings: sceneSettings(settings, isNews ? { ...s, prompt: illustrationPrompt(s.prompt) } : s), seconds: s.seconds, credits: prices[n].credits, costUsd: prices[n].costUsd,
      projectId: project.id, sceneId: s.id,
      waitFor: !before ? undefined : inBatch >= 0 ? { position: inBatch } : { jobId: sceneJob(jobs, before)?.id },
    };
  });
  const created = await createClips(user.userId, key, drafts);
  if (!created.ok) return createFailure(created);
  void startQueued(user.userId);
  return NextResponse.json({ project: await projectView((await findProject(user.userId, project.id))!) }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 60, keyBy: "user", name: "tools:video-studio:project:make" });
