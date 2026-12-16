import type { AssistantSuggestion } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";

const WEEK_MS = 7 * 86_400_000;

/**
 * What an empty conversation offers this account (PRD S4-7): four first
 * requests that can actually be answered with what's there.
 */
export async function suggestionsFor(userId: string, canAct: boolean, now = Date.now()): Promise<AssistantSuggestion[]> {
  const [video, latest, clip] = await Promise.all([
    prisma.asset.findFirst({ where: { userId, kind: "video", status: "ready", archivedAt: null }, select: { id: true } }),
    prisma.project.findFirst({ where: { userId, productType: "auto-clip", status: { not: "draft" } }, orderBy: { createdAt: "desc" }, select: { status: true, createdAt: true } }),
    prisma.clip.findFirst({ where: { project: { userId }, status: "ready" }, select: { id: true } }),
  ]);
  const failed = latest?.status === "failed" && now - latest.createdAt.getTime() < WEEK_MS;
  if (clip) return [...(failed ? (["failed"] as const) : []), "hooks", "caption", "time", ...(video ? (["shorts"] as const) : []), "balance"].slice(0, 4) as AssistantSuggestion[];
  const first: AssistantSuggestion[] = video ? ["shorts"] : canAct ? ["upload", "link"] : [];
  return [...first, ...(failed ? (["failed"] as const) : []), "how" as const, "time" as const, "balance" as const].slice(0, 4);
}
