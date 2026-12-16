import { SchemaType } from "@google/generative-ai";
import type { AssistantActionItem, AssistantCard } from "@clipiro/shared";
import { aggregateKpis } from "@/lib/social/aggregate-kpis";
import { postEngagementRate, rangeBounds } from "@/lib/social/metrics";
import { loadAccountKpis, loadAccounts, loadSeries, type AccountContext } from "@/lib/social/queries";
import { prisma } from "@/lib/prisma";
import { str } from "./args";
import type { ActionOutcome, ActTool, ReadTool, Tool, ToolContext } from "./types";

// Social analytics in the chat (PRD Sprint 6). Every number comes from the
// same functions the Social Tracker page uses (app/api/social/overview: the
// accounts, their KPIs with the previous period, the cross-account totals), in
// the same time zones, so the chat and the page can never disagree. The model
// only explains them; it is told never to work numbers out itself.

const WEB = ["web"] as const;
const RANGES = [7, 14, 30, 90, 180, 365] as const;
const PROVIDERS = ["youtube", "instagram", "facebook"] as const;
const NAME: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };
const PAGE = "/dashboard/social-tracker";
/** The numbers people ask about, in the order the card shows them. */
const SHOWN = ["views", "followers", "followersGained", "engagementRate", "reach", "likes", "comments", "shares", "watchTimeSec", "postsPublished"] as const;
const TILES = ["views", "followers", "followersGained", "engagementRate"] as const;

const rangeOf = (v: unknown) => (RANGES.includes(Number(v) as never) ? (Number(v) as (typeof RANGES)[number]) : 30);
const label = (a: Pick<AccountContext, "provider" | "displayName" | "username">) => `${NAME[a.provider] ?? a.provider} · ${a.displayName ?? a.username ?? NAME[a.provider]}`;
const round = (n: number | null, places = 1) => (n === null ? null : Math.round(n * 10 ** places) / 10 ** places);

/** The accounts asked for: all, one platform, or ids. Someone else's id simply isn't found. */
async function accountsFor(ctx: ToolContext, args: Record<string, unknown>) {
  const ids = (Array.isArray(args.accountIds) ? args.accountIds : []).map((x) => str(x, 64)).filter(Boolean);
  const platform = str(args.platform, 20);
  const all = await loadAccounts(ctx.userId, ids.length ? ids : undefined);
  return all.filter((a) => (PROVIDERS as readonly string[]).includes(a.provider) && (!platform || a.provider === platform));
}

const nothing = (platform: string) => ({ result: { error: platform ? `No ${NAME[platform] ?? platform} account is connected. Offer connect_account.` : "No social account is connected. Offer connect_account." } });

type Kpi = { current: number | null; previous: number | null; deltaPct: number | null; available: string };
const asNumbers = (k: Kpi | undefined) => (k && k.available !== "unavailable" ? { now: round(k.current), before: round(k.previous), changePct: round(k.deltaPct) } : "not reported by this platform");

