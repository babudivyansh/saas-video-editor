import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { synthesizeVoice } from "@/utils/elevenlabs";
import { resolveToolVoice } from "@/lib/voices/registry";
import { chargeCredits, refundCredits, markGenerationStatus } from "@/lib/credits";
import { voiceoverCredits, type VoiceoverQuality } from "@/lib/audio-pricing";
import { TTS_MODEL, VOICEOVER_MAX_CHARS, normalizeTtsLanguage } from "@/lib/voices/models";
import { withRateLimit } from "@/lib/with-rate-limit";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { saveToolResult } from "@/lib/tool-results";
import { prisma } from "@/lib/prisma";
import { serializeOneAsset } from "@/lib/asset-serialize";

// POST /api/editor/ai/voiceover { text, voiceId, language?, quality?, idempotencyKey? }
//
// Editor Phase 6: the editor's Voiceover tab. The same voices, price and
// provider call as the AI Voiceover tool (app/api/tools/voiceover), but
// answered in one request because the editor needs the result to place on
// the timeline: the new audio Asset, plus word timings straight from the
// TTS call (with-timestamps), which the editor turns into caption cues that
// match the voice exactly.

export const maxDuration = 120;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    text?: string;
    voiceId?: string;
    language?: string;
    quality?: string;
    idempotencyKey?: string;
  } | null;
  if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

  const text = (body.text ?? "").trim();
  if (!text) return NextResponse.json({ error: "Write a script first." }, { status: 400 });
  if (text.length > VOICEOVER_MAX_CHARS) {
    return NextResponse.json({ error: `Script is too long (max ${VOICEOVER_MAX_CHARS.toLocaleString()} characters).` }, { status: 400 });
  }
  const language = normalizeTtsLanguage(body.language);
  if (!language) return NextResponse.json({ error: "That language isn't supported." }, { status: 400 });
  const quality: VoiceoverQuality = body.quality === "studio" ? "studio" : "standard";

  const voice = await resolveToolVoice(auth.userId, (body.voiceId ?? "").trim());
  if (!voice) return NextResponse.json({ error: "Choose a voice from the list." }, { status: 400 });
  if (!env.ELEVENLABS_API_KEY) return NextResponse.json({ error: "Voice generation is not configured" }, { status: 503 });

  const creditCost = voiceoverCredits(text.length, quality, voice.creditMultiplier);
  const charge = await chargeCredits({
    userId: auth.userId,
    amount: creditCost,
    toolSlug: "voiceover",
    idempotencyKey: body.idempotencyKey,
    log: { generationType: "audio", prompt: text, estimatedCostUsd: (text.length / 1000) * (quality === "studio" ? 0.2 : 0.1) * voice.creditMultiplier },
  });
  if (!charge.ok) {
    if (charge.reason === "tool_disabled") return NextResponse.json({ error: "Voiceover generation is temporarily disabled." }, { status: 503 });
    return NextResponse.json({ error: `Not enough credits (needs ${creditCost}).`, code: "insufficient_credits" }, { status: 402 });
  }
  // A key we've already charged: that request's voiceover was (or is being)
  // made. Generating again here would be a free voiceover.
  if (charge.replay) {
    return NextResponse.json({ error: "This voiceover was already requested.", code: "duplicate_request" }, { status: 409 });
  }

  try {
    const { audioBuffer, wordTimings } = await synthesizeVoice(text, voice.providerVoiceId, { languageCode: language, modelId: TTS_MODEL[quality] });
    const durationMs = wordTimings.length ? wordTimings[wordTimings.length - 1]!.end : 0;
    const name = `${text.slice(0, 40).replace(/[^\w\s-]/g, "").trim() || "voiceover"}.mp3`;
    const saved = await saveToolResult({
      userId: auth.userId,
      generationId: charge.generationId,
      toolSlug: "voiceover",
      source: { buffer: audioBuffer },
      mimeType: "audio/mpeg",
      name,
      durationMs,
      meta: { characters: text.length, voiceId: body.voiceId, language, quality, from: "editor" },
    });
    const row = saved.assetId ? await prisma.asset.findFirst({ where: { id: saved.assetId, userId: auth.userId } }) : null;
    if (!row) throw new Error("The voiceover was generated but couldn't be saved to your library");
    if (charge.generationId) void markGenerationStatus(charge.generationId, "completed");
    return NextResponse.json({
      asset: await serializeOneAsset(row),
      durationSec: durationMs / 1000,
      // Provider milliseconds, from the start of the audio.
      words: wordTimings.map((w) => ({ word: w.word, start: w.start, end: w.end })),
      creditsCharged: creditCost,
    });
  } catch (err) {
    if (charge.generationId) void markGenerationStatus(charge.generationId, "failed");
    await refundCredits({ userId: auth.userId, amount: creditCost, generationId: charge.generationId }).catch(() => {});
    logger.error("editor-voiceover", "failed", err);
    return NextResponse.json({ error: "The voiceover couldn't be generated. Your credits were refunded." }, { status: 500 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "editor:ai-voiceover" });
