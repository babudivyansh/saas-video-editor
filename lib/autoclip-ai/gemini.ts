// One Gemini JSON call, shared by the AutoClip AI stages (edit plan, B-roll
// ranking, scene vision). Same models and overload fallback as the clip pick
// (lib/autoclip-pipeline.ts), so a saturated 2.5 Flash degrades to Flash-Lite
// here too, and every answer is validated with zod before anything uses it —
// a model that drifts off-schema produces "no decision", never a bad render.

import { GoogleGenerativeAI, type Part } from "@google/generative-ai";
import type { z } from "zod";
import { env } from "@/lib/env";
import { GEMINI_TEXT_FALLBACK_MODEL, GEMINI_TEXT_MODEL, generateWithOverloadFallback } from "@/lib/gemini-overload";
import { logger } from "@/lib/logger";

export const AI_PRIMARY_MODEL = GEMINI_TEXT_MODEL;
export const AI_FALLBACK_MODEL = GEMINI_TEXT_FALLBACK_MODEL;

export function geminiConfigured(): boolean {
  return Boolean(env.GEMINI_API_KEY);
}

/** Pull the first JSON object or array out of a model answer. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const m = trimmed.match(/[[{][\s\S]*[\]}]/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch { return null; }
  }
}

/**
 * Ask for JSON and validate it. Returns null on any failure (no key, timeout,
 * overload on both models, unparseable or off-schema answer) — callers treat
 * null as "skip this AI step".
 */
export async function geminiJson<S extends z.ZodTypeAny>(args: {
  label: string;
  parts: (string | Part)[];
  schema: S;
  timeoutMs?: number;
  temperature?: number;
  /** Waits between overloaded (429/503) attempts on each model; default one 3s retry. */
  primaryBackoffMs?: number[];
  fallbackBackoffMs?: number[];
  /**
   * What a parseable-but-empty answer (null, or nothing extractable) means.
   * Default: off-schema. A detector can map it to "found nothing".
   */
  emptyAnswer?: z.infer<S>;
  /** A stronger first model for a step that needs it (vision); the usual fallback still applies. */
  primaryModel?: string;
}): Promise<z.infer<S> | null> {
  if (!env.GEMINI_API_KEY) return null;
  const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);
  try {
    const result = await generateWithOverloadFallback({
      call: (name, signal) => genAI
        .getGenerativeModel({
          model: name,
          generationConfig: { responseMimeType: "application/json", temperature: args.temperature ?? 0.4 },
        })
        .generateContent(args.parts, { signal }),
      primary: args.primaryModel ?? AI_PRIMARY_MODEL,
      fallback: AI_FALLBACK_MODEL,
      timeoutMs: args.timeoutMs ?? 45_000,
      // These steps are optional: one short retry, not the pick's 46s ladder.
      primaryBackoffMs: args.primaryBackoffMs ?? [3_000],
      fallbackBackoffMs: args.fallbackBackoffMs ?? [3_000],
      onFallback: () => logger.warn("autoclip-ai", `${args.label}: ${args.primaryModel ?? AI_PRIMARY_MODEL} busy, slow or retired, using ${AI_FALLBACK_MODEL}`),
    });
    const raw = extractJson(result.response.text());
    if (raw == null && args.emptyAnswer !== undefined) return args.emptyAnswer;
    const parsed = args.schema.safeParse(raw);
    if (!parsed.success) {
      logger.warn("autoclip-ai", `${args.label}: answer did not match the schema`, { issue: parsed.error.issues[0]?.message });
      return null;
    }
    return parsed.data;
  } catch (err) {
    logger.warn("autoclip-ai", `${args.label}: Gemini call failed, skipping`, err);
    return null;
  }
}