const statsTool: ReadTool = {
  level: "read",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Reading your numbers…",
  declaration: {
    name: "get_stats",
    description:
      "Real numbers for their connected social accounts over a period, with the period before for comparison: views, followers, followers gained, engagement rate, reach, likes, comments, shares, watch time, posts. All accounts together, and each account, for comparing them. Also each period's top posts, to explain a rise or fall. Shows a card. Never work out or estimate a number yourself; say what the tool says, and when it says there isn't enough data, say that.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        days: { type: SchemaType.INTEGER, description: "7, 14, 30, 90, 180 or 365. Default 30." },
        platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS], description: "Only this platform." },
        accountIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "Only these accounts." },
      },
    },
  },
  run: async (ctx, args) => {
    const accounts = await accountsFor(ctx, args);
    if (!accounts.length) return nothing(str(args.platform, 20));
    const days = rangeOf(args.days);
    // Exactly the Social Tracker's overview: the same window, each account in its own time zone.
    const { from, to } = rangeBounds(days, ctx.now);
    const per = await Promise.all(accounts.map((a) => loadAccountKpis(a, from, to, a.timezone ?? ctx.tz)));
    const totals = aggregateKpis(per) as Record<string, Kpi>;
    const prevFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    const ids = accounts.map((a) => a.id);
    const topIn = (gte: Date, lte: Date) =>
      prisma.socialPost.findMany({ where: { accountId: { in: ids }, publishedAt: { gte, lte } }, orderBy: { views: { sort: "desc", nulls: "last" } }, take: 3, select: { caption: true, views: true, publishedAt: true, account: { select: { provider: true } } } });
    const [now, before, postsNow, postsBefore, series] = await Promise.all([
      topIn(from, to),
      topIn(prevFrom, from),
      prisma.socialPost.count({ where: { accountId: { in: ids }, publishedAt: { gte: from, lte: to } } }),
      prisma.socialPost.count({ where: { accountId: { in: ids }, publishedAt: { gte: prevFrom, lt: from } } }),
      Promise.all(accounts.map((a) => loadSeries(a, "views", from, to, "day", a.timezone ?? ctx.tz))),
    ]);
    const byDate = new Map<string, number>();
    for (const s of series) for (const p of s.points) byDate.set(p.date, (byDate.get(p.date) ?? 0) + p.value);
    const neverSynced = accounts.filter((a) => !a.lastSyncedAt);
    const thin = per.filter((p) => p.completeness < 0.5).map((p) => label(p.account));
    const brief = (p: { caption: string | null; views: number | null; publishedAt: Date | null; account: { provider: string } }) => ({ title: (p.caption ?? "").split("\n")[0]!.slice(0, 80) || "Untitled post", platform: p.account.provider, views: p.views, published: p.publishedAt?.toISOString().slice(0, 10) });

    const card: AssistantCard = {
      type: "stats",
      days,
      accounts: accounts.map(label),
      tiles: TILES.flatMap((m) => (totals[m] && totals[m]!.available !== "unavailable" ? [{ metric: m, value: totals[m]!.current, deltaPct: totals[m]!.deltaPct }] : [])),
      series: [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value })),
      posts: [],
    };
    return {
      card,
      result: {
        period: `the last ${days} days, compared with the ${days} days before`,
        allAccounts: Object.fromEntries(SHOWN.map((m) => [m, asNumbers(totals[m])])),
        ...(accounts.length > 1 ? { eachAccount: per.map((p) => ({ account: label(p.account), ...Object.fromEntries(SHOWN.map((m) => [m, asNumbers(p.kpis[m] as Kpi)])) })) } : {}),
        posts: { thisPeriod: postsNow, periodBefore: postsBefore },
        topPostsThisPeriod: now.map(brief),
        topPostsPeriodBefore: before.map(brief),
        units: "engagementRate and changePct are percentages; watchTimeSec is seconds.",
        ...(neverSynced.length || thin.length
          ? { notEnoughData: `${[...neverSynced.map(label), ...thin].join(", ")} ${neverSynced.length ? "hasn't finished its first sync" : "has gaps in its data"}, so changes may not mean much. Say so.` }
          : {}),
        note: "These match the Social Tracker page. Explain a change only from these numbers and posts.",
      },
    };
  },
};

