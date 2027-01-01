import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getModelOverrides } from "@/lib/model-overrides";
import { PLAN_NAME } from "@/lib/plans/tiers";
import { checkPrompt } from "@/lib/video-studio/classify";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { scanImage } from "@/lib/video-studio/scan";
import { downloadS3ObjectToBuffer } from "@/utils/s3-upload";
import { prepareImage } from "@/lib/photo-edit/image-prep";
import { UserFacingError } from "@/lib/user-facing-error";
import { VIDEO_MODELS, type VideoModelEntry } from "@/lib/models/videoModels";
import { checkClipSettings } from "@/lib/video-studio/settings";
import { MAX_CLIPS_PER_REQUEST, RUNNING_CLIPS_BY_TIER, priceClip } from "@/lib/video-studio/pricing";
import { createClips, startQueued } from "@/lib/video-studio/jobs";
import { clipView } from "@/lib/video-studio/view";
import { createFailure, fail, startBlocked, studioUser } from "@/lib/video-studio/request";
import { getAuthUser } from "@/lib/auth";
import { getVideoStudioConfig, isPaused } from "@/lib/video-studio/rollout";

// Video Studio. GET: what this user can make and at what price. POST: check,
// charge and queue 1 to 4 clips. Progress is ./jobs, earlier clips ./history.

export const maxDuration = 60;

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

async function handleGET(req: NextRequest) {
  // Once it's open to everyone, a visitor can look around before signing up.
  const config = await getVideoStudioConfig();
  const visitor = !(await getAuthUser(req)) && config.stage === "all";
  const user = visitor ? { tier: "free" as const } : await studioUser(req);
  if (user instanceof NextResponse) return user;
  const overrides = await getModelOverrides();
  return NextResponse.json({
    tier: user.tier,
    paused: isPaused(config),
    runningLimit: RUNNING_CLIPS_BY_TIER[user.tier],
    unavailable: VIDEO_MODELS.filter((m) => overrides[m.id]?.enabled === false).map((m) => m.id),
    headlineCredits: Object.fromEntries(VIDEO_MODELS.flatMap((m) => (overrides[m.id]?.creditCost != null ? [[m.id, overrides[m.id].creditCost]] : []))),
  });
}

class ScanDown extends Error {}
class Refused extends Error {}

/** The image must be the user's own, readable, within the model's limits and allowed. Checked before charging. */
async function checkImage(userId: string, assetId: string, model: VideoModelEntry): Promise<string | null> {
  const asset = await prisma.asset.findFirst({ where: { id: assetId, userId, archivedAt: null }, select: { kind: true, mimeType: true, size: true, s3Key: true, moderationStatus: true } });
  if (!asset) return "That image isn't in your Assets.";
  if (asset.kind !== "image" || !/^image\/(png|jpe?g|webp)$/.test(asset.mimeType)) return "Use a JPG, PNG or WebP image.";
  if (Number(asset.size) > MAX_IMAGE_BYTES) return "This image is over 20 MB. Use a smaller file.";
  if (asset.moderationStatus === "flagged") throw new Refused();
  const image = await prepareImage(await downloadS3ObjectToBuffer(asset.s3Key));
  const { width, height } = image;
  if (model.minImageSide && Math.min(width, height) < model.minImageSide) return `${model.displayName} needs an image at least ${model.minImageSide} pixels on each side.`;
  if (model.imageRatio && (width / height < model.imageRatio[0] || width / height > model.imageRatio[1])) return `This image is too narrow or too wide for ${model.displayName}.`;
  // Scanned here even if the library scanned it: that scan lets a picture
  // through when the scanner is down, and this must not.
  const scan = await scanImage(image.buffer).catch((e) => { logger.error("video-studio", "image scan unavailable", e); throw new ScanDown(); });
  if (scan.flagged) throw new Refused();
  return null;
}

async function handlePOST(req: NextRequest) {
  const user = await studioUser(req);
  if (user instanceof NextResponse) return user;
  const blocked = await startBlocked(user.userId);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail("Invalid request body"); }
  if (!body || typeof body !== "object") return fail("Invalid request body");

  const batchId = body.idempotencyKey;
  if (typeof batchId !== "string" || !/^[\w-]{8,64}$/.test(batchId)) return fail("Invalid request key.");
  const count = Number(body.count ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CLIPS_PER_REQUEST) return fail(`Make 1 to ${MAX_CLIPS_PER_REQUEST} clips at a time.`);

  const check = checkClipSettings(body, user.tier);
  if (!check.ok) return fail(check.error, check.requiredTier ? 403 : 400, check.requiredTier ? { code: "plan_required", requiredTier: check.requiredTier, planName: PLAN_NAME[check.requiredTier] } : undefined);
  const { settings, model } = check;

  const override = (await getModelOverrides())[model.id];
  if (override?.enabled === false) return fail(`${model.displayName} is temporarily unavailable. Try another model.`, 503, { code: "model_off" });

  const verdict = await checkPrompt(settings.prompt);
  if (!verdict.allowed) {
    await recordBlocked(user.userId, "words", verdict.reason, { prompt: settings.prompt.slice(0, 500), model: model.id });
    return fail(verdict.reason, 422, { code: "policy_blocked" });
  }

  const images = [settings.startAssetId, settings.endAssetId].filter((id): id is string => !!id);
  if (images.length && body.imageConsent !== true) return fail("Confirm that you may use this picture first.", 400, { code: "consent_required" });
  try {
    for (const id of images) {
      const problem = await checkImage(user.userId, id, model);
      if (problem) return fail(problem);
    }
  } catch (e) {
    if (e instanceof UserFacingError) return fail(e.message);
    if (e instanceof ScanDown) return fail("We can't check pictures right now, so clips from a picture are paused. Nothing was charged. Try again soon, or make one from words.", 503, { code: "scan_down" });
    if (e instanceof Refused) {
      const reason = "This image can't be used under our content policy.";
      await recordBlocked(user.userId, "picture", reason, { images, model: model.id });
      return fail(reason, 422, { code: "policy_blocked" });
    }
    throw e;
  }

  const price = priceClip({ modelId: model.id, quality: settings.quality, seconds: settings.seconds, images: images.length }, override?.creditCost)!;
  // The price the person saw on the button. If an admin repriced the model since, ask again instead of charging more.
  if (typeof body.expectedCredits === "number" && body.expectedCredits !== price.credits * count) {
    return fail("The price has changed. Check the new price and try again.", 409, { code: "price_changed", credits: price.credits * count });
  }

  const created = await createClips(user.userId, batchId, Array.from({ length: count }, () => ({
    kind: images.length ? "image" as const : "text" as const, settings, seconds: settings.seconds, credits: price.credits, costUsd: price.costUsd, consentAt: images.length ? new Date() : undefined,
  })));
  if (!created.ok) return createFailure(created);
  // Not awaited: the clip is safely queued, and the sweep starts it if this process dies.
  void startQueued(user.userId);
  return NextResponse.json({ clips: await Promise.all(created.jobs.map((j) => clipView(j))) }, { status: created.replay ? 200 : 202 });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:video-studio:info" });
export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "tools:video-studio" });
