import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { cronSecretMatches } from "@/lib/cron-auth";
import { sweepVideoJobs } from "@/lib/video-studio/jobs";
import { sweepJoins } from "@/lib/video-studio/projects";
import { withCronTracking } from "@/lib/cron-tracking";

// Moves every running Video Studio clip along: lib/video-studio/jobs.ts.
//   GET /api/cron/video-studio-sweep   Authorization: Bearer <CRON_SECRET>
// Every minute (ops/crontab, lib/cron-schedule.ts).

async function handleGET(req: NextRequest) {
  const secret = env.CRON_SECRET;
  if (!secret || !cronSecretMatches(req, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await sweepVideoJobs();
  return NextResponse.json({ ...result, joins: await sweepJoins() });
}

// Records when the run finished and whether it succeeded (lib/cron-tracking.ts).
export const GET = withCronTracking("video-studio-sweep", handleGET);