const topPostsTool: ReadTool = {
  level: "read",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Finding your best posts…",
  declaration: {
    name: "top_posts",
    description: "Their best or worst published posts over a period, by views or by engagement, with each post's real numbers. Shows them as a card.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        days: { type: SchemaType.INTEGER, description: "7, 14, 30, 90, 180 or 365. Default 30." },
        platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS] },
        accountIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
        by: { type: SchemaType.STRING, format: "enum", enum: ["views", "engagement"], description: "Default views." },
        worst: { type: SchemaType.BOOLEAN, description: "The weakest instead of the best." },
        count: { type: SchemaType.INTEGER, description: "1 to 10. Default 5." },
      },
    },
  },
  run: async (ctx, args) => {
    const accounts = await accountsFor(ctx, args);
    if (!accounts.length) return nothing(str(args.platform, 20));
    const days = rangeOf(args.days);
    const { from, to } = rangeBounds(days, ctx.now);
    const rows = await prisma.socialPost.findMany({
      where: { accountId: { in: accounts.map((a) => a.id) }, publishedAt: { gte: from, lte: to } },
      take: 500,
      select: { id: true, caption: true, thumbnailUrl: true, permalink: true, publishedAt: true, views: true, reach: true, likes: true, comments: true, shares: true, saves: true, account: { select: { provider: true } } },
    });
    if (!rows.length) return { result: { posts: [], note: `No posts were published in the last ${days} days on those accounts.` } };
    // The same per-post rate the Social Tracker's table shows.
    const scored = rows.map((p) => ({ ...p, rate: postEngagementRate(p) }));
    const key = (p: (typeof scored)[number]) => (args.by === "engagement" ? (p.rate ?? -1) : (p.views ?? -1));
    scored.sort((a, b) => (args.worst === true ? key(a) - key(b) : key(b) - key(a)));
    const pick = scored.slice(0, Math.min(10, Math.max(1, Number(args.count) || 5)));
    const posts = pick.map((p) => ({ id: p.id, title: (p.caption ?? "").split("\n")[0]!.slice(0, 80) || "Untitled post", provider: p.account.provider, views: p.views, engagementRate: round(p.rate), thumbnailUrl: p.thumbnailUrl, permalink: p.permalink, publishedAt: p.publishedAt?.toISOString() ?? null }));
    return {
      card: { type: "stats", days, accounts: accounts.map(label), tiles: [], series: null, posts },
      result: { posts: posts.map(({ thumbnailUrl: _t, permalink: _p, ...rest }) => ({ ...rest, likes: pick.find((x) => x.id === rest.id)?.likes, comments: pick.find((x) => x.id === rest.id)?.comments })), ofPosts: rows.length, units: "engagementRate is a percentage." },
    };
  },
};

const audienceTool: ReadTool = {
  level: "read",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Looking at your audience…",
  declaration: {
    name: "get_audience",
    description: "Who follows one account: gender, age, top countries and cities, when they're online, followers gained this month. From the platform's own figures.",
    parameters: { type: SchemaType.OBJECT, properties: { platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS] }, accountId: { type: SchemaType.STRING } } },
  },
  run: async (ctx, args) => {
    const accounts = await accountsFor(ctx, { platform: args.platform, accountIds: args.accountId ? [args.accountId] : [] });
    const account = accounts[0];
    if (!account) return nothing(str(args.platform, 20));
    const { buildAudience } = await import("@/lib/mobile/social");
    const a = await buildAudience(account, ctx.tz);
    const empty = !a.age.length && !a.countries.length && a.gender.women + a.gender.men === 0;
    return {
      result: {
        account: label(account),
        followers: a.followers,
        followersGainedThisMonth: a.followersGainedThisMonth,
        ...(empty ? { note: "The platform hasn't given audience details for this account yet (it needs more followers, or the first sync). Say so." } : { genderPercent: a.gender, agePercent: a.age, countriesPercent: a.countries, citiesPercent: a.cities }),
        ...(accounts.length > 1 ? { otherAccounts: accounts.slice(1).map((x) => ({ id: x.id, account: label(x) })) } : {}),
      },
    };
  },
};

const competitorsTool: ReadTool = {
  level: "read",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Checking your competitors…",
  declaration: {
    name: "list_competitors",
    description: "The competitor accounts they track, with followers, follower change over 30 days, engagement rate and posts a week, and how they compare.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  run: async (ctx) => {
    const [{ listCompetitors }, { competitorTrackingConfigured, MAX_COMPETITORS }] = await Promise.all([import("@/lib/mobile/social"), import("@/lib/social/competitors")]);
    const list = await listCompetitors(ctx.userId);
    return { result: { canTrack: competitorTrackingConfigured(), max: MAX_COMPETITORS, competitors: list } };
  },
};

// ── Changes ──────────────────────────────────────────────────────────────────

