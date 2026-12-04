import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createPostsRequest } from "@clipiro/shared";
import { getAuthUser, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { logger } from "@/lib/logger";
import { createPosts, PostError } from "@/lib/mobile/posts";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { ensurePostAsset, PostAssetError } from "@/lib/auto-edit/publish";

// POST /api/auto-edit/post { projectId, accountIds, title?, caption, hashtags, privacy?, when }
//
// Post or schedule a finished Auto Edit to connected social accounts (PRD
// Phase 4). The video becomes a library asset (once per render) and goes
// through Social Tracker's createPosts: YouTube publishes by itself, Instagram
// and Facebook become "your turn" posts, exactly as in the Social composer.

const bodySchema = createPostsRequest.omit({ source: true }).extend({ projectId: z.string().min(1) });

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const { projectId, ...post } = parsed.data;

  try {
    const assetId = await ensurePostAsset(auth.userId, projectId);
    const result = await createPosts(auth.userId, {
      ...post,
      source: { assetId },
      caption: post.caption ?? "",
      hashtags: post.hashtags ?? [],
      privacy: post.privacy ?? "public",
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof PostError || e instanceof PostAssetError) {
      return NextResponse.json({ error: e.message, ...(e instanceof PostError && e.code ? { code: e.code } : {}) }, { status: e.status });
    }
    logger.error("auto-edit", `posting ${projectId} failed`, e);
    return NextResponse.json({ error: "Couldn't post this video right now. Please try again." }, { status: 500 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-edit:post" });
