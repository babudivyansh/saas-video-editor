import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Admin → Analytics → Clipiro AI: how much the assistant is used, what it
// costs and what goes wrong. From AssistantReply (one row per reply, numbers
// only) and the reports people sent; never from what was said.

export interface AssistantUsage {
  days: number;
  totals: { replies: number; people: number; costUsd: number; costPerReplyUsd: number; failed: number; stopped: number; openReports: number };
  byClient: { client: string; replies: number; people: number; costUsd: number }[];
  /** Every day of the window, oldest first (Asia/Kolkata days, like the other admin charts). */
  perDay: { date: string; replies: number; people: number; costUsd: number }[];
  tools: { name: string; calls: number }[];
  /** What it changed or asked to change. */
  actions: { name: string; total: number; done: number; undone: number; failed: number; cancelled: number; expired: number }[];
}

const TZ = "Asia/Kolkata";

export async function getAssistantUsage(days: number, now = new Date()): Promise<AssistantUsage> {
  // Whole days: today plus the ones before it.
  const dates = Array.from({ length: days }, (_, i) => new Date(now.getTime() - (days - 1 - i) * 86_400_000).toLocaleDateString("en-CA", { timeZone: TZ }));
  const since = new Date(`${dates[0]}T00:00:00+05:30`);
  const [clients, perDay, tools, openReports, actions] = await Promise.all([
    prisma.$queryRaw<{ client: string | null; replies: number; people: number; cost: number; failed: number; stopped: number }[]>(Prisma.sql`
      SELECT client, COUNT(*)::int AS replies, COUNT(DISTINCT "userId")::int AS people, COALESCE(SUM("costUsd"), 0)::float8 AS cost,
             COUNT(*) FILTER (WHERE outcome = 'failed')::int AS failed, COUNT(*) FILTER (WHERE outcome = 'stopped')::int AS stopped
      FROM "AssistantReply" WHERE "createdAt" >= ${since} GROUP BY GROUPING SETS ((client), ())`),
    prisma.$queryRaw<{ date: string; replies: number; people: number; cost: number }[]>(Prisma.sql`
      SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS date, COUNT(*)::int AS replies,
             COUNT(DISTINCT "userId")::int AS people, COALESCE(SUM("costUsd"), 0)::float8 AS cost
      FROM "AssistantReply" WHERE "createdAt" >= ${since} GROUP BY 1`),
    prisma.$queryRaw<{ name: string; calls: number }[]>(Prisma.sql`
      SELECT tool AS name, COUNT(*)::int AS calls FROM "AssistantReply", unnest(tools) AS tool
      WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`),
    prisma.contentReport.count({ where: { targetKind: "reply", resolvedAt: null } }),
    // A card nobody pressed in time is only marked expired when it's next looked at, so it's counted by its date.
    prisma.$queryRaw<AssistantUsage["actions"]>(Prisma.sql`
      SELECT tool AS name, COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status IN ('done', 'undone'))::int AS done, COUNT(*) FILTER (WHERE status = 'undone')::int AS undone,
             COUNT(*) FILTER (WHERE status = 'failed')::int AS failed, COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
             COUNT(*) FILTER (WHERE status = 'pending' AND "expiresAt" <= ${now})::int AS expired
      FROM "AssistantAction" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC, 1`),
  ]);
  const all = clients.find((c) => c.client === null) ?? { replies: 0, people: 0, cost: 0, failed: 0, stopped: 0 };
  const at = new Map(perDay.map((d) => [d.date, d]));
  return {
    days,
    totals: { replies: all.replies, people: all.people, costUsd: all.cost, costPerReplyUsd: all.replies ? all.cost / all.replies : 0, failed: all.failed, stopped: all.stopped, openReports },
    byClient: clients.flatMap((c) => (c.client ? [{ client: c.client, replies: c.replies, people: c.people, costUsd: c.cost }] : [])).sort((a, b) => b.replies - a.replies),
    perDay: dates.map((date) => ({ date, replies: at.get(date)?.replies ?? 0, people: at.get(date)?.people ?? 0, costUsd: at.get(date)?.cost ?? 0 })),
    tools,
    actions,
  };
}
