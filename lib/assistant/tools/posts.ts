import { SchemaType } from "@google/generative-ai";
import { POST_MAX_DAYS, POST_MIN_LEAD_MIN, POST_PRIVACY, POST_STATUSES, parseHashtags, type AssistantActionItem, type SocialPost } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { autoPosts } from "@/lib/social/auto-post";
import { str } from "./args";
import { localNow, zonedToUtc } from "./time";
import type { ActionOutcome, ActionPayload, ActTool, ReadTool, Tool, ToolContext } from "./types";

// Posting from the chat (PRD Sprint 5): the calendar, and posting, scheduling,
// changing, retrying and cancelling posts. Every change goes through the same
// service the Social Tracker and the app use (lib/mobile/posts.ts), so the
// paid-plan check, the daily limit, reconnect checks and the Instagram /
// Facebook "post it yourself" route are the same everywhere.
//
// That service and lib/social/publish.ts are loaded only when a tool runs:
// they bring the post queue, and importing it starts its worker.

const WEB = ["web"] as const;
const MIN = 60_000;
const DAY = 86_400_000;
const POSTS_PAGE = "/dashboard/social-tracker/posts";
const PROVIDERS = ["youtube", "instagram", "facebook"] as const;
const PROVIDER_NAME: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };
const providerName = (p: string) => PROVIDER_NAME[p] ?? p;
const service = () => import("@/lib/mobile/posts");
const publish = () => import("@/lib/social/publish");

/** When people generally watch, by platform: the hour used for "best" when an account has no audience data. */
const GENERAL_HOUR: Record<string, number> = { youtube: 18, instagram: 19, facebook: 13 };

/** The i-th "best time" for a platform: its best hour, on day i+1 from today, so several posts spread over the days ahead. */
function bestTime(provider: string, i: number, tz: string, now: Date): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value]));
  const day = new Date(Date.UTC(+p.year!, +p.month! - 1, +p.day! + 1 + i, GENERAL_HOUR[provider] ?? 18, 0));
  return zonedToUtc(day.toISOString().slice(0, 16), tz)!;
}

// ── Reading ──────────────────────────────────────────────────────────────────

const accountName = (a: { provider: string; displayName: string | null; username: string | null }) => a.displayName ?? a.username ?? providerName(a.provider);
const accountsOf = (userId: string) =>
  prisma.socialAccount.findMany({ where: { userId, provider: { in: [...PROVIDERS] } }, orderBy: { createdAt: "asc" }, select: { id: true, provider: true, displayName: true, username: true, status: true } });

function postCard(posts: SocialPost[]) {
  return {
    type: "posts" as const,
    items: posts.map((p) => ({ id: p.id, title: p.title, provider: p.account.provider, account: p.account.name, status: p.status, at: p.publishedAt ?? p.scheduledAt, thumbnailUrl: p.thumbnailUrl, permalink: p.permalink })),
  };
}

const listPostsTool: ReadTool = {
  level: "read",
  clients: WEB,
  status: "Looking at your posts…",
  declaration: {
    name: "list_posts",
    description:
      "Their connected social accounts and their posts: scheduled, posting, posted, failed, missed, or waiting for them to post themselves (Instagram and Facebook). Use it before changing a post, and to answer what's going out when.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        status: { type: SchemaType.STRING, format: "enum", enum: [...POST_STATUSES], description: "Only posts in this state." },
        days: { type: SchemaType.INTEGER, description: "How many days ahead to look, 1 to 90. Default 14. Past posts from the last 14 days are always included." },
      },
    },
  },
  run: async (ctx, args) => {
    const accounts = await accountsOf(ctx.userId);
    const status = (POST_STATUSES as readonly string[]).includes(args.status as string) ? (args.status as string) : null;
    const days = Math.min(90, Math.max(1, Number(args.days) || 14));
    const { listPosts } = await service();
    const { posts } = await listPosts(ctx.userId, { from: new Date(ctx.now.getTime() - 14 * DAY).toISOString(), to: new Date(ctx.now.getTime() + days * DAY).toISOString(), status, limit: 30 });
    return {
      ...(posts.length ? { card: postCard(posts) } : {}),
      result: {
        accounts: accounts.map((a) => ({ id: a.id, platform: a.provider, name: accountName(a), connected: a.status === "active", postsByItself: autoPosts(a.provider) })),
        posts: posts.map((p) => ({ id: p.id, title: p.title, platform: p.account.provider, account: p.account.name, status: p.status, at: p.scheduledAt ? localNow(new Date(p.scheduledAt), ctx.tz) : null, caption: p.caption.slice(0, 120), canChange: p.editable })),
        ...(accounts.length ? {} : { note: "No accounts are connected. Offer connect_account." }),
      },
    };
  },
};

