// Spoken numbers. Transcripts often spell them out ("fifteen kilometers a
// second"), so the cut guard and the number counters both need to read words.
// Pure and client-safe.

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { hundred: 100, thousand: 1e3, lakh: 1e5, million: 1e6, crore: 1e7, billion: 1e9 };
const HINDI = new Set(["एक", "दो", "तीन", "चार", "पांच", "पाँच", "छह", "छः", "सात", "आठ", "नौ", "दस", "बीस", "तीस", "चालीस", "पचास", "साठ", "सत्तर", "अस्सी", "नब्बे", "सौ", "हजार", "हज़ार", "लाख", "करोड़"]);

/** Lower-case words without punctuation; "fifty-nine" becomes two. */
export function spokenTokens(text: string): string[] {
  return text.toLowerCase().normalize("NFC").split(/[^\p{L}\p{M}\p{N}']+/u).filter(Boolean);
}

export function isNumberToken(token: string): boolean {
  return /\p{N}/u.test(token) || Object.hasOwn(UNITS, token) || Object.hasOwn(TENS, token) || Object.hasOwn(SCALES, token) || HINDI.has(token.normalize("NFC"));
}

/** Reads the number words at the start of `tokens`: its value and how many it used. */
export function readNumberWords(tokens: string[]): { value: number; used: number } | null {
  let total = 0;
  let group = 0;
  let used = 0;
  let last: "unit" | "tens" | "scale" | null = null;
  for (const t of tokens) {
    if (Object.hasOwn(UNITS, t)) {
      // "five six" is two numbers; "fifty six" and "hundred six" are one.
      if (last === "unit" || (last === "tens" && (UNITS[t]! > 9 || UNITS[t] === 0))) return null;
      group += UNITS[t]!;
      last = "unit";
    } else if (Object.hasOwn(TENS, t)) {
      if (last === "unit" || last === "tens") return null;
      group += TENS[t]!;
      last = "tens";
    } else if (Object.hasOwn(SCALES, t) && used > 0) {
      if (t === "hundred") group *= 100;
      else {
        total += group * SCALES[t]!;
        group = 0;
      }
      last = "scale";
    } else if (t === "and" && last === "scale" && tokens[used + 1] && (Object.hasOwn(UNITS, tokens[used + 1]!) || Object.hasOwn(TENS, tokens[used + 1]!))) {
      // "two hundred and fifty"
    } else break;
    used++;
  }
  return used > 0 ? { value: total + group, used } : null;
}
