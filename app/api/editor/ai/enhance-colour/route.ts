import { NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getAuthUser } from "@/lib/auth";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { measureColorStats } from "@/utils/ffmpeg-render";
import { logger } from "@/lib/logger";
import { FILTER_PRESETS, type FilterPreset } from "@/lib/editor/types";
import { averageStats, autoEnhanceAdjust } from "@/lib/editor/color-match";
import { loadOwnedAsset, parseClipRange } from "@/lib/editor/ai-jobs";

// POST /api/editor/ai/enhance-colour { assetId, srcIn, duration, speed?, filter? }
//
// Editor Phase 7: Auto-enhance colour. Measures the part of the clip that is
// on the timeline (after its filter preset) the way Match colours does
// (app/api/editor/color-match), and answers the fine-tune that lifts it
// toward a well-exposed, neutral look (autoEnhanceAdjust). Free: one short
// ffmpeg pass on a 320px copy, no provider. The editor applies it as an
// ordinary, undoable fine-tune; nothing new is rendered, so no new Asset.

const SAMPLE_SEC = 10;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const range = parseClipRange(body, 24 * 60 * 60);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  let filter: FilterPreset | undefined;
  if (body.filter != null) {
    if (typeof body.filter !== "string" || !(body.filter in FILTER_PRESETS)) return NextResponse.json({ error: "unknown filter" }, { status: 400 });
    filter = body.filter as FilterPreset;
  }
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });

  try {
    const span = Math.min(range.durationSec, SAMPLE_SEC);
    const startSec = range.srcIn + Math.max(0, (range.durationSec - span) / 2);
    const look = filter && FILTER_PRESETS[filter].ffmpeg ? [FILTER_PRESETS[filter].ffmpeg as string] : [];
    const stats = averageStats(await measureColorStats(await getAssetReadUrl(asset.s3Key, 600), { startSec, durationSec: span, look }));
    if (!stats) return NextResponse.json({ error: "Couldn't read any frames from this clip." }, { status: 422 });
    return NextResponse.json({ adjust: autoEnhanceAdjust(stats), measured: stats });
  } catch (err) {
    logger.error("editor-enhance-colour", "colour measurement failed", err);
    return NextResponse.json({ error: "Couldn't measure the clip's colours — try again." }, { status: 500 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 60, keyBy: "user", name: "editor:ai-enhance-colour" });