const connectTool: ReadTool = {
  level: "read",
  clients: WEB,
  status: "Getting the connect button ready…",
  declaration: {
    name: "connect_account",
    description: "A button to connect or reconnect YouTube, Instagram or Facebook. They sign in with the platform themselves and come back to this chat. Never ask for their password.",
    parameters: { type: SchemaType.OBJECT, properties: { platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS] } }, required: ["platform"] },
  },
  run: async (_ctx, args) => {
    const platform = (PROVIDERS as readonly string[]).includes(args.platform as string) ? (args.platform as string) : "youtube";
    // The platforms this server can connect to right now, as the Social Tracker offers them.
    const { availableProviders } = await import("@/lib/social/providers");
    if (!(availableProviders() as string[]).includes(platform)) return { result: { error: `Connecting ${providerName(platform)} isn't available yet. Say so; don't offer a button.` } };
    return {
      card: { type: "links", items: [{ kind: "connect", label: `Connect ${providerName(platform)}`, detail: "Sign in with them, then you're back here", href: `/api/social/connect/${platform}?back=assistant` }] },
      result: { shown: true, note: "They press the button and sign in themselves. Nothing is connected until they do." },
    };
  },
};

// ── Posting ──────────────────────────────────────────────────────────────────

/** One post, as it is stored on the card until the press. */
interface Planned {
  /** The card row's id. */
  key: string;
  clipId?: string;
  assetId?: string;
  accountId: string;
  /** ISO, or "now". */
  when: string;
  title?: string;
  caption: string;
  hashtags: string[];
  privacy: (typeof POST_PRIVACY)[number];
}
const plannedOf = (p: ActionPayload) => p.posts as unknown as Planned[];

const whenFact = (when: string): NonNullable<AssistantActionItem["facts"]>[number] => ({ key: "when", value: when });

/** Turns one asked-for time into an instant, or says what's wrong. */
function timeFor(asked: string, provider: string, i: number, ctx: ToolContext): string | { error: string } {
  if (!asked || asked === "now") return "now";
  const at = asked === "best" ? bestTime(provider, i, ctx.tz, ctx.now) : zonedToUtc(asked, ctx.tz);
  if (!at) return { error: 'Give times as "now", "best", or YYYY-MM-DDTHH:mm on their clock.' };
  if (at.getTime() < ctx.now.getTime() + POST_MIN_LEAD_MIN * MIN) return { error: `A scheduled time has to be at least ${POST_MIN_LEAD_MIN} minutes from now. Use "now" to post straight away.` };
  if (at.getTime() > ctx.now.getTime() + POST_MAX_DAYS * DAY) return { error: `A post can be scheduled at most ${POST_MAX_DAYS} days ahead.` };
  return at.toISOString();
}

