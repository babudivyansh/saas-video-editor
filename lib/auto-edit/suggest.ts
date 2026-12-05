// The pick screen's "AI suggests …" (decided 2026-12-04: build it). The video
// is transcribed as soon as it is chosen, BEFORE the user pays, so the
// suggestion can be shown up front. Two rules keep that from costing twice:
//
//   * the transcript is cached by asset for a day, and the job (run.ts)
//     reads it instead of transcribing again when the user then edits;
//   * a per-user daily cap bounds what Clipiro absorbs for people who look
//     and never edit (transcription is the only real cost; Gemini is ~free).

import type { TakeAnalysis } from "./analyze";
import { redis } from "@/lib/redis";
import type { WordTiming } from "@/utils/elevenlabs";

export const SUGGEST_DAILY_CAP = 20;
const WORDS_TTL_SEC = 24 * 60 * 60;
const SUGGESTION_TTL_SEC = 7 * 24 * 60 * 60;

export interface CachedTake {
  words: WordTiming[];
  durationSec: number;
  /** Audio + colour measurements (analyze.ts); absent on takes cached before they existed. */
  analysis?: TakeAnalysis;
}

export interface Suggestion {
  templateId: string;
  reason: string | null;
}

/**
 * The cache is an optimisation, so it must never hold up a paid edit: every
 * read and write gives up after CACHE_OP_MS (a stalled Redis connection
 * otherwise awaits forever — seen locally on 2026-12-04, where a transcript
 * write froze the job right after transcription).
 */
const CACHE_OP_MS = 2000;
function bounded<T>(op: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    op.catch(() => fallback),
    new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), CACHE_OP_MS); }),
  ]).finally(() => clearTimeout(timer));
}

const wordsKey = (assetId: string) => `auto-edit:words:${assetId}`;
const suggestionKey = (assetId: string) => `auto-edit:suggest:${assetId}`;
const capKey = (userId: string, day: string) => `auto-edit:suggest-cap:${userId}:${day}`;

function parse<T>(raw: string | null, ok: (v: unknown) => v is T): T | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}

const isTake = (v: unknown): v is CachedTake =>
  typeof v === "object" && v !== null && Array.isArray((v as CachedTake).words) && typeof (v as CachedTake).durationSec === "number";
const isSuggestion = (v: unknown): v is Suggestion =>
  typeof v === "object" && v !== null && typeof (v as Suggestion).templateId === "string";

export async function getCachedTake(assetId: string): Promise<CachedTake | null> {
  return parse(await bounded(redis.get(wordsKey(assetId)), null), isTake);
}

export async function setCachedTake(assetId: string, take: CachedTake): Promise<void> {
  await bounded(redis.set(wordsKey(assetId), JSON.stringify(take), "EX", WORDS_TTL_SEC), undefined);
}

export async function getCachedSuggestion(assetId: string): Promise<Suggestion | null> {
  return parse(await bounded(redis.get(suggestionKey(assetId)), null), isSuggestion);
}

export async function setCachedSuggestion(assetId: string, s: Suggestion): Promise<void> {
  await bounded(redis.set(suggestionKey(assetId), JSON.stringify(s), "EX", SUGGESTION_TTL_SEC), undefined);
}

/** Counts one fresh (uncached) suggestion; false once the user is over today's cap. */
export async function takeSuggestionSlot(userId: string, now = new Date()): Promise<boolean> {
  // An unreachable counter counts as over the cap: a suggestion is optional, its cost is not.
  const n = await bounded(redis.incrWithExpire(capKey(userId, now.toISOString().slice(0, 10)), 26 * 60 * 60), Number.POSITIVE_INFINITY);
  return n <= SUGGEST_DAILY_CAP;
}
