import type { NextRequest } from "next/server";
import { POST as webJoin } from "@/app/api/affiliate/join/route";
import { buildReferral } from "@/lib/mobile/account";
import { callWeb, mobileJson, webError, withMobileAuth } from "@/lib/mobile/http";
import { withRateLimit } from "@/lib/with-rate-limit";

// GET /api/mobile/v1/me/referral → { percent, link, signups, paying }; link is
// null until they join. Earnings and payouts live on the web.
export const GET = withMobileAuth(async (_req: NextRequest, auth) => mobileJson(await buildReferral(auth.userId)));

// POST /api/mobile/v1/me/referral → the same, after joining (the web's join;
// joining twice keeps the first link).
export const POST = withRateLimit(
  withMobileAuth(async (req: NextRequest, auth) => {
    const r = await callWeb(webJoin, req, {});
    return r.status >= 400 ? webError(r) : mobileJson(await buildReferral(auth.userId));
  }),
  { limit: 10, windowSec: 3600, keyBy: "user", name: "mobile:referral-join" },
);