const competitorChange: ActTool = {
  level: "approve",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Getting that ready…",
  declaration: {
    name: "change_competitors",
    description: "Start or stop tracking a competitor's public account. Shows a card; it happens only when they press the button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        change: { type: SchemaType.STRING, format: "enum", enum: ["add", "remove"] },
        platform: { type: SchemaType.STRING, format: "enum", enum: ["youtube", "instagram"], description: "add only." },
        handle: { type: SchemaType.STRING, description: "add only: their @handle, exactly as the person wrote it." },
        competitorIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "remove only: from list_competitors." },
      },
      required: ["change"],
    },
  },
  prepare: async (ctx, args) => {
    const { competitorTrackingConfigured, MAX_COMPETITORS } = await import("@/lib/social/competitors");
    if (args.change === "add") {
      if (!competitorTrackingConfigured()) return { error: "Competitor tracking isn't switched on for Clipiro yet. Say so." };
      const handle = str(args.handle, 60).replace(/^@/, "");
      const platform = str(args.platform, 20);
      if (!/^[A-Za-z0-9._-]{1,60}$/.test(handle) || !["youtube", "instagram"].includes(platform)) return { error: "Give the platform (YouTube or Instagram) and the @handle." };
      if ((await prisma.competitorProfile.count({ where: { userId: ctx.userId } })) >= MAX_COMPETITORS) return { error: `They already track ${MAX_COMPETITORS}, the most allowed. Offer to stop tracking one first.` };
      return { payload: { ids: [`${platform}:${handle}`], change: "add" } };
    }
    const ids = (Array.isArray(args.competitorIds) ? args.competitorIds : []).map((x) => str(x, 64)).filter(Boolean);
    return ids.length ? { payload: { ids, change: "remove" } } : { error: "Say which competitors, by id from list_competitors." };
  },
  describe: async (ctx, p) => {
    if (p.change === "add") {
      const [platform, handle] = p.ids[0]!.split(":") as [string, string];
      return { kind: "trackCompetitor", title: `Track @${handle}`, name: `@${handle}`, href: PAGE, items: [{ id: p.ids[0]!, label: `@${handle}`, detail: NAME[platform] }] };
    }
    const rows = await prisma.competitorProfile.findMany({ where: { id: { in: p.ids }, userId: ctx.userId }, select: { id: true, handle: true, displayName: true, provider: true } });
    return {
      kind: "untrackCompetitors",
      title: `Stop tracking ${rows.length}`,
      href: PAGE,
      items: p.ids.flatMap((id) => {
        const c = rows.find((r) => r.id === id);
        return c ? [{ id, label: c.displayName ?? `@${c.handle}`, detail: NAME[c.provider] ?? c.provider }] : [];
      }),
    };
  },
  perform: async (ctx, p) => {
    const { addCompetitor, removeCompetitor } = await import("@/lib/social/competitors");
    const items: ActionOutcome["items"] = {};
    if (p.change === "add") {
      const [platform, handle] = p.ids[0]!.split(":") as [string, string];
      const r = await addCompetitor(ctx.userId, platform, handle);
      items[p.ids[0]!] = r.ok ? { state: "done" } : { state: "failed", note: "error", why: r.error };
    } else {
      for (const id of p.ids) items[id] = (await removeCompetitor(ctx.userId, id)) ? { state: "done" } : { state: "failed", note: "gone" };
    }
    return { items, href: PAGE };
  },
};

const PERIODS = ["weekly", "monthly", "quarterly", "annual"] as const;
const SECTIONS = ["kpis", "trends", "content", "audience", "competitors"] as const;

