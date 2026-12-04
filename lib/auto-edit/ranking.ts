// Ranking Auto Edit templates by real reach (PRD Phase 4: "rank templates by
// real reach"; the PRD's quarterly template refresh reads the same numbers).
// Every posted Auto Edit is a ClipPublish whose asset points back at its
// project (publish.ts sets Asset.sourceProjectId); the project's meta says
// which template made it, and the post's metrics snapshot says how far it got.
//
// Aggregate across all users and anonymous: only per-template counts and
// medians leave this module. Cached for 6 hours — reach moves slowly and the
// picker reads it on every page load.

import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { readAutoEditMeta } from "./meta";

export interface TemplateReach {
  templateId: string;
  /** Posts with a reach number. */
  posts: number;
  /** Median views (or reach, plays) per post. */
  medianViews: number;
}

/** A template needs this many measured posts before it can be called a top performer. */
export const MIN_POSTS_TO_RANK = 5;
/** Posts younger than this haven't had time to reach anyone yet. */
export const MIN_POST_AGE_HOURS = 48;
const CACHE_KEY = "auto-edit:template-reach:v1";
const CACHE_SEC = 6 * 60 * 60;
const DAY_MS = 86_400_000;

/** The best "how many people saw it" a provider reported. */
export function viewsOf(metrics: unknown): number | null {
  if (typeof metrics !== "object" || metrics === null) return null;
  const m = metrics as Record<string, unknown>;
  const best = [m.views, m.plays, m.reach, m.impressions].find((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
  return best ?? null;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

/** Pure: posts (template + views) → per-template reach, best first. */
export function rankTemplates(posts: { templateId: string; views: number }[]): TemplateReach[] {
  const by = new Map<string, number[]>();
  for (const p of posts) by.set(p.templateId, [...(by.get(p.templateId) ?? []), p.views]);
  return [...by.entries()]
    .map(([templateId, views]) => ({ templateId, posts: views.length, medianViews: median(views) }))
    .sort((a, b) => b.medianViews - a.medianViews || b.posts - a.posts);
}

/** The templates proven on real posts: ranked, with enough posts, best 3. */
export function topTemplates(ranked: TemplateReach[], n = 3): string[] {
  return ranked.filter((r) => r.posts >= MIN_POSTS_TO_RANK && r.medianViews > 0).slice(0, n).map((r) => r.templateId);
}

async function measure(now = new Date()): Promise<TemplateReach[]> {
  const rows = await prisma.clipPublish.findMany({
    where: {
      assetId: { not: null },
      status: "linked",
      asset: { sourceProjectId: { not: null } },
      OR: [{ publishedAt: { lte: new Date(now.getTime() - MIN_POST_AGE_HOURS * 3_600_000) } }, { publishedAt: null, createdAt: { lte: new Date(now.getTime() - MIN_POST_AGE_HOURS * 3_600_000) } }],
      createdAt: { gte: new Date(now.getTime() - 180 * DAY_MS) },
    },
    select: { metricsJson: true, asset: { select: { sourceProject: { select: { productType: true, subtitlesStyle: true } } } } },
    take: 20_000,
  });
  const posts: { templateId: string; views: number }[] = [];
  for (const r of rows) {
    const project = r.asset?.sourceProject;
    if (project?.productType !== "editor") continue;
    const meta = readAutoEditMeta(project.subtitlesStyle);
    const templateId = meta?.live?.templateId ?? meta?.templateId;
    const views = viewsOf(r.metricsJson);
    if (!templateId || templateId === "auto" || views === null) continue;
    posts.push({ templateId, views });
  }
  return rankTemplates(posts);
}

/** Per-template reach from real posts (cached). Empty on any failure: ranking is a nicety. */
export async function getTemplateReach(): Promise<TemplateReach[]> {
  try {
    // Bounded: a stalled Redis must never hold the picker up (seen locally, 2026-12-04).
    const cached = await Promise.race([
      redis.get(CACHE_KEY).catch(() => null),
      new Promise<null>((r) => setTimeout(() => r(null), 2000)),
    ]);
    if (cached) return JSON.parse(cached) as TemplateReach[];
    const ranked = await measure();
    await redis.set(CACHE_KEY, JSON.stringify(ranked), "EX", CACHE_SEC).catch(() => {});
    return ranked;
  } catch (e) {
    logger.warn("auto-edit", "template reach unavailable", e);
    return [];
  }
}
