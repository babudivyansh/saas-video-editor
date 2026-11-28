import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { takeFairUse } from "@/lib/fair-use";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { withRateLimit } from "@/lib/with-rate-limit";
import { isSupportedCaptionLanguage, translateTranscript } from "@/lib/caption-translate";
import type { WordTiming } from "@/utils/elevenlabs";

// POST /api/editor/ai/translate-captions { targetLang, words: [{ word, start, end }] }
//
// Editor Phase 7: translates every caption on the timeline at once (the
// editor could only translate one cue at a time). The client sends the
// captions' words with timeline times in ms; this returns translated words
// over the same time spans (lib/caption-translate.ts — the same code AutoClip
// clips use, which keeps each batch's span exactly). Free, under the editor's
// daily AI fair-use allowance like the other AI text tools.

const MAX_WORDS = 6000;

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { targetLang?: string; words?: unknown } | null;
  const targetLang = body?.targetLang ?? "";
  if (!isSupportedCaptionLanguage(targetLang)) return NextResponse.json({ error: "That language isn't supported for captions yet" }, { status: 400 });
  if (!Array.isArray(body?.words) || body.words.length === 0) return NextResponse.json({ error: "No captions to translate" }, { status: 400 });
  if (body.words.length > MAX_WORDS) return NextResponse.json({ error: `Too many words (max ${MAX_WORDS})` }, { status: 400 });
  const words: WordTiming[] = [];
  for (const w of body.words as { word?: unknown; start?: unknown; end?: unknown }[]) {
    if (typeof w?.word !== "string" || typeof w.start !== "number" || typeof w.end !== "number" || !(w.end >= w.start) || w.start < 0) {
      return NextResponse.json({ error: "Invalid word timing" }, { status: 400 });
    }
    words.push({ word: w.word.slice(0, 80), start: w.start, end: w.end });
  }
  if (!env.GEMINI_API_KEY) return NextResponse.json({ error: "Translation is not configured on this server" }, { status: 503 });

  const use = await takeFairUse(auth.userId, "editor-ai-text", await getUserTier(auth.userId));
  if (!use.allowed) return NextResponse.json({ error: use.message }, { status: 429 });

  try {
    const translated = await translateTranscript(words, targetLang);
    return NextResponse.json({ words: translated });
  } catch (err) {
    logger.error("editor-translate-captions", `to ${targetLang} failed`, err);
    return NextResponse.json({ error: "Translation failed — try again" }, { status: 500 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 6, windowSec: 60, keyBy: "user", name: "editor:translate-captions" });
