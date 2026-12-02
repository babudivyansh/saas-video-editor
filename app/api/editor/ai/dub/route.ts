import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { env } from "@/lib/env";
import { tierAtLeast } from "@/lib/plans/tiers";
import { TOOL_COSTS } from "@/lib/tool-costs";
import { getAutoClipPricing } from "@/lib/autoclip-pipeline";
import { computeDubCost } from "@/lib/autoclip-dub";
import { startDubbing, getDubbingStatus, getDubbedAudio } from "@/utils/elevenlabs";
import { DUB_LANGUAGES } from "@/lib/languages";
import { loadOwnedAsset, parseClipRange, cutSourceRange, stageForProvider, jobTempDir, saveResultAsset, startEditorJob, EditorAiError } from "@/lib/editor/ai-jobs";
import { DUB_MAX_SEC } from "@/lib/editor/ai-video-pricing";

// POST /api/editor/ai/dub { assetId, srcIn, duration, targetLang, idempotencyKey? }
//
// Editor Phase 7: dubs the part of a video clip that is on the timeline into
// another language with ElevenLabs Dubbing — the same provider, per-minute
// price (AutoClip's dubPerMinute) and Pro gate as AutoClip's clip dubs
// (lib/autoclip-dub.ts). The dubbed voice track comes back as a new audio
// Asset; the editor lays it under the clip and mutes the clip's own sound in
// one undo step. Answers 202 { jobId }.

export const maxDuration = 60;

const POLL_MS = 10_000;
const DUB_TIMEOUT_MS = 20 * 60 * 1000;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const targetLang = typeof body.targetLang === "string" ? body.targetLang : "";
  const lang = DUB_LANGUAGES.find((l) => l.code === targetLang);
  if (!lang) return NextResponse.json({ error: "Pick a language to dub into." }, { status: 400 });
  const range = parseClipRange(body, DUB_MAX_SEC);
  if (typeof range === "string") return NextResponse.json({ error: range }, { status: 400 });
  // The dubbed voice follows the source's timing; a sped-up clip would drift.
  if (range.speed !== 1) return NextResponse.json({ error: "Set the clip back to 1× speed to dub it." }, { status: 400 });
  const asset = await loadOwnedAsset(auth.userId, body.assetId, ["video"]);
  if (!asset) return NextResponse.json({ error: "Video not found" }, { status: 404 });
  if (!env.ELEVENLABS_API_KEY) return NextResponse.json({ error: "Dubbing isn't available right now." }, { status: 503 });

  const requiredTier = TOOL_COSTS["clip-dub"].requiredTier;
  if (requiredTier && !tierAtLeast(await getUserTier(auth.userId), requiredTier)) {
    return NextResponse.json({ error: `Dubbing requires the ${requiredTier} plan or higher.`, requiredTier, upgradeUrl: "/pricing" }, { status: 403 });
  }
  const pricing = await getAutoClipPricing();
  const credits = computeDubCost(range.durationSec, pricing.dubPerMinute);

  return startEditorJob({
    userId: auth.userId,
    toolSlug: "clip-dub",
    amount: credits,
    idempotencyKey: body.idempotencyKey as string | undefined,
    label: "Dubbing",
    log: { generationType: "audio", estimatedCostUsd: (Math.ceil(range.durationSec / 60) || 1) * (TOOL_COSTS["clip-dub"].costUsd ?? 0.5) },
    run: async ({ generationId, progress }) => {
      const tmp = jobTempDir("dub");
      try {
        const cut = path.join(tmp.dir, "in.mp4");
        await cutSourceRange(asset, range, cut);
        progress(10);
        const staged = await stageForProvider(auth.userId, cut, "video/mp4");
        let dubbingId: string;
        try {
          ({ dubbingId } = await startDubbing(staged.url, lang.code));
          // ElevenLabs fetches the source when the job starts; poll until it's done.
          const started = Date.now();
          for (;;) {
            await new Promise((r) => setTimeout(r, POLL_MS));
            const status = await getDubbingStatus(dubbingId);
            if (status === "dubbed") break;
            if (status === "failed") throw new EditorAiError("The dub failed at the provider. Your credits were refunded.");
            const elapsed = Date.now() - started;
            if (elapsed > DUB_TIMEOUT_MS) throw new EditorAiError("The dub took too long. Your credits were refunded — please try again.");
            progress(15 + 70 * (1 - Math.exp(-elapsed / (3 * 60 * 1000))));
          }
        } finally {
          await staged.remove();
        }
        progress(90);
        const audio = await getDubbedAudio(dubbingId, lang.code);
        const assetId = await saveResultAsset({
          userId: auth.userId, generationId, toolSlug: "editor-dub", source: { buffer: audio }, mimeType: "audio/mpeg",
          name: `${asset.name.replace(/\.[^.]+$/, "")} (${lang.label}).mp3`, durationMs: Math.round(range.durationSec * 1000),
          meta: { from: "editor", targetLang: lang.code, sourceAssetId: asset.id },
        });
        return { assetId, result: { targetLang: lang.code, label: lang.label } };
      } finally {
        tmp.done();
      }
    },
  });
}

export const POST = withRateLimit(handlePOST, { limit: 4, windowSec: 60, keyBy: "user", name: "editor:ai-dub" });
