// Gemini capacity spikes: "503 … This model is currently experiencing high
// demand" (or a 429). They are not bad requests and usually clear within
// seconds to a minute, but AutoClip's pick step retried once after 500ms and
// the job's own three retries landed in the same spike, so a whole run died
// in ~75s (Sentry CLIPIRO-WEB-E -> -C, 2026-10-28).
//
// Here an overload gets a real backoff, and if the primary model stays
// overloaded — or times out — the call moves to a fallback model, which has
// separate capacity. Anything else keeps the old behaviour: one retry, then fail.
//
// A retired model is the third case. Google answers "404 Not Found …
// models/gemini-2.5-flash is no longer available to new users" to keys
// created after the retirement, so a rotated key turned every AI stage into
// its no-AI path without a single error reaching Sentry (2026-12-03). That is
// permanent: no retries on the primary, straight to the fallback.

import { RetryTimeoutError, withRetry, type RetryOptions } from "@/lib/with-retry";

/** The general text model every Gemini text/JSON call starts on. */
export const GEMINI_TEXT_MODEL = "gemini-2.5-flash";
/**
 * Where a call goes when GEMINI_TEXT_MODEL is overloaded, too slow, or retired
 * for this key. 3.5 Flash-Lite answered on the production key 2026-11-17 and
 * is what Google's own 404 points at.
 */
export const GEMINI_TEXT_FALLBACK_MODEL = "gemini-3.5-flash-lite";

/** True for Gemini's "try again later" responses (503 / 429), from the SDK's error or its message. */
export function isGeminiOverloaded(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 503 || status === 429) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /\[(503|429)\b/.test(message) || /high demand|overloaded/i.test(message);
}

/**
 * True for Gemini's "this model does not exist for you" answer: a 404 from
 * generateContent, or the retirement wording ("is no longer available",
 * "is not found for API version"). Retrying the same model never helps.
 */
export function isGeminiModelRetired(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  const message = err instanceof Error ? err.message : String(err);
  if (/no longer available|is not found for API version|not supported for generateContent/i.test(message)) return true;
  return (status === 404 || /\[404\b/.test(message)) && /models\//i.test(message);
}

/** Overloaded, timed out, or retired: the cases that move a call to the fallback model. */
export function shouldUseFallbackModel(err: unknown): boolean {
  return isGeminiOverloaded(err) || isTimeout(err) || isGeminiModelRetired(err);
}

export interface OverloadFallbackOptions<T> {
  /** One generation call against the named model; pass `signal` through to the SDK. */
  call: (model: string, signal: AbortSignal) => Promise<T>;
  primary: string;
  fallback: string;
  timeoutMs: number;
  /** Waits between overloaded attempts on the primary; its length + 1 is the attempt budget. */
  primaryBackoffMs?: number[];
  /** Waits between overloaded attempts on the fallback. */
  fallbackBackoffMs?: number[];
  /** Told when the fallback takes over (for logging). */
  onFallback?: (err: unknown) => void;
}

function attempt<T>(model: string, backoffMs: number[], opts: OverloadFallbackOptions<T>): Promise<T> {
  let otherFailures = 0;
  return withRetry(
    // Our own per-attempt timeout aborts the request, and the SDK reports that
    // as a bare "Request aborted … This operation was aborted" (Sentry
    // CLIPIRO-WEB-B). Surface the timeout itself instead.
    (signal) => opts.call(model, signal).catch((err) => {
      throw signal.aborted && signal.reason instanceof RetryTimeoutError ? signal.reason : err;
    }),
    {
      timeoutMs: opts.timeoutMs,
      maxAttempts: backoffMs.length + 1,
      // Overloads use the whole budget. A timeout is not retried on the same
      // model — one that took the whole window won't finish on a second try,
      // it only doubled the wait (two × 120s) before the run failed. Anything
      // else (a network error) gets the single retry it always had.
      // A retired model is never retried on the same model either.
      isRetryable: (err) => isGeminiOverloaded(err) || (!isTimeout(err) && !isGeminiModelRetired(err) && ++otherFailures < 2),
      retryDelayMs: (err, n) => (isGeminiOverloaded(err) ? backoffMs[n - 1] : undefined),
    },
  );
}

export function isTimeout(err: unknown): boolean {
  return err instanceof RetryTimeoutError;
}

export async function generateWithOverloadFallback<T>(opts: OverloadFallbackOptions<T>): Promise<T> {
  try {
    return await attempt(opts.primary, opts.primaryBackoffMs ?? [4_000, 12_000, 30_000], opts);
  } catch (err) {
    // The fallback is a lighter model on separate capacity: it also covers a
    // primary that is too slow for the request, not just one that is full,
    // and one Google has retired for this key.
    if (!shouldUseFallbackModel(err)) throw err;
    opts.onFallback?.(err);
    return attempt(opts.fallback, opts.fallbackBackoffMs ?? [5_000, 15_000], opts);
  }
}

/**
 * For calls that only want the retired-model escape hatch and otherwise keep
 * their plain withRetry behaviour (same timeout, same attempts, same backoff).
 * A retired primary is not retried; the call runs once more, with the same
 * retry options, on the fallback model.
 */
export async function withRetiredModelFallback<T>(opts: {
  call: (model: string, signal: AbortSignal) => Promise<T>;
  retry: RetryOptions;
  primary?: string;
  fallback?: string;
  onFallback?: (err: unknown) => void;
}): Promise<T> {
  const primary = opts.primary ?? GEMINI_TEXT_MODEL;
  const fallback = opts.fallback ?? GEMINI_TEXT_FALLBACK_MODEL;
  const userRetryable = opts.retry.isRetryable ?? (() => true);
  const run = (model: string) => withRetry((signal) => opts.call(model, signal), {
    ...opts.retry,
    isRetryable: (err) => !isGeminiModelRetired(err) && userRetryable(err),
  });
  try {
    return await run(primary);
  } catch (err) {
    if (!isGeminiModelRetired(err) || primary === fallback) throw err;
    opts.onFallback?.(err);
    return run(fallback);
  }
}
