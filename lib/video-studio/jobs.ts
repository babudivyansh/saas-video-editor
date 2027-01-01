import { Prisma, type VideoJob } from "@prisma/client";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { chargeCredits, refundCredits, markGenerationStatus } from "@/lib/credits";
import { extractResultUrl, falCancel, falCheck, falSubmit, falUpload, type FalRequest } from "@/lib/fal";
import { prepareImage } from "@/lib/photo-edit/image-prep";
import { downloadS3ObjectToBuffer } from "@/utils/s3-upload";
import { getUserTier } from "@/lib/auth";
import { UserFacingError, userMessage, rawErrorText } from "@/lib/user-facing-error";
import { VIDEO_RESULT_PATH } from "@/lib/models/videoModels";
import { buildProviderRequest, type ClipSettings } from "@/lib/video-studio/settings";
import { RUNNING_CLIPS_BY_TIER } from "@/lib/video-studio/pricing";
import { getVideoStudioConfig } from "@/lib/video-studio/rollout";
import { ACTIVE_STATUSES } from "@/lib/video-studio/status";
import { isBalanceOut, pauseForBalance, watchBudget } from "@/lib/video-studio/guard";
import { notifyBatchEnd } from "@/lib/video-studio/notify";

// The life of a Video Studio clip. Every clip is a VideoJob row from before it
// is paid for, and every step is a compare-and-set on its status, so a poll, the
// one-minute sweep and a second server process can all push the same job along
// without doing anything twice.
//
//   reserved    counted against the day's budget, not paid yet
//   queued      paid, waiting for one of the user's running slots
//   submitting  being sent to the provider (never re-sent: that could bill twice)
//   submitted   on the provider, request id saved
//   saving      ready; a worker is copying it to our storage (lib/video-studio/finish.ts)
//   done | failed | cancelled | withheld

export { ACTIVE_STATUSES };
const ON_PROVIDER = ["submitting", "submitted"];
const REFUNDABLE = ["failed", "cancelled", "withheld"];

const MINUTE = 60_000;
/** A charge or a submit that takes longer than this died with its process. */
const STUCK_MS = 5 * MINUTE;
/** Give up on the provider after this, cancel there and refund. */
export const PROVIDER_TIMEOUT_MS = 30 * MINUTE;
/** A save that takes longer than this is handed to another worker. */
const SAVE_LEASE_MS = 10 * MINUTE;
const MAX_SAVES = 3;
/** fal deletes its copies after this: its links are public. Longer than every timeout and retry above together. */
const PROVIDER_FILES_SEC = 6 * 3600;
/** Clips already running that one user may cancel for a refund each day: fal may still bill them. */
export const STARTED_CANCELS_PER_DAY = 5;

export const FAILED_MESSAGE = "This clip didn't work. Your credits are back. Try again.";
const TIMEOUT_MESSAGE = "This clip took too long. Your credits are back. Try again.";
const REFUSED_MESSAGE = "The video model refused this request. Your credits are back. Try different words or another image.";

export interface ClipDraft {
  kind: "text" | "image" | "finish";
  settings: ClipSettings;
  seconds: number;
  credits: number;
  costUsd: number;
  /** For a Kling finish: the draft to convert. */
  draftId?: string;
  /** When the user confirmed they may use the people in the images. */
  consentAt?: Date;
  /** For a scene of a long video. */
  projectId?: string;
  sceneId?: string;
  /** Start from this clip's last picture, once it is finished: one in the same batch, or an earlier one. */
  waitFor?: { position: number } | { jobId?: string };
}

export type CreateResult =
  | { ok: true; jobs: VideoJob[]; replay: boolean }
  | { ok: false; reason: "insufficient_credits"; needed: number; balance: number }
  | { ok: false; reason: "daily_limit" | "tool_disabled" | "conflict" | "scene_busy" };

const LOCK_BUDGET = 7_204_501;

