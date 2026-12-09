import type { NextRequest } from "next/server";
import { REPORTS_PER_DAY, contentReportRequest } from "@clipiro/shared";
import { mobileError, mobileJson, parseBody, withMobileAuth } from "@/lib/mobile/http";
import { prisma } from "@/lib/prisma";
import { noteContentReport } from "@/lib/admin/staff-alerts";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/mobile/v1/reports { targetKind, targetId, reason, note? } →
// reports an AI result (SEC-T3, Play's AI-generated content policy). The
// target must be the reporter's own: an asset, a clip of their project, or an
// Assistant reply to them. Reporting the same thing again updates the report
// and reopens it. Admins see it under Content review → "Reported"; a flood
// of reports emails staff (SEC-T4, lib/admin/staff-alerts.ts).
export const POST = withRateLimit(
  withMobileAuth(async (req: NextRequest, auth) => {
    const body = await parseBody(req, contentReportRequest);
    if (!body.ok) return body.res;
    const { targetKind, targetId, reason, note } = body.data;

    let excerpt: string | null = null;
    if (targetKind === "asset") {
      const owned = await prisma.asset.findFirst({ where: { id: targetId, userId: auth.userId }, select: { id: true } });
      if (!owned) return mobileError(404, "We couldn't find that result");
    } else if (targetKind === "clip") {
      const owned = await prisma.clip.findFirst({ where: { id: targetId, project: { userId: auth.userId } }, select: { id: true } });
      if (!owned) return mobileError(404, "We couldn't find that clip");
    } else {
      const reply = await prisma.assistantMessage.findFirst({ where: { id: targetId, userId: auth.userId, role: "assistant" }, select: { text: true } });
      if (!reply) return mobileError(404, "We couldn't find that reply");
      excerpt = reply.text.slice(0, 2000);
    }

    const data = { reason, note: note || null, excerpt, resolvedAt: null, resolvedById: null };
    await prisma.contentReport.upsert({
      where: { userId_targetKind_targetId: { userId: auth.userId, targetKind, targetId } },
      create: { userId: auth.userId, targetKind, targetId, client: "android", ...data },
      update: data,
    });
    // Tell staff about a flood (SEC-T4) without making the person wait.
    void noteContentReport(auth.userId, REPORTS_PER_DAY);
    return mobileJson({ ok: true as const });
  }),
  { limit: REPORTS_PER_DAY, windowSec: 24 * 60 * 60, keyBy: "user", name: "mobile:reports" },
);
