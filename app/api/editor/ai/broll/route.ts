import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { generateImageBroll, falConfigured } from "@/lib/autoclip-ai/broll-generate";
import { getAutoClipAiConfig } from "@/lib/autoclip-ai/config";
import { AiBudget } from "@/lib/autoclip-ai/budget";
import { REFRAME_ASPECTS, type ReframeAspect } from "@/lib/reframe";
import { saveResultAsset, startEditorJob, EditorAiError } from "@/lib/editor/ai-jobs";
import { BROLL_CREDITS, BROLL_MAX_SEC, BROLL_MIN_SEC } from "@/lib/editor/ai-video-pricing";

// POST /api/editor/ai/broll { text, aspect, durationSec, prompt?, idempotencyKey? }
//
// Editor Phase 7: a generated B-roll cutaway for a stretch of the transcript,
// made exactly like AutoClip's (lib/autoclip-ai/broll-generate.ts: a fal still
// for the sentence, then a slow camera move in ffmpeg). The editor places the
// new Asset on an overlay lane over that range. Answers 202 { jobId }.

export const maxDuration = 60;

const MAX_TEXT = 600;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 200) : "";
  if (!text && !prompt) return NextResponse.json({ error: "Pick some captions (or describe the shot) first." }, { status: 400 });
  if (!REFRAME_ASPECTS.includes(body.aspect as ReframeAspect)) return NextResponse.json({ error: "aspect must be 9:16, 16:9, 1:1 or 4:5" }, { status: 400 });
  const aspect = body.aspect as ReframeAspect;
  const durationSec = Number(body.durationSec);
  if (!Number.isFinite(durationSec) || durationSec <= 0) return NextResponse.json({ error: "durationSec must be a positive number" }, { status: 400 });
  if (!falConfigured()) return NextResponse.json({ error: "B-roll generation isn't available right now." }, { status: 503 });
  const seconds = Math.min(BROLL_MAX_SEC, Math.max(BROLL_MIN_SEC, durationSec));

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "editor-broll",
    amount: BROLL_CREDITS,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "B-roll",
    log: { generationType: "video", prompt: (prompt || text).slice(0, 500) },
    run: async ({ generationId, progress }) => {
      const cfg = await getAutoClipAiConfig();
      progress(10);
      const s3Url = await generateImageBroll({
        queries: prompt ? [prompt] : [],
        sentence: text || prompt,
        aspect,
        // generateImageBroll pads 0.3 s on; the editor trims to the range.
        durationSec: seconds,
        userId: auth.userId,
        projectId: "editor",
        clip: 0,
        cfg,
        budget: new AiBudget(cfg.unitCostUsd.falImage),
      });
      if (!s3Url) throw new EditorAiError("The B-roll couldn't be generated. Your credits were refunded — try again or reword the shot.");
      progress(90);
      const assetId = await saveResultAsset({
        userId: auth.userId, generationId, toolSlug: "editor-broll", source: { s3Url }, mimeType: "video/mp4",
        name: `B-roll · ${(prompt || text).slice(0, 40).replace(/[^\w\s-]/g, "").trim() || "cutaway"}.mp4`,
        durationMs: Math.round((seconds + 0.3) * 1000),
        meta: { from: "editor", aspect },
      });
      return { assetId };
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "editor:ai-broll" });
