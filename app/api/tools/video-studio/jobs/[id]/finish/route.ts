import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getModelOverrides } from "@/lib/model-overrides";
import { PLAN_NAME, lowestTier, tierAtLeast } from "@/lib/plans/tiers";
import { getVideoModel } from "@/lib/models/videoModels";
import { priceFinish } from "@/lib/video-studio/pricing";
import { createClips, startQueued } from "@/lib/video-studio/jobs";
import { clipView } from "@/lib/video-studio/view";
import { createFailure, fail, startBlocked, studioUser } from "@/lib/video-studio/request";
import type { ClipSettings } from "@/lib/video-studio/settings";

// POST /api/tools/video-studio/jobs/:id/finish { expectedCredits } — turn a
// draft into 1080p. A second charge, which the page confirms first.

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await studioUser(req);
  if (user instanceof NextResponse) return user;
  const blocked = await startBlocked(user.userId);
  if (blocked) return blocked;
  const body = (await req.json().catch(() => ({}))) as { expectedCredits?: unknown };

  const draft = await prisma.videoJob.findFirst({ where: { id: (await params).id, userId: user.userId, status: "done" } });
  const model = draft && getVideoModel(draft.modelId);
  if (!draft?.draftId || draft.kind === "finish" || !model?.draftFinish) return fail("This clip can't be finished in 1080p.", 404);
  if (draft.draftExpiresAt && draft.draftExpiresAt <= new Date()) return fail("This draft has expired, so it can't be finished in 1080p any more.", 410, { code: "draft_expired" });
  const needs = lowestTier(model.allowedTiers);
  if (!tierAtLeast(user.tier, needs)) return fail(`${model.displayName} isn't on your plan.`, 403, { code: "plan_required", requiredTier: needs, planName: PLAN_NAME[needs] });
  const override = (await getModelOverrides())[model.id];
  if (override?.enabled === false) return fail(`${model.displayName} is temporarily unavailable.`, 503, { code: "model_off" });

  const price = priceFinish(model.id, draft.seconds, override?.creditCost)!;
  if (body.expectedCredits !== price.credits) return fail("The price has changed. Check the new price and try again.", 409, { code: "price_changed", credits: price.credits });

  // One paid finish per draft, from any number of tabs: the key only changes
  // once an earlier try has failed and been refunded.
  const failures = await prisma.videoJob.count({ where: { userId: user.userId, kind: "finish", draftId: draft.draftId, status: { in: ["failed", "cancelled", "withheld"] } } });
  const settings = { ...(draft.settings as unknown as ClipSettings), quality: "1080p" as const };
  const created = await createClips(user.userId, `finish-${draft.id}-${failures}`, [{ kind: "finish", settings, seconds: draft.seconds, credits: price.credits, costUsd: price.costUsd, draftId: draft.draftId, projectId: draft.projectId ?? undefined, sceneId: draft.sceneId ?? undefined }]);
  if (!created.ok) return createFailure(created);
  void startQueued(user.userId);
  return NextResponse.json({ clips: await Promise.all(created.jobs.map((j) => clipView(j))) }, { status: created.replay ? 200 : 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio:finish" });
