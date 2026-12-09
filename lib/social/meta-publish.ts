// Posting a video to Instagram (as a Reel) or a Facebook Page, through the
// Graph API. Used by lib/social/publish.ts when META_PUBLISH_ENABLED is on.
//
// Both take the video by URL (a short-lived presigned S3 link), so nothing is
// streamed through this server:
//  - Instagram: create a REELS container from video_url, wait until Meta has
//    processed it (status_code FINISHED), then media_publish it.
//  - Facebook: POST /{page-id}/videos with file_url; Meta fetches and
//    publishes it.
//
// Needs the instagram_content_publish / pages_manage_posts scopes, which Meta
// grants only after App Review. A token without them gets error 10 or 200, so
// the post asks the person to reconnect (NeedsReauthError) rather than failing
// with a confusing API message.

import { NeedsReauthError } from "./google";
import { FETCH_TIMEOUT } from "@/lib/fetch-timeout";

const GRAPH = "https://graph.facebook.com/v22.0";

/** Scopes each provider needs to post (on top of the read scopes in meta.ts). */
export const META_PUBLISH_SCOPES = { instagram: "instagram_content_publish", facebook: "pages_manage_posts" } as const;

export { metaPublishEnabled } from "./auto-post";

/**
 * Meta refused for a limit that lifts on its own (Instagram's posts-per-day
 * cap, or the app being rate-limited): the post should wait and go later.
 */
export class MetaPostLimitError extends Error {
  constructor(readonly provider: "instagram" | "facebook", readonly reason: string) {
    super(`meta post refused: ${reason}`);
    this.name = "MetaPostLimitError";
  }
}

export class MetaPublishError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number) {
    super(message);
    this.name = "MetaPublishError";
  }
}

interface GraphError {
  error?: { message?: string; code?: number; error_subcode?: number; type?: string };
}

/** Rate limits (4, 17, 32, 613) and Instagram's publishing limit (9 / 2207042). */
const LIMIT_CODES = new Set([4, 17, 32, 613]);
const isLimit = (code?: number, sub?: number) => (code !== undefined && LIMIT_CODES.has(code)) || code === 9 || sub === 2207042;
/** Token dead (190) or a scope missing (10, 200-299). */
const isAuth = (code?: number) => code === 190 || code === 10 || (code !== undefined && code >= 200 && code < 300);

const NAME = { instagram: "Instagram", facebook: "Facebook" } as const;

async function graph<T>(provider: "instagram" | "facebook", path: string, token: string, init?: { method?: "GET" | "POST"; params?: Record<string, string> }): Promise<T> {
  const params = new URLSearchParams({ ...init?.params, access_token: token });
  const method = init?.method ?? "GET";
  const url = method === "GET" ? `${GRAPH}/${path}?${params}` : `${GRAPH}/${path}`;
  const res = await fetch(url, {
    method,
    ...(method === "POST" ? { body: params, headers: { "Content-Type": "application/x-www-form-urlencoded" } } : {}),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.api),
  });
  const json = (await res.json().catch(() => ({}))) as T & GraphError;
  if (!res.ok || json.error) {
    const { code, error_subcode: sub, message } = json.error ?? {};
    if (isLimit(code, sub)) throw new MetaPostLimitError(provider, message ?? `limit ${code}`);
    if (isAuth(code)) throw new NeedsReauthError(`Reconnect your ${NAME[provider]} account to allow posting.`);
    throw new MetaPublishError(`${provider} ${path.split("/").pop()} failed: ${res.status} ${message ?? ""}`.trim(), res.status, code);
  }
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface MetaPostInput {
  /** IG user id or Page id (SocialAccount.providerAccountId). */
  accountId: string;
  /** The Page token stored for the account (IG accounts use their Page's token). */
  token: string;
  videoUrl: string;
  caption: string;
  title: string;
}

export interface PollOptions {
  /** How often to ask Instagram whether it has processed the video. */
  intervalMs?: number;
  /** Give up after this long. */
  timeoutMs?: number;
}

/** Posts a Reel to an Instagram professional account. */
export async function publishInstagramReel(input: MetaPostInput, poll: PollOptions = {}): Promise<{ videoId: string; permalink: string }> {
  const { intervalMs = 5_000, timeoutMs = 5 * 60_000 } = poll;
  const container = await graph<{ id: string }>("instagram", `${input.accountId}/media`, input.token, {
    method: "POST",
    params: { media_type: "REELS", video_url: input.videoUrl, caption: input.caption, share_to_feed: "true" },
  });

  const until = Date.now() + timeoutMs;
  for (;;) {
    const s = await graph<{ status_code?: string; status?: string }>("instagram", container.id, input.token, { params: { fields: "status_code,status" } });
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      throw new MetaPublishError(`instagram could not process the video: ${s.status ?? s.status_code}`, 422);
    }
    if (Date.now() >= until) throw new MetaPublishError("instagram took too long to process the video", 504);
    await sleep(intervalMs);
  }

  const media = await graph<{ id: string }>("instagram", `${input.accountId}/media_publish`, input.token, {
    method: "POST",
    params: { creation_id: container.id },
  });
  const info = await graph<{ permalink?: string }>("instagram", media.id, input.token, { params: { fields: "permalink" } }).catch(() => ({ permalink: undefined }));
  return { videoId: media.id, permalink: info.permalink ?? "https://www.instagram.com/" };
}

/** Posts a video to a Facebook Page. */
export async function publishFacebookVideo(input: MetaPostInput): Promise<{ videoId: string; permalink: string }> {
  const video = await graph<{ id: string }>("facebook", `${input.accountId}/videos`, input.token, {
    method: "POST",
    params: { file_url: input.videoUrl, description: input.caption, title: input.title, published: "true" },
  });
  return { videoId: video.id, permalink: `https://www.facebook.com/${encodeURIComponent(input.accountId)}/videos/${encodeURIComponent(video.id)}` };
}
