// Auto Edit — number counters (PRD motion graphics). drawtext can't animate a
// number, so a counter is a quick run of text clips: the value climbs from 0
// with an ease-out over ~0.6 s, then the real figure holds. "$10K", "3.5X",
// "90%", "₹2,50,000" all count; anything that isn't a single number (or is
// below 2, where there's nothing to count) stays an ordinary keyword pop.

import { readNumberWords, spokenTokens } from "./numbers";

export interface ParsedNumber {
  prefix: string;
  value: number;
  suffix: string;
  decimals: number;
  /** How the original grouped digits: none, 1,000,000 or Indian 10,00,000. */
  grouping: "none" | "intl" | "indian";
}

// Prefix: up to 3 symbols ($, ₹, ~), never letters; suffix: up to 3 non-space marks (K, X, %, M+)
// or a measurement unit, with or without a space ("15 KM/S").
const UNIT = "km\\/[sh]|m\\/s|kmph|mph|km|kg|cm|mm|m|ft|lbs?|gb|tb|mb|fps|°[cf]";
const NUMBER = new RegExp(`^([^\\d\\p{L}\\s.\\-]{0,3})(\\d{1,3}(?:,\\d{2,3})+|\\d+(?:\\.\\d+)?)([^\\d\\s]{0,3}| ?(?:${UNIT}))$`, "iu");

/** What a spoken unit looks like on screen. */
const SPOKEN_UNITS: Record<string, string> = {
  "": "", percent: "%", "per cent": "%", times: "X",
  kilometer: " KM", kilometers: " KM", kilometre: " KM", kilometres: " KM", km: " KM",
  "kilometers a second": " KM/S", "kilometers per second": " KM/S", "kilometres a second": " KM/S", "kilometres per second": " KM/S", "km s": " KM/S",
  "kilometers an hour": " KM/H", "kilometers per hour": " KM/H", "kilometres an hour": " KM/H", "kilometres per hour": " KM/H", "km h": " KM/H",
  "miles an hour": " MPH", "miles per hour": " MPH", mph: " MPH",
  kilograms: " KG", kilos: " KG", kg: " KG",
};

/** "FIFTEEN KM/S" → "15 KM/S", "ninety percent" → "90%"; anything that isn't one spelled-out number comes back unchanged. */
export function digitsForCounter(text: string): string {
  const tokens = spokenTokens(text);
  const n = readNumberWords(tokens);
  if (!n) return text;
  const unit = tokens.slice(n.used).join(" ");
  if (!Object.hasOwn(SPOKEN_UNITS, unit)) return text;
  const out = `${n.value >= 10_000 ? n.value.toLocaleString("en-US") : n.value}${SPOKEN_UNITS[unit]}`;
  return parseCounterNumber(out) ? out : text;
}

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
