import { prisma } from "@/lib/prisma";
import { REVENUE_FLOOR_USD_PER_CREDIT } from "@/lib/plans/tiers";
import { VIDEO_MODELS } from "@/lib/models/videoModels";
import { ACTIVE_STATUSES } from "@/lib/video-studio/status";

// What Video Studio made and cost, per model, for the admin page.

export interface ModelReport { modelId: string; name: string; made: number; failed: number; withheld: number; cancelled: number; running: number; creditsKept: number; creditsRefunded: number; costUsd: number; revenueUsd: number; margin: number | null }

interface Group { modelId: string; status: string; reachedProvider: boolean; count: number; credits: number; costUsd: number }

export function buildReport(groups: Group[]): ModelReport[] {
  const ids = [...new Set([...VIDEO_MODELS.map((m) => m.id), ...groups.map((g) => g.modelId)])];
  return ids.map((modelId) => {
    const own = groups.filter((g) => g.modelId === modelId);
    const sum = (pick: (g: Group) => number, where: (g: Group) => boolean = () => true) => own.filter(where).reduce((n, g) => n + pick(g), 0);
    const is = (s: string) => (g: Group) => g.status === s;
    const creditsKept = sum((g) => g.credits, is("done"));
    // Failed clips the provider may still have billed count as cost: the margin is the pessimistic one.
    const costUsd = Number(sum((g) => g.costUsd, (g) => g.reachedProvider).toFixed(4));
    const revenueUsd = Number((creditsKept * REVENUE_FLOOR_USD_PER_CREDIT).toFixed(4));
    return {
      modelId, name: VIDEO_MODELS.find((m) => m.id === modelId)?.displayName ?? modelId,
      made: sum((g) => g.count, is("done")), failed: sum((g) => g.count, is("failed")), withheld: sum((g) => g.count, is("withheld")), cancelled: sum((g) => g.count, is("cancelled")),
      running: sum((g) => g.count, (g) => ACTIVE_STATUSES.includes(g.status)),
      creditsKept, creditsRefunded: sum((g) => g.credits, (g) => ["failed", "withheld", "cancelled"].includes(g.status)),
      costUsd, revenueUsd, margin: costUsd > 0 ? Number((revenueUsd / costUsd).toFixed(2)) : null,
    };
  });
}

export async function videoStudioReport(days: number, now = new Date()): Promise<ModelReport[]> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const group = async (reachedProvider: boolean) => (await prisma.videoJob.groupBy({
    by: ["modelId", "status"], where: { createdAt: { gte: since }, submittedAt: reachedProvider ? { not: null } : null },
    _count: { _all: true }, _sum: { creditsCost: true, estimatedCostUsd: true },
  })).map((g) => ({ modelId: g.modelId, status: g.status, reachedProvider, count: g._count._all, credits: g._sum.creditsCost ?? 0, costUsd: g._sum.estimatedCostUsd ?? 0 }));
  return buildReport([...(await group(true)), ...(await group(false))]);
}