function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Provider dollars committed today: every clip that reached the provider, or still may. */
export async function spentTodayUsd(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<number> {
  const sum = await db.videoJob.aggregate({
    _sum: { estimatedCostUsd: true },
    where: { createdAt: { gte: startOfUtcDay() }, OR: [{ status: { in: ACTIVE_STATUSES } }, { submittedAt: { not: null } }] },
  });
  return sum._sum.estimatedCostUsd ?? 0;
}

/**
 * Reserve, charge and queue a batch of clips. All or none: if the credits don't
 * cover every clip, nothing is charged. The same batchId returns the same clips.
 */
export async function createClips(userId: string, batchId: string, drafts: ClipDraft[]): Promise<CreateResult> {
  const find = () => prisma.videoJob.findMany({ where: { userId, batchId }, orderBy: { position: "asc" } });
  const existing = await find();
  if (existing.length) return { ok: true, jobs: existing, replay: true };

  const { dailyCapUsd } = await getVideoStudioConfig();
  const batchCost = drafts.reduce((n, d) => n + d.costUsd, 0);
  let jobs: VideoJob[] | null | "scene_busy";
  const ids = drafts.map(() => randomUUID());
  let spent = 0;
  try {
    jobs = await prisma.$transaction(async (tx) => {
      // One budget check at a time, or two requests could both take the last of it.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_BUDGET})`;
      // The same lock stops two requests from making the same scene twice.
      const sceneIds = drafts.flatMap((d) => (d.sceneId ? [d.sceneId] : []));
      if (sceneIds.length && (await tx.videoJob.count({ where: { userId, sceneId: { in: sceneIds }, status: { in: ACTIVE_STATUSES }, batchId: { not: batchId } } }))) return "scene_busy" as const;
      spent = await spentTodayUsd(tx);
      if (spent + batchCost > dailyCapUsd) return null;
      return Promise.all(drafts.map((d, position) => tx.videoJob.create({
        data: {
          id: ids[position], userId, batchId, position, kind: d.kind, modelId: d.settings.modelId, seconds: d.seconds,
          settings: d.settings as unknown as Prisma.InputJsonValue,
          creditsCost: d.credits, estimatedCostUsd: d.costUsd, draftId: d.draftId ?? null, consentAt: d.consentAt ?? null,
          projectId: d.projectId ?? null, sceneId: d.sceneId ?? null,
          waitForJobId: !d.waitFor ? null : "position" in d.waitFor ? ids[d.waitFor.position] : (d.waitFor.jobId ?? null),
        },
      })));
    });
  } catch (e) {
    // The same click arrived twice at the same moment: the other one owns it.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: true, jobs: await find(), replay: true };
    throw e;
  }
  if (jobs === "scene_busy") return { ok: false, reason: "scene_busy" };
  void watchBudget(jobs ? spent + batchCost : spent, dailyCapUsd, !jobs);
  if (!jobs) return { ok: false, reason: "daily_limit" };

  const made = jobs;
  const undo = (code: string) => Promise.all(made.map((j) => settle(j.id, ["reserved", "queued"], "failed", code, FAILED_MESSAGE)));
  for (const job of jobs) {
    let charge: Awaited<ReturnType<typeof chargeCredits>>;
    try {
      charge = await chargeCredits({
        userId, amount: job.creditsCost, toolSlug: "video-studio", idempotencyKey: chargeKey(job.id),
        log: { modelId: job.modelId, generationType: "video", prompt: (job.settings as unknown as ClipSettings).prompt, estimatedCostUsd: job.estimatedCostUsd },
      });
    } catch (e) {
      await undo("charge_error");
      throw e;
    }
    if (!charge.ok || !charge.generationId) {
      // No generationId: paid, but the record that lets us refund it wasn't
      // written. settle() finds the charge by its key if it exists after all.
      await undo(charge.ok ? "charge_unrecorded" : charge.reason);
      if (charge.ok) throw new Error(`video-studio: charge for ${job.id} has no generation row`);
      if (charge.reason === "insufficient_credits") return { ok: false, reason: "insufficient_credits", needed: jobs.reduce((n, j) => n + j.creditsCost, 0), balance: charge.balance };
      return { ok: false, reason: charge.reason === "tool_disabled" ? "tool_disabled" : "conflict" };
    }
    await prisma.videoJob.update({ where: { id: job.id }, data: { generationId: charge.generationId } });
  }
  await prisma.videoJob.updateMany({ where: { id: { in: jobs.map((j) => j.id) }, status: "reserved" }, data: { status: "queued" } });
  return { ok: true, jobs: await find(), replay: false };
}

const chargeKey = (jobId: string) => `video-studio:${jobId}`;

/**
 * End a job that won't produce a clip and give its credits back. Returns false
 * if it had already moved on (finished, or settled by someone else).
 */
export async function settle(
  jobId: string, from: string[], to: "failed" | "cancelled" | "withheld", errorCode: string, errorMessage: string,
  extra: Prisma.VideoJobUncheckedUpdateManyInput = {}, where: Prisma.VideoJobWhereInput = {},
): Promise<boolean> {
  const { count } = await prisma.videoJob.updateMany({
    where: { ...where, id: jobId, status: { in: from } },
    data: { status: to, errorCode: errorCode.slice(0, 200), errorMessage, finishedAt: new Date(), ...extra },
  });
  if (count === 0) return false;
  await refundSettled(jobId);
  return true;
}

/** Return an ended job's credits. Safe to repeat: the ledger caps it at what was spent. */
async function refundSettled(jobId: string): Promise<void> {
  try {
    const job = await prisma.videoJob.findUnique({ where: { id: jobId } });
    if (!job || job.refundedAt || !REFUNDABLE.includes(job.status)) return;
    // A crash between paying and saving the id leaves it off the row.
    const generationId = job.generationId
      ?? (await prisma.generation.findUnique({ where: { idempotencyKey: chargeKey(job.id) }, select: { id: true } }))?.id;
    if (generationId) {
      if (job.creditsCost > 0) await refundCredits({ userId: job.userId, amount: job.creditsCost, generationId });
      await markGenerationStatus(generationId, job.status === "cancelled" ? "cancelled" : "failed", job.errorCode ?? undefined);
    }
    await prisma.videoJob.update({ where: { id: job.id }, data: { refundedAt: new Date(), generationId: generationId ?? null } });
  } catch (e) {
    // refundedAt stays null, so the sweep tries again.
    logger.error("video-studio", `refund failed for job ${jobId}`, e);
  }
}

/** Start as many of a user's waiting clips as their plan has room for. Never throws. */
export async function startQueued(userId: string): Promise<void> {
  try {
    const limit = RUNNING_CLIPS_BY_TIER[await getUserTier(userId)];
    const claimed = await prisma.$transaction(async (tx) => {
      // One starter per user at a time, so two can't both take the last slot.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`video-studio:${userId}`}))`;
      const running = await tx.videoJob.count({ where: { userId, status: { in: ON_PROVIDER } } });
      const queued = await tx.videoJob.findMany({ where: { userId, status: "queued" }, orderBy: [{ createdAt: "asc" }, { position: "asc" }], take: 50 });
      // A scene that starts from another's last picture waits for that one to end.
      const waits = queued.flatMap((j) => (j.waitForJobId ? [j.waitForJobId] : []));
      const unfinished = new Set(waits.length ? (await tx.videoJob.findMany({ where: { id: { in: waits }, status: { in: ACTIVE_STATUSES } }, select: { id: true } })).map((j) => j.id) : []);
      const next = queued.filter((j) => !j.waitForJobId || !unfinished.has(j.waitForJobId)).slice(0, Math.max(0, limit - running));
      if (next.length) await tx.videoJob.updateMany({ where: { id: { in: next.map((j) => j.id) } }, data: { status: "submitting", claimedAt: new Date() } });
      return next;
    });
    await Promise.all(claimed.map(submit));
  } catch (e) {
    logger.error("video-studio", "starting waiting clips failed", e);
  }
}

/** Fail and refund a clip its maker may no longer be watching. */
async function failAndTell(job: VideoJob, from: string[], code: string, message: string, { where = {}, again = true }: { where?: Prisma.VideoJobWhereInput; again?: boolean } = {}): Promise<void> {
  if (again && (await retryScene(job, from, code, where))) return;
  if (!(await settle(job.id, from, "failed", code, message, {}, where))) return;
  await notifyBatchEnd(job);
  void startQueued(job.userId);
}

/** One more try for a scene of a long video, on us: its charge stays as it is. */
async function retryScene(job: VideoJob, from: string[], code: string, where: Prisma.VideoJobWhereInput): Promise<boolean> {
  if (!job.projectId || job.retriedAt) return false;
  const { count } = await prisma.videoJob.updateMany({
    where: { ...where, id: job.id, status: { in: from }, retriedAt: null },
    data: {
      status: "queued", retriedAt: new Date(), claimedAt: null, attempts: 0, resultUrl: null, errorCode: code.slice(0, 200),
      falEndpoint: null, falRequestId: null, falUrls: Prisma.DbNull,
      // The provider may bill both tries.
      ...(from.includes("submitting") ? {} : { estimatedCostUsd: { increment: job.estimatedCostUsd } }),
    },
  });
  if (count) void startQueued(job.userId);
  return count > 0;
}

async function imageUrl(userId: string, assetId: string | null): Promise<string | undefined> {
  if (!assetId) return undefined;
  const asset = await prisma.asset.findFirst({ where: { id: assetId, userId, kind: "image" }, select: { s3Key: true } });
  if (!asset) throw new UserFacingError("An image for this clip is no longer in your Assets. Your credits are back.");
  const image = await prepareImage(await downloadS3ObjectToBuffer(asset.s3Key));
  return falUpload(image.buffer, image.mimeType, { expiresInSec: PROVIDER_FILES_SEC });
}

/** The last picture of the scene before. Without one, this scene starts from its words alone. */
async function previousFrame(job: VideoJob): Promise<string | undefined> {
  if (!job.waitForJobId) return undefined;
  const before = await prisma.videoJob.findFirst({ where: { id: job.waitForJobId, userId: job.userId }, select: { lastFrameKey: true } });
  return before?.lastFrameKey ? falUpload(await downloadS3ObjectToBuffer(before.lastFrameKey), "image/jpeg", { expiresInSec: PROVIDER_FILES_SEC }) : undefined;
}

async function submit(job: VideoJob): Promise<void> {
  const settings = job.settings as unknown as ClipSettings;
  let request: FalRequest;
  try {
    const { endpoint, input } = await providerRequest(job, settings);
    request = await falSubmit(endpoint, input, { maxAttempts: 1, expiresInSec: PROVIDER_FILES_SEC });
  } catch (e) {
    (e instanceof UserFacingError ? logger.warn : logger.error)("video-studio", `submitting job ${job.id} failed`, e as Error);
    const broke = isBalanceOut(e);
    if (broke) await pauseForBalance();
    await failAndTell(job, ["submitting"], rawErrorText(e), userMessage(e, FAILED_MESSAGE), { again: !broke && !(e instanceof UserFacingError) });
    return;
  }
  const { statusUrl, responseUrl, cancelUrl } = request;
  const { count } = await prisma.videoJob.updateMany({
    where: { id: job.id, status: "submitting" },
    data: { status: "submitted", submittedAt: new Date(), claimedAt: null, falEndpoint: request.endpoint, falRequestId: request.requestId, falUrls: { statusUrl, responseUrl, cancelUrl } },
  });
  // The sweep had already given up on it: don't leave a paid job running.
  if (count === 0) await falCancel(request);
}

async function providerRequest(job: VideoJob, settings: ClipSettings) {
  if (job.kind === "finish") {
    const { getVideoModel } = await import("@/lib/models/videoModels");
    const finish = getVideoModel(job.modelId)?.draftFinish;
    if (!finish || !job.draftId) throw new Error(`job ${job.id} has no draft to finish`);
    return { endpoint: finish.endpoint, input: { draft_id: job.draftId } };
  }
  const [startUrl, endUrl] = await Promise.all([settings.startAssetId ? imageUrl(job.userId, settings.startAssetId) : previousFrame(job), imageUrl(job.userId, settings.endAssetId)]);
  return buildProviderRequest(settings, { startUrl, endUrl });
}

function falRequestOf(job: VideoJob): FalRequest | null {
  const urls = job.falUrls as { statusUrl: string; responseUrl: string; cancelUrl: string } | null;
  return urls && job.falRequestId && job.falEndpoint ? { endpoint: job.falEndpoint, requestId: job.falRequestId, ...urls } : null;
}

/** Push one job along by one look at the provider. Called by polls and the sweep. Never throws. */
export async function advance(job: VideoJob, now = Date.now()): Promise<void> {
  try {
    if (job.status === "submitted") await checkProvider(job, now);
    else if (job.status === "saving" && job.claimedAt && now - job.claimedAt.getTime() > SAVE_LEASE_MS) await retrySave(job);
    else if ((job.status === "submitting" && job.claimedAt && now - job.claimedAt.getTime() > STUCK_MS)
      || (job.status === "reserved" && now - job.createdAt.getTime() > STUCK_MS)) {
      await failAndTell(job, [job.status], `stuck_${job.status}`, FAILED_MESSAGE, { again: false });
    }
  } catch (e) {
    logger.error("video-studio", `advancing job ${job.id} failed`, e);
  }
}

async function checkProvider(job: VideoJob, now: number): Promise<void> {
  const request = falRequestOf(job);
  const age = now - (job.submittedAt ?? job.createdAt).getTime();
  const check = request ? await falCheck(request) : ({ state: "failed", error: "no provider request saved" } as const);

  if (check.state === "done") {
    let url: string;
    try { url = extractResultUrl(check.result, VIDEO_RESULT_PATH); } catch (e) {
      await failAndTell(job, ["submitted"], rawErrorText(e), FAILED_MESSAGE);
      return;
    }
    const { draft_id, draft_expires_at } = check.result as { draft_id?: unknown; draft_expires_at?: unknown };
    const { count } = await prisma.videoJob.updateMany({
      where: { id: job.id, status: "submitted" },
      data: {
        status: "saving", resultUrl: url, claimedAt: new Date(), attempts: 1,
        ...(job.kind !== "finish" && typeof draft_id === "string" ? { draftId: draft_id, draftExpiresAt: typeof draft_expires_at === "number" ? new Date(draft_expires_at) : null } : {}),
      },
    });
    if (count) await enqueueSave(job, 1);
    return;
  }
  if (check.state === "failed") {
    logger.warn("video-studio", `provider failed job ${job.id}`, { error: check.error, status: "status" in check ? check.status : undefined });
    await failAndTell(job, ["submitted"], check.error, "status" in check && check.status === 422 ? REFUSED_MESSAGE : FAILED_MESSAGE, { again: !("status" in check && check.status === 422) });
    return;
  }
  if (age > PROVIDER_TIMEOUT_MS) {
    if (request) await falCancel(request);
    await failAndTell(job, ["submitted"], "provider_timeout", TIMEOUT_MESSAGE);
  }
}

async function enqueueSave(job: VideoJob, attempt: number): Promise<void> {
  const { getVideoFinishQueue } = await import("@/lib/video-studio/finish");
  // A lost enqueue is recovered when the lease runs out.
  await getVideoFinishQueue().enqueue(`${job.id}-${attempt}`, { projectId: job.id, jobId: job.id, attempt });
}

async function retrySave(job: VideoJob): Promise<void> {
  if (job.attempts >= MAX_SAVES) {
    await failAndTell(job, ["saving"], "save_failed", FAILED_MESSAGE, { where: { attempts: job.attempts } });
    return;
  }
  const attempt = job.attempts + 1;
  const { count } = await prisma.videoJob.updateMany({ where: { id: job.id, status: "saving", attempts: job.attempts }, data: { attempts: attempt, claimedAt: new Date() } });
  if (count) await enqueueSave(job, attempt);
}

export type CancelResult = { ok: true } | { ok: false; reason: "not_found" | "too_late" | "limit" };

/** Cancel a clip and refund it. Free while waiting; a running one counts against the daily allowance. */
export async function cancelClip(userId: string, jobId: string): Promise<CancelResult> {
  const job = await prisma.videoJob.findFirst({ where: { id: jobId, userId } });
  if (!job) return { ok: false, reason: "not_found" };
  const message = "Cancelled. Your credits are back.";
  if (await settle(job.id, ["queued"], "cancelled", "cancelled", message)) return { ok: true };
  if (job.status !== "submitted") return { ok: false, reason: "too_late" };

  const request = falRequestOf(job);
  const check = request ? await falCheck(request) : null;
  if (check?.state === "done") return { ok: false, reason: "too_late" };
  const running = check?.state !== "waiting";
  if (running) {
    const used = await prisma.videoJob.count({ where: { userId, cancelledWhileRunning: true, finishedAt: { gte: startOfUtcDay() } } });
    if (used >= STARTED_CANCELS_PER_DAY) return { ok: false, reason: "limit" };
  }
  if (!(await settle(job.id, ["submitted"], "cancelled", "cancelled", message, { cancelledWhileRunning: running }))) return { ok: false, reason: "too_late" };
  if (request) await falCancel(request);
  void startQueued(userId);
  return { ok: true };
}

const SWEEP_BATCH = 50;

/** The one-minute sweep: what finishes a clip after its maker leaves the page. */
export async function sweepVideoJobs(now = new Date()): Promise<{ checked: number; refunded: number; started: number }> {
  const active = await prisma.videoJob.findMany({ where: { status: { in: ["reserved", "submitting", "submitted", "saving"] } }, orderBy: { createdAt: "asc" }, take: SWEEP_BATCH * 4 });
  for (let i = 0; i < active.length; i += 10) await Promise.all(active.slice(i, i + 10).map((j) => advance(j, now.getTime())));

  const owed = await prisma.videoJob.findMany({ where: { status: { in: REFUNDABLE }, refundedAt: null }, take: SWEEP_BATCH, select: { id: true } });
  for (const { id } of owed) await refundSettled(id);

  const waiting = await prisma.videoJob.findMany({ where: { status: "queued" }, distinct: ["userId"], select: { userId: true }, take: SWEEP_BATCH });
  for (const { userId } of waiting) await startQueued(userId);
  return { checked: active.length, refunded: owed.length, started: waiting.length };
}
