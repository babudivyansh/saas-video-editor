import { BLOG_POSTS } from "@/app/blog/posts";
import { COMPETITORS } from "@/app/compare/data";
import { ALL_TOOLS, CATEGORY_LABELS } from "@/app/components/featureLinks";
import { HOME_FAQS } from "@/app/components/landing/faqs";
import { HELP_ARTICLES } from "@/app/help/articles";
import { getToolContent } from "@/app/tools/content";
import { memoFor } from "@/lib/memo";
import { getPublicPlans } from "@/lib/plans/public";
import { FREE_TIER_MONTHLY_BONUS_MINUTES, FREE_TIER_SIGNUP_MINUTES, PLAN_NAME, type TierId } from "@/lib/plans/tiers";
import { MAX_QUERY_LENGTH, TOOL_CATEGORIES } from "./tools";

const BASE = "https://clipiro.com";
const MAX_RESULTS = 6;

/** Bad arguments: reported to the agent as a tool error it can correct. */
export class ToolInputError extends Error {}

interface SearchEntry {
  type: "tool" | "help" | "blog" | "comparison" | "faq";
  title: string;
  url: string;
  description: string;
  /** Lowercased body text; searched, never returned. */
  body: string;
}

/** Every string inside a content object, so field names never match a query. */
function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textOf).join(" ");
  if (value && typeof value === "object") return Object.values(value).map(textOf).join(" ");
  return "";
}

let index: SearchEntry[] | null = null;
function searchIndex(): SearchEntry[] {
  index ??= [
    ...ALL_TOOLS.map((t) => {
      const content = getToolContent(t.slug);
      return { type: "tool" as const, title: t.title, url: `${BASE}/tools/${t.slug}`, description: content?.metaDescription ?? t.desc, body: textOf(content) };
    }),
    ...HELP_ARTICLES.map((a) => ({ type: "help" as const, title: a.title, url: `${BASE}/help/${a.slug}`, description: a.metaDescription, body: textOf(a.paragraphs) })),
    ...HOME_FAQS.map((f) => ({ type: "faq" as const, title: f.q, url: BASE, description: f.a, body: "" })),
    ...COMPETITORS.map((c) => ({ type: "comparison" as const, title: `${c.name} vs Clipiro`, url: `${BASE}/compare/${c.slug}`, description: c.summary, body: textOf(c) })),
    ...BLOG_POSTS.map((p) => ({ type: "blog" as const, title: p.title, url: `${BASE}/blog/${p.slug}`, description: p.metaDescription, body: textOf([p.intro, p.body, p.faqs]) })),
  ].map((e) => ({ ...e, body: e.body.toLowerCase() }));
  return index;
}

const STOP_WORDS = new Set("a an and are can clipiro do does for from how i in is it my of on or the to what with you your".split(" "));

function searchSite(query: string) {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
  const useful = words.filter((w) => !STOP_WORDS.has(w));
  const terms = useful.length ? useful : words;
  const results = searchIndex()
    .map((entry) => {
      const title = entry.title.toLowerCase();
      const description = entry.description.toLowerCase();
      let score = 0;
      for (const term of terms) {
        // A page matching every word beats one repeating a single word, so each
        // word counts once, by the best place it appears.
        if (title.includes(term)) score += 6;
        else if (description.includes(term)) score += 3;
        else if (entry.body.includes(term)) score += 1;
      }
      return { entry, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map(({ entry }) => ({ type: entry.type, title: entry.title, url: entry.url, description: entry.description }));
  return { query, results };
}

const plans = memoFor(10_000, getPublicPlans);

async function getPricing() {
  const all = (await plans()).map((p) => ({
    name: p.kind === "subscription" ? (PLAN_NAME[p.tier as TierId] ?? p.name) : p.name,
    kind: p.kind,
    priceInr: p.priceInPaise / 100,
    priceUsd: p.usdPriceInCents / 100,
    ...(p.kind === "subscription"
      ? { billedEveryMonths: p.intervalMonths, clipMinutesPerMonth: p.monthlyMinutes, creditsPerMonth: p.monthlyCredits }
      : { clipMinutes: p.minutes, credits: p.credits }),
  }));
  return {
    pricingPage: `${BASE}/pricing`,
    note: "Prices are the total charged per billing period, before any sale or coupon.",
    freePlan: { name: PLAN_NAME.free, cardRequired: false, signupClipMinutes: FREE_TIER_SIGNUP_MINUTES, clipMinutesPerMonth: FREE_TIER_MONTHLY_BONUS_MINUTES },
    subscriptions: all.filter((p) => p.kind === "subscription"),
    topUps: all.filter((p) => p.kind !== "subscription"),
  };
}

export async function runAgentTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  switch (name) {
    case "search_site": {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      if (!query || query.length > MAX_QUERY_LENGTH) throw new ToolInputError(`"query" must be text of 1 to ${MAX_QUERY_LENGTH} characters.`);
      return searchSite(query);
    }
    case "list_tools": {
      const { category } = args;
      if (category !== undefined && !(TOOL_CATEGORIES as readonly unknown[]).includes(category)) {
        throw new ToolInputError(`"category" must be one of: ${TOOL_CATEGORIES.join(", ")}.`);
      }
      return {
        tools: ALL_TOOLS.filter((t) => category === undefined || t.category === category).map((t) => ({
          name: t.title,
          category: CATEGORY_LABELS[t.category],
          description: getToolContent(t.slug)?.metaDescription ?? t.desc,
          url: `${BASE}/tools/${t.slug}`,
        })),
      };
    }
    case "get_pricing":
      return getPricing();
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
