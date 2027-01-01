import { createHash } from "crypto";
import type { Prisma, VideoStudioProject } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { chargeCredits, markGenerationStatus, refundCredits } from "@/lib/credits";
import { saveToolResult } from "@/lib/tool-results";
import { TTS_MODEL } from "@/lib/voices/models";
import { resolveToolVoice, type ResolvedVoice } from "@/lib/voices/registry";
import { synthesizeVoice } from "@/utils/elevenlabs";
import { MAX_TEMPO, newsVoiceCredits, type NewsText } from "@/lib/video-studio/news";

// The voice track of a news video: made and charged once per script, voice and
// language, with the same voices and price as AI Voiceover.

export interface VoiceTrack { key: string; url: string; seconds: number; words: { word: string; start: number; end: number }[] }
/** VideoStudioProject.news: the rest of what the user wrote, and the voice made from it. */
export interface StoredNews { facts: string; headline: string; voice: string; sensitive: boolean; track?: VoiceTrack }

export const storedNews = (p: VideoStudioProject) => p.news as unknown as StoredNews;
export const newsTextOf = (p: VideoStudioProject): NewsText => {
  const n = storedNews(p);
  return { language: p.language === "hi" ? "hi" : "en", facts: n.facts, source: p.sourceText ?? "", headline: n.headline, script: p.script ?? "", voice: n.voice };
};
export const voiceKey = (n: Pick<NewsText, "script" | "voice" | "language">) => createHash("sha256").update(JSON.stringify([n.script, n.voice, n.language])).digest("hex").slice(0, 32);
/** The voice track, if it still matches the script. */
export function readyTrack(p: VideoStudioProject): VoiceTrack | null {
  const track = storedNews(p)?.track;
  return track && track.key === voiceKey(newsTextOf(p)) ? track : null;
}

/** A catalogue voice. Cloned voices aren't offered for news: one could be a public figure's. */
export async function newsVoice(userId: string, slug: string): Promise<ResolvedVoice | null> {
  const voice = slug ? await resolveToolVoice(userId, slug) : null;
  return voice?.source === "catalog" ? voice : null;
}

const CLAIM_MS = 3 * 60_000;
type Result = { ok: true } | { ok: false; error: string; status: number; code?: string };

export async function makeNewsVoice(p: VideoStudioProject, news: NewsText, voice: ResolvedVoice): Promise<Result> {
  if (!env.ELEVENLABS_API_KEY) return { ok: false, error: "Voices are temporarily unavailable. Nothing was charged.", status: 503 };
  // One at a time per video, so two clicks can't buy the same voice twice.
  const { count } = await prisma.videoStudioProject.updateMany({
    where: { id: p.id, OR: [{ voiceClaimedAt: null }, { voiceClaimedAt: { lt: new Date(Date.now() - CLAIM_MS) } }] },
    data: { voiceClaimedAt: new Date() },
  });
  if (!count) return { ok: false, error: "The voice is already being made. Try again in a moment.", status: 409 };
  const credits = newsVoiceCredits(news.script, voice.creditMultiplier);
  try {
    const charge = await chargeCredits({ userId: p.userId, amount: credits, toolSlug: "voiceover", log: { generationType: "audio", prompt: news.script, estimatedCostUsd: (news.script.length / 1000) * 0.1 * voice.creditMultiplier } });
    if (!charge.ok) return charge.reason === "insufficient_credits" ? { ok: false, error: `The voice needs ${credits} credits and you have ${charge.balance}.`, status: 402, code: "insufficient_credits" } : { ok: false, error: "Voices are temporarily unavailable. Nothing was charged.", status: 503 };
    const undo = async (error: string, status: number): Promise<Result> => {
      if (charge.generationId) void markGenerationStatus(charge.generationId, "failed");
      await refundCredits({ userId: p.userId, amount: credits, generationId: charge.generationId });
      return { ok: false, error, status };
    };
    try {
      const { audioBuffer, wordTimings } = await synthesizeVoice(news.script, voice.providerVoiceId, { languageCode: news.language, modelId: TTS_MODEL.standard });
      const seconds = (wordTimings.at(-1)?.end ?? 0) / 1000;
      if (!seconds) throw new Error("the voice came back without word timings");
      if (seconds > p.targetSeconds * MAX_TEMPO) return await undo(`This script takes ${Math.round(seconds)} seconds to read, so it doesn't fit in ${p.targetSeconds}. Shorten it. Nothing was charged.`, 422);
      const saved = await saveToolResult({ userId: p.userId, generationId: charge.generationId, toolSlug: "voiceover", source: { buffer: audioBuffer }, mimeType: "audio/mpeg", name: "News voice.mp3", durationMs: Math.round(seconds * 1000), meta: { characters: news.script.length, voiceId: news.voice, language: news.language, quality: "standard", from: "video-studio" } });
      if (!saved.url) throw new Error("the voice couldn't be stored");
      const track: VoiceTrack = { key: voiceKey(news), url: saved.url, seconds, words: wordTimings.map((w) => ({ word: w.word, start: w.start, end: w.end })) };
      await prisma.videoStudioProject.update({ where: { id: p.id }, data: { voiceAssetId: saved.assetId, news: { ...storedNews(p), track } as unknown as Prisma.InputJsonValue } });
      if (charge.generationId) void markGenerationStatus(charge.generationId, "completed");
      return { ok: true };
    } catch (e) {
      logger.error("video-studio", `news voice for ${p.id} failed`, e);
      return await undo("The voice wasn't made. Nothing was charged. Try again.", 502);
    }
  } finally {
    await prisma.videoStudioProject.update({ where: { id: p.id }, data: { voiceClaimedAt: null } }).catch(() => {});
  }
}
