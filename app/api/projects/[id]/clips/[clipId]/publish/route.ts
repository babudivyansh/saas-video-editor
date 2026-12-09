import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveProviderPostId } from "@/lib/autoclip-publish";
import { NeedsReauthError } from "@/lib/social/google";
import { MetaPostLimitError } from "@/lib/social/meta-publish";
import { AUTO_PUBLISH_PROVIDERS, metaLimitReason, POST_INCLUDE, uploadPost } from "@/lib/social/publish";
import { logger } from "@/lib/logger";
import { withRateLimit } from "@/lib/with-rate-limit";

const bodySchema = z.object({
  socialAccountId: z.string().min(1, "socialAccountId required"),
  // Stored and later shown as a link, so only a real web URL.
  permalink: z.string().url().max(500).refine((u) => u.startsWith("https://") || u.startsWith("http://"), "permalink must be an http(s) link").optional(),
  scheduledFor: z.string().max(64).optional(),
});

/** How long a "publishing" claim blocks a repeat before it's presumed dead. */
const PUBLISH_CLAIM_MS = 15 * 60 * 1000;

// AUTO_PUBLISH_PROVIDERS (lib/social/publish.ts): providers this app can push a
// rendered clip to directly, as opposed to the manual-permalink flow.
// Instagram/Facebook aren't there: this codebase's Meta OAuth only requests
// read/insights scopes (lib/social/meta.ts) — publishing there needs both a new
// write scope grant AND a completed Meta app review, so it's unbuilt, not just
// disabled.

