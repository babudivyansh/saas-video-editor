import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getMediaDimensions } from "@/utils/ffmpeg-render";
import { computeCropKeyframesForClip, cropSizeFrac, simplifyKeyframes, REFRAME_ASPECTS, type ReframeAspect, type FaceTimelineResult } from "@/lib/reframe";
import { smoothKeyframePath, CAMERA_PATH_DEFAULTS } from "@/lib/autoclip-ai/camera-path";
import { detectFacesLocal } from "@/lib/face-detect-local";
import { detectFacesWithGemini } from "@/lib/face-detect-gemini";
import { loadOwnedAsset, parseClipRange, cutSourceRange, jobTempDir, startEditorJob, EditorAiError } from "@/lib/editor/ai-jobs";
import { cropToFocusKeyframes } from "@/lib/editor/reframe-focus";
import { MAX_FOCUS_KEYFRAMES } from "@/lib/editor/types";
import { REFRAME_CREDITS, REFRAME_MAX_SEC } from "@/lib/editor/ai-video-pricing";

// POST /api/editor/ai/reframe { assetId, srcIn, duration, speed?, aspect, idempotencyKey? }
//
// Editor Phase 7: Smart reframe. Finds the faces in the part of the clip that
// is on the timeline (AutoClip's detectors: YuNet on our CPU, Gemini frames
// as the fallback), builds AutoClip's crop path for the project's aspect,
// smooths it like a camera operator (camera-path.ts), and returns it as focus
// keyframes. Nothing new is rendered: the editor writes the keyframes onto
// the clip as one undo step. Answers 202 { jobId }; the keyframes come back
// as result.focusKeyframes.

export const maxDuration = 60;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  if (!REFRAME_ASPECTS.includes(body.aspect as ReframeAspect)) {
    return NextResponse.json({ error: "Pick a fixed project shape (9:16, 16:9, 1:1 or 4:5) to reframe for." }, { status: 400 });
  }
  const aspect = body.aspect as ReframeAspect;
  const range = parseClipRange(body, REFRAME_MAX_SEC);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "smart-reframe",
    amount: REFRAME_CREDITS,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Smart reframe",
    log: { generationType: "utility" },
    run: async ({ progress }) => {
      const tmp = jobTempDir("reframe");
      try {
        const cut = path.join(tmp.dir, "in.mp4");
        await cutSourceRange(asset, range, cut);
        progress(15);
        const { w: srcW, h: srcH } = await getMediaDimensions(cut);
        if (!srcW || !srcH) throw new EditorAiError("Couldn't read this clip's frames. Your credits were refunded.");
        const win = cropSizeFrac(aspect, srcW, srcH);
        if (win.w >= 0.999 && win.h >= 0.999) throw new EditorAiError("This clip already has the project's shape — there's nothing to reframe. Your credits were refunded.");

        let faces: FaceTimelineResult = await detectFacesLocal(cut, [{ start: 0, end: range.durationSec }], range.durationSec, srcW, srcH);
        progress(60);
        if (faces.failure || faces.boxes.length === 0) faces = await detectFacesWithGemini(cut, range.durationSec);
        progress(85);
        if (faces.boxes.length === 0) {
          throw new EditorAiError(faces.failure
            ? "Face detection isn't available right now. Your credits were refunded — try again in a minute."
            : "No faces found in this clip, so there's nothing to follow. Your credits were refunded.");
        }

        // The plain pan path first (one window size, like the editor's fill);
        // it gives up on a face that barely moves, where the advanced path
        // still answers with where it is.
        const crop = computeCropKeyframesForClip(faces.boxes, 0, range.durationSec, aspect, srcW, srcH, { smartAutoReframe: false })
          ?? computeCropKeyframesForClip(faces.boxes, 0, range.durationSec, aspect, srcW, srcH, {});
        if (!crop || crop.length === 0) throw new EditorAiError("No steady face to follow in this clip. Your credits were refunded.");
        const smooth = smoothKeyframePath(crop, CAMERA_PATH_DEFAULTS);
        const focusKeyframes = cropToFocusKeyframes(simplifyKeyframes(smooth, undefined, MAX_FOCUS_KEYFRAMES), win, range.speed);
        return { result: { focusKeyframes, faces: faces.boxes.length } };
      } finally {
        tmp.done();
      }
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "editor:ai-reframe" });
