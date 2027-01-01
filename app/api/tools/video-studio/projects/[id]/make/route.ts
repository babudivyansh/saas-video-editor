import { NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getVideoModel } from "@/lib/models/videoModels";
import { getModelOverrides } from "@/lib/model-overrides";
import { checkPrompt } from "@/lib/video-studio/classify";
import { createClips, startQueued, type ClipDraft } from "@/lib/video-studio/jobs";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { chainedFrom, checkLongSettings, checkScenes, priceScene, sceneSettings } from "@/lib/video-studio/project";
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

  const body = (await req.json().catch(() => ({}))) as { sceneId?: unknown; idempotencyKey?: unknown; expectedCredits?: unknown };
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
  const jobs = await projectJobs(project.id);
  const wanted = scenes.map((s, i) => ({ s, i })).filter(({ s }) => !s.assetId && (body.sceneId ? s.id === body.sceneId : !sceneJob(jobs, s)));
  if (!wanted.length) return fail(body.sceneId ? "That scene isn't made by AI." : "Every scene is ready.", 409);

  const prices = wanted.map(({ i }) => priceScene(settings, scenes, i, override?.creditCost ?? undefined));
  const credits = prices.reduce((n, p) => n + p.credits, 0);
  if (body.expectedCredits !== credits) return fail("The price has changed. Check it and try again.", 409, { code: "price_changed", credits });

  const verdict = await checkPrompt(wanted.map(({ s }) => s.prompt).join("\n"));
  if (!verdict.allowed) {
    await recordBlocked(user.userId, "words", verdict.reason, { projectId: project.id, model: model.id });
    return fail(verdict.reason, 422, { code: "policy_blocked" });
  }

  const drafts: ClipDraft[] = wanted.map(({ s, i }, n) => {
    const before = chainedFrom(scenes, i, settings.chain);
    const inBatch = before ? wanted.findIndex((w) => w.s.id === before.id) : -1;
    return {
      kind: "text", settings: sceneSettings(settings, s), seconds: s.seconds, credits: prices[n].credits, costUsd: prices[n].costUsd,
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
