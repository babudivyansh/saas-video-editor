import type { NextRequest } from "next/server";
import { clipLayoutRequest } from "@clipiro/shared";
import { POST as webRerender } from "@/app/api/projects/[id]/clips/[clipId]/rerender/route";
import { findOwnedClip, getClipDetail } from "@/lib/mobile/projects";
import { callWeb, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/mobile/v1/clips/:id/layout { layout } → the clip, queued (AUTO-T5).
// Re-renders the clip in another speaker layout through the web's re-render
// (reusing the clip's transcript and tracking: no new AI work). Free, within the
// web's 10-a-day per clip; a clip still rendering re-renders right after. A
// facecam layout finds the webcam itself (the hand-placed box is AutoClip's).
export const POST = withMobileAuth(async (req: NextRequest, auth, { params }: Ctx) => {
  const { id } = await params;
  const body = await parseBody(req, clipLayoutRequest);
  if (!body.ok) return body.res;
  const owned = await findOwnedClip(auth.userId, id);
  if (!owned) return mobileError(404, "Clip not found");
  const r = await callWeb(webRerender, req, { silenceSettings: { speakerMode: body.data.layout } }, "POST", { id: owned.projectId, clipId: id });
  if (r.status >= 400) return webError(r);
  return mobileJson(await getClipDetail(auth.userId, id));
});