const schedulePosts: ActTool = {
  level: "approve",
  clients: WEB,
  feature: "social-tracker",
  needsSubscription: true,
  status: "Planning the posts…",
  declaration: {
    name: "schedule_posts",
    description:
      'Post or schedule clips or Asset videos to their connected accounts: up to 10 posts in one call. Shows a card with every post; nothing is posted until they press the button. Write a caption for each unless they gave one. YouTube posts by itself; Instagram and Facebook may be theirs to post when the time comes, and the card says so. For "at good times" use when "best".',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        posts: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: {
              clipId: { type: SchemaType.STRING },
              assetId: { type: SchemaType.STRING, description: "Instead of clipId, for a video in Assets." },
              platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS], description: "Their connected account on it. Use accountId if they have two." },
              accountId: { type: SchemaType.STRING },
              when: { type: SchemaType.STRING, description: '"now", "best", or YYYY-MM-DDTHH:mm on their clock.' },
              title: { type: SchemaType.STRING, description: "YouTube title, under 100 characters." },
              caption: { type: SchemaType.STRING },
              hashtags: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
              privacy: { type: SchemaType.STRING, format: "enum", enum: [...POST_PRIVACY], description: "YouTube only. public unless they say." },
            },
          },
        },
      },
      required: ["posts"],
    },
  },

  prepare: async (ctx, args) => {
    const asked = (Array.isArray(args.posts) ? args.posts : []).slice(0, 11) as Record<string, unknown>[];
    if (!asked.length) return { error: "Say which clips to post, and where." };
    const accounts = await accountsOf(ctx.userId);
    if (!accounts.length) return { error: "No social account is connected. Call connect_account." };
    const perAccount = new Map<string, number>();
    const posts: Planned[] = [];
    for (const [n, a] of asked.entries()) {
      const id = str(a.accountId, 64);
      const platform = str(a.platform, 20);
      const choices = accounts.filter((x) => (id ? x.id === id : x.provider === platform));
      if (!choices.length) return { error: platform ? `No ${providerName(platform)} account is connected. Call connect_account.` : "Say which account each post goes to." };
      if (choices.length > 1) return { error: `There are two ${providerName(platform)} accounts: ${choices.map((x) => `${accountName(x)} (${x.id})`).join(", ")}. Ask which, then use accountId.` };
      const account = choices[0]!;
      if (account.status !== "active") return { error: `${providerName(account.provider)} needs reconnecting first. Call connect_account.` };
      const clipId = str(a.clipId, 64);
      const assetId = clipId ? "" : str(a.assetId, 64);
      if (!clipId && !assetId) return { error: "Each post needs a clipId or an assetId from another tool." };
      const i = perAccount.get(account.id) ?? 0;
      perAccount.set(account.id, i + 1);
      const when = timeFor(str(a.when, 40), account.provider, i, ctx);
      if (typeof when !== "string") return when;
      posts.push({
        key: `p${n}`,
        ...(clipId ? { clipId } : { assetId }),
        accountId: account.id,
        when,
        ...(str(a.title, 100) ? { title: str(a.title, 100) } : {}),
        caption: str(a.caption, 5000),
        hashtags: parseHashtags((Array.isArray(a.hashtags) ? a.hashtags : []).map(String).join(" ")).slice(0, 30),
        privacy: (POST_PRIVACY as readonly string[]).includes(a.privacy as string) ? (a.privacy as Planned["privacy"]) : "public",
      });
    }
    const { postsInLastDay, userDailyPostCap } = await publish();
    const cap = userDailyPostCap();
    if ((await postsInLastDay(ctx.userId)) + posts.length > cap) return { error: `That's more than the ${cap} posts a day Clipiro allows. Offer fewer, or the rest tomorrow.` };
    return { payload: { ids: posts.map((p) => p.key), posts: posts as unknown as ActionPayload["posts"] } };
  },

  describe: async (ctx, p) => {
    const posts = plannedOf(p).filter((x) => p.ids.includes(x.key));
    const [accounts, clips, assets] = await Promise.all([
      accountsOf(ctx.userId),
      prisma.clip.findMany({ where: { id: { in: posts.flatMap((x) => x.clipId ?? []) }, project: { userId: ctx.userId }, status: "ready" }, select: { id: true, index: true, title: true } }),
      prisma.asset.findMany({ where: { id: { in: posts.flatMap((x) => x.assetId ?? []) }, userId: ctx.userId, kind: "video", status: "ready" }, select: { id: true, name: true } }),
    ]);
    return {
      kind: "schedulePosts",
      title: `Post ${posts.length} video${posts.length === 1 ? "" : "s"}`,
      href: POSTS_PAGE,
      items: posts.flatMap((x) => {
        const account = accounts.find((a) => a.id === x.accountId && a.status === "active");
        const clip = clips.find((c) => c.id === x.clipId);
        const video = clip ? clip.title || `Clip ${clip.index + 1}` : assets.find((a) => a.id === x.assetId)?.name;
        if (!account || !video) return [];
        const manual = !autoPosts(account.provider);
        return [{
          id: x.key,
          label: video,
          detail: `${providerName(account.provider)} · ${accountName(account)}`,
          facts: [
            whenFact(x.when),
            ...(x.title ? [{ key: "title" as const, value: x.title }] : []),
            ...(x.caption ? [{ key: "caption" as const, value: x.caption.slice(0, 160) }] : []),
            ...(x.hashtags.length ? [{ key: "hashtags" as const, value: x.hashtags.join(" ") }] : []),
            ...(account.provider === "youtube" ? [{ key: "privacy" as const, value: x.privacy }] : []),
            ...(manual ? [{ key: "manual" as const, value: "" }] : []),
          ],
        }];
      }),
    };
  },

  perform: async (ctx, p) => {
    const { createPosts, PostError } = await service();
    const items: ActionOutcome["items"] = {};
    const made: string[] = [];
    for (const x of plannedOf(p).filter((y) => p.ids.includes(y.key))) {
      try {
        // A time that passed while the card waited goes out now rather than failing.
        const when = x.when !== "now" && new Date(x.when).getTime() < Date.now() + POST_MIN_LEAD_MIN * MIN ? "now" : x.when;
        const out = await createPosts(ctx.userId, {
          source: x.clipId ? { clipId: x.clipId } : { assetId: x.assetId! },
          accountIds: [x.accountId],
          ...(x.title ? { title: x.title } : {}),
          caption: x.caption,
          hashtags: x.hashtags,
          privacy: x.privacy,
          when,
        });
        made.push(`${x.key}=${out.posts[0]!.id}`);
        items[x.key] = { state: "done" };
      } catch (e) {
        if (!(e instanceof PostError)) throw e;
        items[x.key] = { state: "failed", note: "error", why: e.message };
      }
    }
    return { items, ...(made.length ? { jobId: made.join(",") } : {}), href: POSTS_PAGE };
  },

  // "done" on a row means its post was made; here it becomes how that post is doing.
  follow: async (userId, jobId, items) => {
    const byKey = new Map(jobId.split(",").map((kv) => kv.split("=") as [string, string]));
    const rows = await prisma.clipPublish.findMany({ where: { id: { in: [...byKey.values()] }, userId }, include: (await publish()).POST_INCLUDE });
    const { postStatus } = await service();
    let going = false;
    const now = items.map((i): AssistantActionItem => {
      const row = rows.find((r) => r.id === byKey.get(i.id));
      if (i.state !== "done") return i;
      if (!row) return { ...i, state: "failed", note: "gone" };
      const s = postStatus(row);
      if (s === "posting") {
        going = true;
        const { state: _s, ...waiting } = i;
        return waiting;
      }
      if (s === "failed" || s === "missed") return { ...i, state: "failed", note: "error", ...(row.failureReason ? { why: row.failureReason } : {}) };
      return { ...i, facts: [...(i.facts ?? []).filter((f) => f.key !== "status"), { key: "status", value: s }] };
    });
    if (going) return { status: "running", items: now };
    return { status: now.some((i) => i.state === "done") ? "done" : "failed", items: now };
  },
};

