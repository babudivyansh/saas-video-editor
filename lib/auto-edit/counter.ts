// Auto Edit — number counters (PRD motion graphics). drawtext can't animate a
// number, so a counter is a quick run of text clips: the value climbs from 0
// with an ease-out over ~0.6 s, then the real figure holds. "$10K", "3.5X",
// "90%", "₹2,50,000" all count; anything that isn't a single number (or is
// below 2, where there's nothing to count) stays an ordinary keyword pop.

export interface ParsedNumber {
  prefix: string;
  value: number;
  suffix: string;
  decimals: number;
  /** How the original grouped digits: none, 1,000,000 or Indian 10,00,000. */
  grouping: "none" | "intl" | "indian";
}

// Prefix: up to 3 symbols ($, ₹, ~), never letters; suffix: up to 3 non-space marks (K, X, %, M+).
const NUMBER = /^([^\d\p{L}\s.\-]{0,3})(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)([^\d\s]{0,3})$/u;

export function parseCounterNumber(text: string): ParsedNumber | null {
  const m = text.trim().match(NUMBER);
  if (!m) return null;
  const [, prefix, digits, suffix] = m;
  if (/\d/.test(suffix) || prefix.trim().length !== prefix.length) return null;
  const value = Number(digits.replace(/,/g, ""));
  if (!Number.isFinite(value) || value < 2) return null;
  const decimals = digits.includes(".") ? digits.split(".")[1].length : 0;
  let grouping: ParsedNumber["grouping"] = "none";
  if (digits.includes(",")) grouping = /^\d{1,3}(,\d{3})+$/.test(digits) ? "intl" : "indian";
  return { prefix, value, suffix, decimals, grouping };
}

export function formatCounterNumber(n: ParsedNumber, v: number): string {
  const fixed = Math.min(n.value, Math.max(0, v));
  let body: string;
  if (n.grouping === "none") body = fixed.toFixed(n.decimals);
  else body = fixed.toLocaleString(n.grouping === "indian" ? "en-IN" : "en-US", { minimumFractionDigits: n.decimals, maximumFractionDigits: n.decimals });
  return `${n.prefix}${body}${n.suffix}`;
}

/** The counter's sequence: STEPS values easing out to the real figure (always the original text last). */
export const COUNTER_STEPS = 9;
export const COUNTER_STEP_SEC = 0.07;

export function counterFrames(text: string, steps = COUNTER_STEPS): string[] | null {
  const n = parseCounterNumber(text);
  if (!n) return null;
  const out: string[] = [];
  for (let i = 0; i < steps - 1; i++) {
    const p = i / (steps - 1);
    const eased = 1 - Math.pow(1 - p, 3);
    let v = n.value * eased;
    if (n.decimals === 0) v = Math.floor(v);
    const s = formatCounterNumber(n, v);
    if (out[out.length - 1] !== s) out.push(s);
  }
  out.push(text.trim());
  return out;
}