// GET /api/projects/[id]/clips/[clipId]/publish
// Returns the user's connected social accounts (publish targets) and any
// existing publish links for this clip.
async function handleGET(req: NextRequest, { params }: { params: Promise<{ id: string; clipId: string }> }) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: projectId, clipId } = await params;

  const project = await prisma.project.findFirst({ where: { id: projectId, userId: auth.userId } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // The clip must belong to *this* project. Without this check, owning any
  // project at all is enough to read another tenant's publish links, post ids
  // and metrics by passing their clipId. The POST below already scopes it.
  const clip = await prisma.clip.findFirst({ where: { id: clipId, projectId }, select: { id: true } });
  if (!clip) return NextResponse.json({ error: "Clip not found" }, { status: 404 });

  const [accounts, publishes] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { userId: auth.userId, status: "active" },
      select: { id: true, provider: true, username: true, displayName: true, avatarUrl: true },
    }),
    prisma.clipPublish.findMany({
      where: { clipId },
      include: { socialAccount: { select: { provider: true, username: true, displayName: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return NextResponse.json({ accounts: accounts.map((a) => ({ ...a, autoPost: AUTO_PUBLISH_PROVIDERS.has(a.provider) })), publishes });
}

// POST /api/projects/[id]/clips/[clipId]/publish { socialAccountId, permalink? }
//
// Two modes:
//  - An auto-publish provider (YouTube; Instagram/Facebook once
//    META_PUBLISH_ENABLED is on) + no permalink given: actually uploads the rendered clip via
//    the platform's API (P2.5 for YouTube). Requires the connected account
//    to have granted the relevant publish scope — accounts connected before
//    that scope existed get a clear "reconnect" error rather than a
//    confusing API failure.
//  - Everything else (Instagram/Facebook, or an explicit permalink): the
//    manual-link flow — actually pushing to Meta platforms needs both a new
//    OAuth write scope this codebase doesn't request yet AND a completed
//    Meta app review (see lib/autoclip-publish.ts and AUTO_PUBLISH_PROVIDERS
//    above) — user posts manually, links the permalink here so the existing
//    Social Tracker sync can pull real metrics back.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; clipId: string }> }) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: projectId, clipId } = await params;

  const project = await prisma.project.findFirst({ where: { id: projectId, userId: auth.userId } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const clip = await prisma.clip.findFirst({ where: { id: clipId, projectId } });
  if (!clip) return NextResponse.json({ error: "Clip not found" }, { status: 404 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const body = parsed.data;

  const account = await prisma.socialAccount.findFirst({ where: { id: body.socialAccountId, userId: auth.userId } });
  if (!account) return NextResponse.json({ error: "Social account not found" }, { status: 404 });

  // A future scheduledFor means "not now": the row is created pending and the
  // clip-publish cron picks it up when its time comes. Without this check a
  // scheduled upload would fire immediately and the schedule would be
  // decorative — which is what the field was before anything read it.
  const scheduledAt = body.scheduledFor ? new Date(body.scheduledFor) : null;
  const isFutureSchedule = scheduledAt !== null && !Number.isNaN(scheduledAt.getTime()) && scheduledAt.getTime() > Date.now();

  const autoPublish = AUTO_PUBLISH_PROVIDERS.has(account.provider) && !body.permalink && !isFutureSchedule;

  if (autoPublish) {
    if (clip.status !== "ready" || !clip.videoUrl) {
      return NextResponse.json({ error: "Clip must finish rendering before it can be published" }, { status: 409 });
    }

    // Claim before uploading. A double-click (or a retry while the first
    // upload was still running) used to upload the clip to YouTube twice —
    // two public videos, one of them a duplicate the user has to find and
    // delete. The claim is a "publishing" row created under a lock on the
    // clip, so two requests can't both see "none in flight".
    const claim = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Clip" WHERE id = ${clipId} FOR UPDATE`;
      const inFlight = await tx.clipPublish.findFirst({
        where: {
          clipId, socialAccountId: account.id, status: "publishing",
          createdAt: { gt: new Date(Date.now() - PUBLISH_CLAIM_MS) },
        },
        select: { id: true },
      });
      if (inFlight) return null;
      // Unlisted: the web's "publish now" has always been the safe default; the
      // creator changes visibility on YouTube afterwards.
      return tx.clipPublish.create({
        data: { userId: auth.userId, clipId, socialAccountId: account.id, status: "publishing", privacy: "unlisted" },
        include: POST_INCLUDE,
      });
    });
    if (!claim) {
      return NextResponse.json({ error: "This clip is already being uploaded to that account." }, { status: 409 });
    }

    try {
      // Streamed from storage to YouTube (lib/social/publish.ts); the title is
      // the clip's and the description the fixed line, as before.
      const result = await uploadPost(claim);
      const publish = await prisma.clipPublish.update({
        where: { id: claim.id },
        data: {
          permalink: result.permalink, providerPostId: result.videoId,
          status: "linked", publishedAt: new Date(),
        },
      });
      return NextResponse.json({ publish }, { status: 201 });
    } catch (err) {
      // Nothing was posted — release the claim so the user can try again.
      await prisma.clipPublish.delete({ where: { id: claim.id } }).catch(() => {});
      if (err instanceof NeedsReauthError) {
        await prisma.socialAccount.update({ where: { id: account.id }, data: { status: "needs_reauth" } });
        return NextResponse.json({ error: err.message, needsReauth: true }, { status: 409 });
      }
      if (err instanceof MetaPostLimitError) {
        return NextResponse.json({ error: metaLimitReason(err.provider) }, { status: 429 });
      }
      logger.error("autoclip-publish", `${account.provider} upload failed for clip ${clipId}`, err);
      return NextResponse.json({ error: `Upload to ${account.provider} failed. Please try again.` }, { status: 502 });
    }
  }

  const providerPostId = body.permalink ? await resolveProviderPostId(account, body.permalink) : null;

  const publish = await prisma.clipPublish.create({
    data: {
      userId: auth.userId,
      clipId,
      socialAccountId: account.id,
      permalink: body.permalink ?? null,
      providerPostId,
      status: body.permalink ? "linked" : "pending",
      publishedAt: body.permalink ? new Date() : null,
      scheduledFor: isFutureSchedule ? scheduledAt : null,
      // A scheduled web post has always gone out public (lib/clip-scheduler.ts).
      privacy: isFutureSchedule ? "public" : "unlisted",
    },
  });

  return NextResponse.json({ publish }, { status: 201 });
}

export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "auto-clip:publish:list" });
export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-clip:publish" });