const shareReport: ActTool = {
  level: "approve",
  clients: WEB,
  needsSubscription: true,
  feature: "social-tracker",
  status: "Getting the report ready…",
  declaration: {
    name: "share_report",
    description:
      "Make a report of their social numbers: a read-only share link for a client or team (anyone with the link can see it until it expires), or a PDF or CSV file. Shows a card; it's made only when they press the button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        kind: { type: SchemaType.STRING, format: "enum", enum: ["link", "pdf", "csv"] },
        accountIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "Default: all their accounts." },
        platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS] },
        period: { type: SchemaType.STRING, format: "enum", enum: [...PERIODS], description: "pdf and csv only. Default monthly." },
        expiresInDays: { type: SchemaType.INTEGER, description: "link only, 1 to 90. Default 7." },
      },
      required: ["kind"],
    },
  },
  prepare: async (ctx, args) => {
    const accounts = await accountsFor(ctx, args);
    if (!accounts.length) return { error: "No social account is connected. Offer connect_account." };
    const kind = ["link", "pdf", "csv"].includes(args.kind as string) ? (args.kind as string) : "link";
    const period = (PERIODS as readonly string[]).includes(args.period as string) ? (args.period as string) : "monthly";
    const days = Math.min(90, Math.max(1, Number(args.expiresInDays) || 7));
    return { payload: { ids: [kind], accountIds: accounts.map((a) => a.id), period, days } };
  },
  describe: async (ctx, p) => {
    const accounts = await loadAccounts(ctx.userId, p.accountIds as string[]);
    const kind = p.ids[0]!;
    const facts: NonNullable<AssistantActionItem["facts"]> =
      // The date only: a time would differ at the press, and the card would ask again.
      kind === "link" ? [{ key: "expires", value: new Date(ctx.now.getTime() + (p.days as number) * 86_400_000).toISOString().slice(0, 10) }] : [{ key: "period", value: p.period as string }];
    return {
      kind: kind === "link" ? "shareLink" : "reportFile",
      title: kind === "link" ? "Make a share link" : `Make a ${kind.toUpperCase()} report`,
      name: kind.toUpperCase(),
      href: PAGE,
      items: accounts.length ? [{ id: kind, label: accounts.map(label).join(", "), facts }] : [],
    };
  },
  perform: async (ctx, p) => {
    if (!ctx.req) return { items: { [p.ids[0]!]: { state: "failed", note: "error" } } };
    const { callRoute } = await import("../call-route");
    const kind = p.ids[0]!;
    if (kind === "link") {
      const { POST } = await import("@/app/api/social/report-link/route");
      const r = await callRoute(POST, ctx.req, { path: "/api/social/report-link", body: { accountIds: p.accountIds, sections: [...SECTIONS.slice(0, 3)], expiresInDays: p.days } });
      const url = (r.json.data as { url?: string } | undefined)?.url;
      if (r.status >= 400 || !url) return { items: { link: { state: "failed", note: "error", why: typeof r.json.error === "string" ? r.json.error : undefined } } };
      // The link is shown on the card, for them to copy. Only the path: the card can hold no other site.
      return { items: { link: { state: "done" } }, href: new URL(url).pathname };
    }
    const { POST } = await import("@/app/api/social/reports/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/social/reports", body: { config: { accountIds: p.accountIds, sections: [...SECTIONS], period: p.period, format: kind }, period: p.period, format: kind, tz: ctx.tz } });
    const run = (r.json.data as { run?: { id: string } } | undefined)?.run;
    if (r.status >= 400 || !run) return { items: { [kind]: { state: "failed", note: "error", why: typeof r.json.error === "string" ? r.json.error : undefined } } };
    return { items: { [kind]: { state: "done" } }, jobId: run.id, href: PAGE };
  },
  follow: async (userId, jobId, items) => {
    const run = await prisma.socialReportRun.findFirst({ where: { id: jobId, userId }, select: { status: true, error: true } });
    if (!run || run.status === "failed") return { status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", ...(run?.error ? { why: run.error } : {}) })) };
    if (run.status === "done") return { status: "done", items };
    return { status: "running", items: items.map(({ state: _s, ...i }) => i) };
  },
};

export const ANALYTICS_TOOLS: Record<string, Tool> = {
  get_stats: statsTool,
  top_posts: topPostsTool,
  get_audience: audienceTool,
  list_competitors: competitorsTool,
  change_competitors: competitorChange,
  share_report: shareReport,
};
