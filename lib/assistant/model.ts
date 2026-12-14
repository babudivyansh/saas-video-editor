// The model Clipiro AI answers with, and what it costs. One setting: change
// ASSISTANT_MODEL here, then re-run `npm run eval:assistant` before shipping
// (docs/assistant/WEB_ASSISTANT_PRD.md, sections 8.6 and 11).

import { GEMINI_TEXT_FALLBACK_MODEL } from "@/lib/gemini-overload";

export const ASSISTANT_MODEL = GEMINI_TEXT_FALLBACK_MODEL; // gemini-3.5-flash-lite
/** Where a reply goes when ASSISTANT_MODEL is overloaded or retired for this key. */
export const ASSISTANT_FALLBACK_MODEL = "gemini-3.6-flash";

/** USD per million tokens (Google's price page, read 2026-12-14). Output includes thinking. */
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.6-flash": { input: 1.5, output: 7.5 },
  "gemini-3.5-flash": { input: 1.5, output: 9 },
};
/** An unlisted model is costed at the dearest one, so spend is never under-reported. */
const DEAREST = { input: 1.5, output: 9 };

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export function costUsd(u: Usage): number {
  const p = PRICES[u.model] ?? DEAREST;
  return (u.inputTokens * p.input + u.outputTokens * p.output) / 1_000_000;
}
