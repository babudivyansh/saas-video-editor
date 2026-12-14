// "Download my data" — a background job (same createRenderQueue pattern as
// every other queue in this codebase) that bundles a user's own data into a
// single JSON file and uploads it to S3 for a signed-URL download.
//
// Scope, stated plainly: this exports structured DATA (profile fields,
// project/clip/asset METADATA, purchase history, login history) plus signed
// URLs to the user's existing media — it does not re-host copies of every
// video file into the export. Re-bundling potentially many GB of video
// (synchronously or as a job) is a real cost/scale problem standard
// "download your data" features don't attempt either; the signed URLs are
// already a complete, working path to the actual files.
//
// Deliberately NOT wrapped in a zip: a single JSON file has nothing for
// lib/zip-writer.ts's store-only format to usefully bundle or compress —
// unlike the Assets bulk-download job, there's no multi-file archive to build.

import os from "os";
import path from "path";
import fs from "fs";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { createRenderQueue } from "@/lib/render-queue";
import { uploadFileToS3, getAssetReadUrl } from "@/utils/s3-upload";
import { sendAccountExportReadyEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import { greetingName } from "@/lib/display-name";
import { toByteCount } from "@/lib/asset-serialize";

const EXPORT_URL_TTL_SEC = 24 * 3600;
const LOGIN_HISTORY_LIMIT = 100;

export interface AccountExportPayload {
  // createRenderQueue<T extends { projectId: string }> progress-tracking key
  // — this queue tracks by the export job's own id, not a real Project.
  projectId: string;
  jobId: string;
  userId: string;
  /** False for an admin-requested export: the user isn't emailed a link to
   * something they didn't ask for. Absent = true (the user's own request). */
  notifyUser?: boolean;
}

function statusKey(jobId: string) {
  return `accountexport:${jobId}`;
}

export async function accountExportJob(payload: AccountExportPayload): Promise<void> {
  const { jobId, userId } = payload;

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error(`User ${userId} not found`);

    const [projects, assets, purchases, loginEvents, activityEvents, notificationPreference, socialAccounts, competitorProfiles, socialGoals, clipCollections, assistantMessages, assistantActions] = await Promise.all([
      prisma.project.findMany({
        where: { userId },
        include: { clips: { select: { id: true, title: true, startSec: true, endSec: true, status: true, videoUrl: true, createdAt: true } } },
      }),
      prisma.asset.findMany({ where: { userId }, select: { id: true, name: true, kind: true, size: true, s3Key: true, createdAt: true } }),
      prisma.purchase.findMany({ where: { userId } }),
      prisma.loginEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: LOGIN_HISTORY_LIMIT }),
      prisma.userEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { type: true, meta: true, createdAt: true } }),
      prisma.notificationPreference.findUnique({ where: { userId } }),
      // Never accessTokenEnc/refreshTokenEnc — same treatment assets already
      // gets for s3Key below. Everything else here is metadata, not secrets.
      prisma.socialAccount.findMany({
        where: { userId },
        select: {
          id: true, provider: true, providerAccountId: true, username: true, displayName: true,
          avatarUrl: true, tokenExpiresAt: true, scopes: true, status: true, followers: true,
          lastSyncedAt: true, lastSyncStatus: true, lastSyncError: true, timezone: true,
          healthScore: true, healthScoreAt: true, createdAt: true, updatedAt: true,
        },
      }),
      prisma.competitorProfile.findMany({ where: { userId } }), // no OAuth tokens on this model — public-data only
      prisma.socialGoal.findMany({ where: { userId } }),
      prisma.clipCollection.findMany({
        where: { userId },
        select: { id: true, name: true, createdAt: true, items: { select: { clipId: true, addedAt: true } } },
      }),
      prisma.assistantMessage.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { role: true, text: true, createdAt: true } }),
      prisma.assistantAction.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { title: true, status: true, items: true, createdAt: true, finishedAt: true, undoneAt: true } }),
    ]);

    const assetsWithUrls = await Promise.all(
      assets.map(async (a) => ({ ...a, size: toByteCount(a.size), url: await getAssetReadUrl(a.s3Key).catch(() => null) })),
    );

    // These four are keyed by accountId/competitorId (FKs), not userId
    // directly, so they need the ids from the first batch before they can be
    // queried. SocialDailyMetric is bounded to the last 12 months — unlike
    // every other domain here, it's high-volume by design (~365 rows/account/
    // year), so an unbounded findMany would scale very differently.
    const accountIds = socialAccounts.map((a) => a.id);
    const competitorIds = competitorProfiles.map((c) => c.id);
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setFullYear(twelveMonthsAgo.getFullYear() - 1);

    const [socialAccountSnapshots, socialDailyMetrics, socialPosts, socialAudienceSnapshots, aiInsights, competitorSnapshots] = await Promise.all([
      accountIds.length ? prisma.socialAccountSnapshot.findMany({ where: { accountId: { in: accountIds } } }) : [],
      accountIds.length ? prisma.socialDailyMetric.findMany({ where: { accountId: { in: accountIds }, date: { gte: twelveMonthsAgo } } }) : [],
      accountIds.length ? prisma.socialPost.findMany({ where: { accountId: { in: accountIds } } }) : [],
      accountIds.length ? prisma.socialAudienceSnapshot.findMany({ where: { accountId: { in: accountIds } } }) : [],
      accountIds.length ? prisma.aiInsight.findMany({ where: { accountId: { in: accountIds } } }) : [],
      competitorIds.length ? prisma.competitorSnapshot.findMany({ where: { competitorId: { in: competitorIds } } }) : [],
    ]);

    const bundle = {
      exportedAt: new Date().toISOString(),
      profile: {
        id: user.id, email: user.email, name: user.name, gender: user.gender, intendedUse: user.intendedUse, createdAt: user.createdAt,
        emailVerifiedAt: user.emailVerifiedAt, credits: user.credits,
      },
      projects: projects.map(({ ...p }) => p),
      clipCollections,
      assets: assetsWithUrls.map(({ s3Key, ...a }) => { void s3Key; return a; }), // internal key excluded, url is the useful field
      purchases,
      loginHistory: loginEvents,
      // Signup and download records (lib/user-events.ts).
      activity: activityEvents,
      notificationPreferences: notificationPreference,
      // The chat as it stands, and everything it did or asked to do.
      clipiroAi: { messages: assistantMessages, actions: assistantActions },
      social: {
        accounts: socialAccounts,
        accountSnapshots: socialAccountSnapshots,
        dailyMetrics: socialDailyMetrics, // last 12 months only — see note above
        posts: socialPosts,
        audienceSnapshots: socialAudienceSnapshots,
        aiInsights,
        goals: socialGoals,
        competitors: competitorProfiles,
        competitorSnapshots,
      },
    };

    const tmpDir = path.join(os.tmpdir(), `account-export-${jobId}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const filePath = path.join(tmpDir, "account-data.json");
    fs.writeFileSync(filePath, JSON.stringify(bundle, null, 2));

    const key = `exports/${userId}/${jobId}.json`;
    await uploadFileToS3(filePath, key, "application/json");
    fs.rmSync(tmpDir, { recursive: true, force: true });

    const url = await getAssetReadUrl(key, EXPORT_URL_TTL_SEC);
    await redis.set(statusKey(jobId), JSON.stringify({ status: "ready", url, userId }), "EX", EXPORT_URL_TTL_SEC);

    if (payload.notifyUser !== false) {
      sendAccountExportReadyEmail(user.email, greetingName(user.name), url)
        .catch((e) => logger.error("account-export", "ready email failed", e));
    }
  } catch (e) {
    logger.error("account-export", `export job ${jobId} failed`, e);
    await redis.set(statusKey(jobId), JSON.stringify({ status: "failed", error: "Failed to build your data export.", userId }), "EX", EXPORT_URL_TTL_SEC).catch(() => {});
    throw e;
  }
}

export interface AccountExportStatus {
  status: "queued" | "ready" | "failed";
  url?: string;
  error?: string;
  /** Set on "ready"/"failed" records so the status route can enforce that
   * only the user who enqueued this export can read it — the jobId being an
   * unguessable UUID is not, on its own, an authorization check. */
  userId?: string;
}

export async function getAccountExportStatus(jobId: string): Promise<AccountExportStatus> {
  const raw = await redis.get(statusKey(jobId));
  if (!raw) return { status: "queued" };
  return JSON.parse(raw) as AccountExportStatus;
}

const accountExportQueue = createRenderQueue<AccountExportPayload>("account-export", accountExportJob);

export function enqueueAccountExport(userId: string, opts: { notifyUser?: boolean } = {}): string {
  const jobId = randomUUID();
  accountExportQueue.enqueue(jobId, { projectId: jobId, jobId, userId, notifyUser: opts.notifyUser ?? true });
  return jobId;
}
