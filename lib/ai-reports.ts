import { REPORTS_PER_DAY, type ContentReportRequest } from "@clipiro/shared";
import { noteContentReport } from "@/lib/admin/staff-alerts";
import { prisma } from "@/lib/prisma";
import type { RequestClient } from "@/lib/request-client";

// Reporting an AI result (SEC-T3, Play's AI-generated content policy), from
// the app or the web. The target must be the reporter's own: an asset, a clip
// of their project, or a Clipiro AI reply to them. Reporting the same thing
// again updates the report and reopens it. Admins see it under Content review
// → "Reported"; a flood of reports emails staff (lib/admin/staff-alerts.ts).

export type ReportOutcome = { ok: true } | { ok: false; error: string };

export async function reportAiResult(userId: string, client: RequestClient, body: ContentReportRequest): Promise<ReportOutcome> {
  const { targetKind, targetId, reason, note } = body;
  let excerpt: string | null = null;
  if (targetKind === "asset") {
    if (!(await prisma.asset.findFirst({ where: { id: targetId, userId }, select: { id: true } }))) return { ok: false, error: "We couldn't find that result" };
  } else if (targetKind === "clip") {
    if (!(await prisma.clip.findFirst({ where: { id: targetId, project: { userId } }, select: { id: true } }))) return { ok: false, error: "We couldn't find that clip" };
  } else {
    const reply = await prisma.assistantMessage.findFirst({ where: { id: targetId, userId, role: "assistant" }, select: { text: true } });
    if (!reply) return { ok: false, error: "We couldn't find that reply" };
    excerpt = reply.text.slice(0, 2000);
  }

  const data = { reason, note: note || null, excerpt, client, resolvedAt: null, resolvedById: null };
  await prisma.contentReport.upsert({
    where: { userId_targetKind_targetId: { userId, targetKind, targetId } },
    create: { userId, targetKind, targetId, ...data },
    update: data,
  });
  // Tell staff about a flood (SEC-T4) without making the person wait.
  void noteContentReport(userId, REPORTS_PER_DAY);
  return { ok: true };
}