// ── Changing ─────────────────────────────────────────────────────────────────

const CHANGES = ["edit", "retry", "cancel"] as const;

const changePosts: ActTool = {
  level: "approve",
  clients: WEB,
  feature: "social-tracker",
  needsSubscription: true,
  status: "Getting the change ready…",
  declaration: {
    name: "change_posts",
    description:
      "Change posts from list_posts. edit: a scheduled post's time, title, caption, hashtags or privacy. retry: a failed or missed post, now. cancel: one that hasn't gone out (it never deletes anything already on the platform). Shows a card; nothing changes until they press the button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        postIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "At most 10." },
        change: { type: SchemaType.STRING, format: "enum", enum: [...CHANGES] },
        when: { type: SchemaType.STRING, description: 'edit only: the new time, YYYY-MM-DDTHH:mm on their clock, or "best".' },
        title: { type: SchemaType.STRING },
        caption: { type: SchemaType.STRING },
        hashtags: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
        privacy: { type: SchemaType.STRING, format: "enum", enum: [...POST_PRIVACY] },
      },
      required: ["postIds", "change"],
    },
  },

  prepare: async (ctx, args) => {
    const ids = [...new Set((Array.isArray(args.postIds) ? args.postIds : [args.postIds]).map((x) => str(x, 64)).filter(Boolean))];
    const change = CHANGES.find((c) => c === args.change);
    if (!ids.length || !change) return { error: "Say which posts (ids from list_posts) and what to do: edit, retry or cancel." };
    const edit: Record<string, string | string[]> = {};
    if (change === "edit") {
      const when = str(args.when, 40);
      if (when) {
        const at = when === "best" ? bestTime("youtube", 0, ctx.tz, ctx.now) : zonedToUtc(when, ctx.tz);
        if (!at || at.getTime() < ctx.now.getTime() + POST_MIN_LEAD_MIN * MIN || at.getTime() > ctx.now.getTime() + POST_MAX_DAYS * DAY) {
          return { error: `The new time has to be YYYY-MM-DDTHH:mm on their clock, between ${POST_MIN_LEAD_MIN} minutes and ${POST_MAX_DAYS} days from now.` };
        }
        edit.scheduledAt = at.toISOString();
      }
      if (str(args.title, 100)) edit.title = str(args.title, 100);
      if (typeof args.caption === "string") edit.caption = str(args.caption, 5000);
      if (Array.isArray(args.hashtags)) edit.hashtags = parseHashtags(args.hashtags.map(String).join(" ")).slice(0, 30);
      if ((POST_PRIVACY as readonly string[]).includes(args.privacy as string)) edit.privacy = args.privacy as string;
      if (!Object.keys(edit).length) return { error: "Say what to change: the time, title, caption, hashtags or privacy." };
    }
    return { payload: { ids, change, edit } };
  },

  describe: async (ctx, p) => {
    const change = p.change as (typeof CHANGES)[number];
    const edit = p.edit as Record<string, string | string[]>;
    const rows = await prisma.clipPublish.findMany({ where: { id: { in: p.ids }, userId: ctx.userId }, include: (await publish()).POST_INCLUDE });
    const { toPost } = await service();
    const fits = (s: SocialPost["status"]) => (change === "edit" ? s === "scheduled" : change === "retry" ? s === "failed" || s === "missed" : s !== "posted" && s !== "posting");
    const posts = (await Promise.all(rows.map((r) => toPost(r, ctx.now)))).filter((x) => fits(x.status));
    return {
      kind: change === "edit" ? "editPosts" : change === "retry" ? "retryPosts" : "cancelPosts",
      title: `${change === "edit" ? "Change" : change === "retry" ? "Try again" : "Cancel"} ${posts.length} post${posts.length === 1 ? "" : "s"}`,
      href: POSTS_PAGE,
      items: p.ids.flatMap((id) => {
        const x = posts.find((y) => y.id === id);
        if (!x) return [];
        const facts: NonNullable<AssistantActionItem["facts"]> = [];
        if (edit.scheduledAt) facts.push(whenFact(edit.scheduledAt as string));
        else if (x.scheduledAt && change !== "retry") facts.push(whenFact(x.scheduledAt));
        if (change === "retry") facts.push(whenFact("now"));
        if (edit.title) facts.push({ key: "title", value: edit.title as string });
        if (edit.caption !== undefined) facts.push({ key: "caption", value: (edit.caption as string).slice(0, 160) });
        if (edit.hashtags) facts.push({ key: "hashtags", value: (edit.hashtags as string[]).join(" ") });
        if (edit.privacy) facts.push({ key: "privacy", value: edit.privacy as string });
        return [{ id, label: x.title, detail: `${providerName(x.account.provider)} · ${x.account.name}`, facts }];
      }),
    };
  },

  perform: async (ctx, p) => {
    const { deletePost, PostError, retryPost, updatePost } = await service();
    const edit = p.edit as Record<string, string | string[]>;
    const items: ActionOutcome["items"] = {};
    for (const id of p.ids) {
      try {
        if (p.change === "edit") await updatePost(ctx.userId, id, edit);
        else if (p.change === "retry") await retryPost(ctx.userId, id);
        else await deletePost(ctx.userId, id);
        items[id] = { state: "done" };
      } catch (e) {
        if (!(e instanceof PostError)) throw e;
        items[id] = e.code === "not_found" ? { state: "failed", note: "gone" } : { state: "skipped", note: "error", why: e.message };
      }
    }
    return { items };
  },
};

export const POST_TOOLS: Record<string, Tool> = { list_posts: listPostsTool, connect_account: connectTool, schedule_posts: schedulePosts, change_posts: changePosts };
