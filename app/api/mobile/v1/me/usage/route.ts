import type { NextRequest } from "next/server";
import { buildUsage } from "@/lib/mobile/account";
import { mobileJson, withMobileAuth } from "@/lib/mobile/http";
import { withRateLimit } from "@/lib/with-rate-limit";

// GET /api/mobile/v1/me/usage?tz=Asia/Kolkata → { days, creditsByTool }: the
// last week per day (in that time zone) and where the month's credits went.
export const GET = withRateLimit(
  withMobileAuth(async (req: NextRequest, auth) => mobileJson(await buildUsage(auth.userId, req.nextUrl.searchParams.get("tz")?.slice(0, 64) || "UTC"))),
  { limit: 60, windowSec: 60, keyBy: "user", name: "mobile:usage" },
);
