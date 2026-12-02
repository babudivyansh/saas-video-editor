import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { env } from "@/lib/env";
import { checkModelAccess } from "@/lib/credits";
import { subtitleRemoverCredits, SUBTITLE_REMOVER_MAX_SEC } from "@/lib/subtitle-remover-pricing";
import { PIAPI_MAX_SEC } from "@/lib/subtitle-remover/piapi";
import { displayFrameSize, findCaptionBands, encodePatched, runAiErase, type SubtitleJobContext } from "@/lib/subtitle-remover/process";
import { loadOwnedAsset, parseClipRange, cutSourceRange, jobTempDir, saveResultAsset, startEditorJob, EditorAiError } from "@/lib/editor/ai-jobs";

// POST /api/editor/ai/remove-subtitles { assetId, srcIn, duration, speed?, mode?: "bottom" | "auto", idempotencyKey? }
//
// Editor Phase 7: the Subtitle Remover tool on the part of a clip that is on
// the timeline, without the browser downloading and re-uploading the video.
// Same processing (lib/subtitle-remover/process.ts), price and Pro gate as
// the tool page. "bottom" finds captions in the lower third (OCR + patch);
// "auto" erases text anywhere (PiAPI). Answers 202 { jobId }.

export const maxDuration = 60;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const mode = body.mode === "auto" ? "auto" : "bottom";
  const range = parseClipRange(body, mode === "auto" ? PIAPI_MAX_SEC : SUBTITLE_REMOVER_MAX_SEC);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  if (mode === "auto" && range.durationSec < 1) return NextResponse.json({ error: "AI erase needs at least 1 second of video." }, { status: 400 });
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });
  if (mode === "bottom" && !env.FAL_KEY) return NextResponse.json({ error: "Automatic caption finding isn't available right now." }, { status: 503 });
  if (mode === "auto" && !env.PIAPI_API_KEY) return NextResponse.json({ error: "AI erase isn't available right now." }, { status: 503 });

  const access = await checkModelAccess(auth.userId, { allowedTiers: ["pro", "studio"] });
  if (!access.allowed) {
    return NextResponse.json({ error: `Subtitle removal requires the ${access.requiredTier} plan or higher.`, requiredTier: access.requiredTier, upgradeUrl: "/pricing" }, { status: 403 });
  }

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "subtitle-remover",
    amount: subtitleRemoverCredits(range.durationSec, mode),
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Subtitle removal",
    log: { generationType: "video" },
    run: async ({ generationId, progress }) => {
      const tmp = jobTempDir("subs");
      try {
        const input = path.join(tmp.dir, "in.mp4");
        const output = path.join(tmp.dir, "out.mp4");
        await cutSourceRange(asset, range, input);
        progress(5);
        // No cancel button in the editor: a job runs to the end (or fails and refunds).
        const ctx: SubtitleJobContext = { userId: auth.userId, jobId: generationId, setProgress: progress, isCancelled: () => false };
        if (mode === "auto") {
          await runAiErase(ctx, input, output, range.durationSec, tmp.dir);
        } else {
          const frame = await displayFrameSize(input, tmp.dir);
          if (!frame) throw new EditorAiError("Couldn't read a frame from this clip. Your credits were refunded.");
          const regions = await findCaptionBands(ctx, input, range.durationSec, frame, tmp.dir);
          // Nothing found: no new file, and (via the failure path) no charge.
          if (!regions || regions.length === 0) throw new EditorAiError("No captions found in the bottom of this clip — nothing was changed and your credits were refunded. Try “Anywhere”.");
          await encodePatched(ctx, input, output, regions, range.durationSec, 50);
        }
        if (!fs.existsSync(output)) throw new Error("subtitle removal produced no file");
        const assetId = await saveResultAsset({
          userId: auth.userId, generationId, toolSlug: "subtitle-remover", source: { filePath: output }, mimeType: "video/mp4",
          name: `${asset.name.replace(/\.[^.]+$/, "")} (no subtitles).mp4`, durationMs: Math.round(range.durationSec * 1000),
          meta: { from: "editor", mode, sourceAssetId: asset.id },
        });
        return { assetId, result: { srcInOffset: range.srcIn } };
      } finally {
        tmp.done();
      }
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 6, windowSec: 60, keyBy: "user", name: "editor:ai-remove-subtitles" });
