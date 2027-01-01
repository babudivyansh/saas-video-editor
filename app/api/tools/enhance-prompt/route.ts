import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { env } from "@/lib/env";
import { withRateLimit } from "@/lib/with-rate-limit";
import { getAuthUser } from "@/lib/auth";
import { generateWithOverloadFallback, isGeminiOverloaded, isTimeout } from "@/lib/gemini-overload";
import { AI_PRIMARY_MODEL, AI_FALLBACK_MODEL } from "@/lib/autoclip-ai/gemini";
import { logger } from "@/lib/logger";
import { MAX_PROMPT_CHARS as MAX_VIDEO_PROMPT_CHARS } from "@/lib/video-studio/settings";
import { geminiText, GeminiBlockedError, GEMINI_BLOCKED_MESSAGE } from "@/lib/gemini-text";

// An image prompt, not an essay. Without a cap this was a free, general-purpose
// LLM endpoint for anyone who could rotate IPs.
const MAX_PROMPT_CHARS = 1000;

export const maxDuration = 30;

// Uses Gemini to rewrite a short image prompt into a detailed, vivid description
// that produces better results from image generation models.
async function handlePOST(req: NextRequest) {
  // Signed-in only: generating the image needs an account anyway, and an
  // anonymous Gemini proxy is the one thing this route must not be.
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Sign in to enhance prompts" }, { status: 401 });

  if (!env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "Prompt enhancement not configured" }, { status: 503 });
  }

  let prompt = "";
  let video = false;
  try {
    const body = await req.json();
    prompt = (body.prompt ?? "").trim();
    video = body.kind === "video";
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!prompt) return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
  const maxChars = video ? MAX_VIDEO_PROMPT_CHARS : MAX_PROMPT_CHARS;
  if (prompt.length > maxChars) {
    return NextResponse.json({ error: `Keep the prompt under ${maxChars} characters` }, { status: 400 });
  }

  const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);

  const instruction = video
    ? `You write prompts for AI video models. Rewrite the request below as one clear English prompt for a single short shot, at most 90 words. Say who or what is in it, the action, the place, the light, the camera movement and the sounds. Keep the subject and intent identical, and keep any quoted speech exactly as written, in its own language. Don't add real people's names, brands, on-screen text or extra scenes. Return ONLY the prompt.\n\nRequest: ${prompt}`
    : `You are an expert AI image prompt engineer. Rewrite the following image prompt to be more detailed, vivid, and descriptive. Add specific details about lighting, style, atmosphere, colors, and composition. Keep the core subject and intent identical. Return ONLY the enhanced prompt text — no explanations, no quotes, no prefixes.\n\nOriginal prompt: ${prompt}`;
  // No try/catch here used to mean a blocked prompt or a Gemini timeout was an
  // unhandled 500 (CLIPIRO-WEB-13).
  try {
    // A 503 "high demand" on the primary (Sentry CLIPIRO-WEB-21) moves to the
    // lighter fallback model. Worst case 8s + 2s + 8s on the primary, then
    // one 8s try on the fallback: 26s, inside maxDuration (30s).
    const result = await generateWithOverloadFallback({
      call: (name, signal) => genAI.getGenerativeModel({ model: name }).generateContent(instruction, { signal }),
      primary: AI_PRIMARY_MODEL,
      fallback: AI_FALLBACK_MODEL,
      timeoutMs: 8_000,
      primaryBackoffMs: [2_000],
      fallbackBackoffMs: [],
      onFallback: () => logger.warn("enhance-prompt", `${AI_PRIMARY_MODEL} busy, using ${AI_FALLBACK_MODEL}`),
    });
    const enhanced = geminiText(result).trim();
    if (!enhanced) throw new Error("empty response");
    return NextResponse.json({ prompt: video ? enhanced.slice(0, maxChars) : enhanced });
  } catch (err) {
    if (err instanceof GeminiBlockedError) {
      logger.warn("enhance-prompt", "blocked by Gemini", { reason: err.reason });
      return NextResponse.json({ error: GEMINI_BLOCKED_MESSAGE }, { status: 422 });
    }
    // Both models busy is Google's capacity, not a fault of ours: a warning.
    (isGeminiOverloaded(err) || isTimeout(err) ? logger.warn : logger.error)("enhance-prompt", "enhancement failed", err);
    return NextResponse.json({ error: "Couldn't enhance the prompt just now. Please try again." }, { status: 502 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 3600, keyBy: "user", name: "enhance-prompt" });
