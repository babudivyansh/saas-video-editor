// Auto Edit line fixes — the pure half (assembler + tests): the fix shape,
// the length check and the corrected transcript for captions.

import type { WordTiming } from "@/utils/elevenlabs";

export interface LineFix {
  fromWord: number;
  toWord: number;
  startSec: number;
  endSec: number;
  text: string;
  /** The re-voiced line, an audio asset in the user's library. */
  assetId: string;
  durationSec: number;
}

/** A fix may run a little longer than the slip it replaces, never much. */
export function fixFits(slipSec: number, fixSec: number): boolean {
  return fixSec > 0.2 && fixSec <= slipSec * 1.35 + 0.25;
}

/** The transcript with each fixed slip replaced by the corrected words, spread over the slip's time (for captions). */
export function wordsWithFixes(words: WordTiming[], fixes: Pick<LineFix, "fromWord" | "toWord" | "startSec" | "endSec" | "text">[]): WordTiming[] {
  if (!fixes.length) return words;
  const sorted = [...fixes].sort((a, b) => a.fromWord - b.fromWord);
  const out: WordTiming[] = [];
  let i = 0;
  for (const f of sorted) {
    while (i < f.fromWord && i < words.length) out.push(words[i++]!);
    const parts = f.text.split(/\s+/).filter(Boolean);
    const span = (f.endSec - f.startSec) * 1000;
    const speaker = words[f.fromWord]?.speaker;
    parts.forEach((word, k) => {
      const s = Math.round(f.startSec * 1000 + (span * k) / parts.length);
      const e = Math.round(f.startSec * 1000 + (span * (k + 1)) / parts.length);
      out.push({ word, start: s, end: e, ...(speaker ? { speaker } : {}) });
    });
    i = f.toWord + 1;
  }
  while (i < words.length) out.push(words[i++]!);
  return out;
}

