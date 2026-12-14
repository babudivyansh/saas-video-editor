import { NextResponse } from "next/server";
import { REPORTS_PER_DAY, contentReportRequest } from "@clipiro/shared";
import { reportAiResult } from "@/lib/ai-reports";
import { parseBody, withApi } from "@/lib/api-handler";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/reports { targetId, reason, note? } → reports a Clipiro
// AI reply from the web chat. The rules are in lib/ai-reports.ts.
const request = contentReportRequest.omit({ targetKind: true });

export const POST = withRateLimit(
  withApi(async (req, { auth }) => {
    const body = await parseBody(req, request);
    const out = await reportAiResult(auth.userId, "web", { ...body, targetKind: "reply" });
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error }, { status: 404 });
  }),
  { limit: REPORTS_PER_DAY, windowSec: 24 * 60 * 60, keyBy: "user", name: "assistant:reports" },
);
