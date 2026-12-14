import type { NextRequest } from "next/server";
import { REPORTS_PER_DAY, contentReportRequest } from "@clipiro/shared";
import { reportAiResult } from "@/lib/ai-reports";
import { mobileError, mobileJson, parseBody, withMobileAuth } from "@/lib/mobile/http";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/mobile/v1/reports { targetKind, targetId, reason, note? } →
// reports an AI result from the app. The rules are in lib/ai-reports.ts.
export const POST = withRateLimit(
  withMobileAuth(async (req: NextRequest, auth) => {
    const body = await parseBody(req, contentReportRequest);
    if (!body.ok) return body.res;
    const out = await reportAiResult(auth.userId, "android", body.data);
    return out.ok ? mobileJson({ ok: true as const }) : mobileError(404, out.error);
  }),
  { limit: REPORTS_PER_DAY, windowSec: 24 * 60 * 60, keyBy: "user", name: "mobile:reports" },
);
