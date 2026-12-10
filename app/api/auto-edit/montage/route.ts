import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getToolConfig } from "@/lib/tool-config";
import { parseMontageRequest } from "@/lib/auto-edit/montage-formats";
import { startMontage } from "@/lib/auto-edit/start-montage";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";

// POST /api/auto-edit/montage { format, assetIds, labels?, title? }
//
// Autopilot's Trend montage (Release 3): 2-20 of the user's clips or photos
// cut to the beat in one of the montage formats (lib/auto-edit/montage-formats.ts).
// Charged as Clip Minutes for the output + MONTAGE_CREDITS under the project's
// refId; queued on the auto-edit queue; progress and the result come from
// GET /api/auto-edit?projectId= like any edit.

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  const parsed = parseMontageRequest(body);
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400 });
  if (!(await getToolConfig("auto-edit")).enabled) {
    return NextResponse.json({ error: "Autopilot is temporarily unavailable." }, { status: 503 });
  }
  return startMontage({ userId: auth.userId, ...parsed });
}

export const POST = withRateLimit(handlePOST, { limit: 5, windowSec: 60, keyBy: "user", name: "auto-edit:montage" });
