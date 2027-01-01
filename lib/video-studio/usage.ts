import { prisma } from "@/lib/prisma";

// Who uses Video Studio and what stops them, for the admin card.

export interface StudioUsage {
  /** People who opened the page. */
  opened: number;
  /** People who made at least one finished clip. */
  makers: number;
  /** People who were stopped by credits or plan, and how many of them paid within a day. */
  hitPaywall: number;
  paidAfter: number;
  counts: { action: string; detail: string | null; count: number }[];
}

export async function studioUsage(days: number, now = new Date()): Promise<StudioUsage> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const [counts, opened, makers, paywall] = await Promise.all([
    prisma.$queryRaw<{ action: string; detail: string | null; count: number }[]>`
      SELECT "meta"->>'action' AS action, "meta"->>'detail' AS detail, COUNT(*)::int AS count
      FROM "UserEvent" WHERE "type" = 'video_studio' AND "createdAt" >= ${since} AND "meta"->>'action' <> 'opened'
      GROUP BY 1, 2 ORDER BY 3 DESC`,
    prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(DISTINCT "userId")::int AS n FROM "UserEvent" WHERE "type" = 'video_studio' AND "createdAt" >= ${since}`,
    prisma.videoJob.groupBy({ by: ["userId"], where: { createdAt: { gte: since }, status: "done" } }),
    prisma.$queryRaw<{ hit: number; paid: number }[]>`
      SELECT COUNT(DISTINCT e."userId")::int AS hit,
             COUNT(DISTINCT e."userId") FILTER (WHERE EXISTS (
               SELECT 1 FROM "Purchase" p WHERE p."userId" = e."userId" AND p."status" = 'captured'
                 AND p."createdAt" >= e."createdAt" AND p."createdAt" < e."createdAt" + INTERVAL '1 day'))::int AS paid
      FROM "UserEvent" e
      WHERE e."type" = 'video_studio' AND e."createdAt" >= ${since} AND e."meta"->>'detail' IN ('credits', 'plan')`,
  ]);
  return { opened: opened[0]?.n ?? 0, makers: makers.length, hitPaywall: paywall[0]?.hit ?? 0, paidAfter: paywall[0]?.paid ?? 0, counts };
}
