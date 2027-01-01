import { NextResponse } from "next/server";
import { withAdmin, parseBody } from "@/lib/admin/api";
import { auditAdminAction, auditIp } from "@/lib/admin/audit";
import { videoStudioConfigSchema } from "@/lib/admin/schemas";
import { spentTodayUsd } from "@/lib/video-studio/jobs";
import { videoStudioReport } from "@/lib/video-studio/report";
import { studioUsage } from "@/lib/video-studio/usage";
import { getVideoStudioConfig, setVideoStudioConfig } from "@/lib/video-studio/rollout";

// Video Studio controls on /admin/models: who can use it, the day's provider
// budget, and what each model made and cost over the last 30 days.
const DAYS = 30;

export const GET = withAdmin(async () => {
  const [config, spentUsd, report, usage] = await Promise.all([getVideoStudioConfig(), spentTodayUsd(), videoStudioReport(DAYS), studioUsage(DAYS)]);
  return NextResponse.json({ config, spentUsd, days: DAYS, report, usage, now: Date.now() });
});

export const PATCH = withAdmin(async (req, { admin }) => {
  const { resume, ...patch } = await parseBody(req, videoStudioConfigSchema);
  const before = await getVideoStudioConfig();
  const config = await setVideoStudioConfig({ ...patch, ...(resume ? { pausedUntil: null } : {}) });
  await auditAdminAction(admin.userId, "video_studio.config_updated", undefined, { before, after: config, ip: auditIp(req) });
  return NextResponse.json({ config });
});
