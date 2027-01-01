import { voiceoverCredits } from "@/lib/audio-pricing";
import type { TierId } from "@/lib/plans/tiers";
import type { LongSettings, Scene } from "@/lib/video-studio/project";

// A 30 or 45-second news video made from the user's own facts. Rules that the
// page and the server share. Client-safe.

export const NEWS_LANGUAGES = [["en", "English"], ["hi", "Hindi"]] as const;
export type NewsLanguage = (typeof NEWS_LANGUAGES)[number][0];
export const NEWS_TIER: TierId = "creator";
export const NEWS_MODEL = "grok-imagine-1.5-lite";
export const NEWS_SHOT_SECONDS = 5;
export const MAX_FACTS = 3000;
export const MAX_HEADLINE = 70;
export const MAX_SOURCE = 80;
/** Words that fit when read aloud: what the writer aims for, and the most we accept. */
export const NEWS_WORDS: Record<number, { aim: number; max: number }> = { 30: { aim: 75, max: 85 }, 45: { aim: 110, max: 125 } };
/** A voice track that runs a little long is read slightly faster; past this, the script must be cut. */
export const MAX_TEMPO = 1.15;

/** What the user writes and approves. */
export interface NewsText {
  language: NewsLanguage;
  facts: string;
  source: string;
  headline: string;
  script: string;
  /** A voice from the catalogue, never a cloned one. */
  voice: string;
}

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export const newsShots = (seconds: number) => seconds / NEWS_SHOT_SECONDS;
export const newsVoiceCredits = (script: string, multiplier = 1) => voiceoverCredits(script.trim().length, "standard", multiplier);

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r/g, "").trim() : "");
type Check = { ok: true; news: NewsText } | { ok: false; error: string };
const bad = (error: string): Check => ({ ok: false, error });

/**
 * `stage`: "start" needs the facts and source, "edit" allows half-finished
 * text, "make" needs all of it.
 */
export function checkNewsText(raw: Record<string, unknown>, seconds: number, stage: "start" | "edit" | "make"): Check {
  const news: NewsText = {
    language: raw.language === "hi" ? "hi" : "en", facts: text(raw.facts), source: text(raw.source).replace(/\s+/g, " "),
    headline: text(raw.headline).replace(/\s+/g, " "), script: text(raw.script), voice: text(raw.voice).slice(0, 60),
  };
  if (news.facts.length > MAX_FACTS) return bad(`Keep the facts under ${MAX_FACTS} characters.`);
  if (news.source.length > MAX_SOURCE) return bad(`Keep the source under ${MAX_SOURCE} characters.`);
  if (news.headline.length > MAX_HEADLINE) return bad(`Keep the headline under ${MAX_HEADLINE} characters.`);
  if (news.script.length > 2000) return bad("The script is too long.");
  if (stage === "edit") return { ok: true, news };
  if (!news.facts) return bad("Paste the facts first.");
  if (!news.source) return bad("Name the source. It appears on screen.");
  if (stage === "start") return { ok: true, news };
  if (!news.headline) return bad("Write a headline.");
  if (!news.script) return bad("Write the script.");
  const words = countWords(news.script), { max } = NEWS_WORDS[seconds];
  if (words > max) return bad(`The script has ${words} words. ${max} fit in ${seconds} seconds.`);
  if (!news.voice) return bad("Choose a voice.");
  return { ok: true, news };
}

/** News shots are always the same: silent 720p Grok, never continued from each other. */
export const newsSettings = (title: string, aspect: LongSettings["aspect"]): LongSettings => ({ idea: title, way: "joined", modelId: NEWS_MODEL, quality: "720p", aspect, sound: false, chain: false });

export function checkNewsShots(scenes: readonly Scene[], seconds: number): string | null {
  const n = newsShots(seconds);
  return scenes.length === n && scenes.every((s) => s.seconds === NEWS_SHOT_SECONDS) ? null : `A ${seconds}-second news video has ${n} shots of ${NEWS_SHOT_SECONDS} seconds.`;
}

const DIGITS = /[0-9०-९]+(?:[.,:/-][0-9०-९]+)*/g;
const plainDigits = (s: string) => s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)).replace(/,/g, "");
/** Numbers in the script that the facts don't have. */
export function strayNumbers(script: string, facts: string): string[] {
  const known = new Set((facts.match(DIGITS) ?? []).map(plainDigits));
  return [...new Set((script.match(DIGITS) ?? []).filter((n) => !known.has(plainDigits(n))))];
}

// Topics where an invented picture could do harm: elections, riots, disasters,
// deaths and crime. The model check is the real one; these words back it up.
const SENSITIVE_EN = /\b(elections?|ballots?|exit polls?|riots?|communal|earthquakes?|floods?|cyclones?|tsunami|landslides?|stampedes?|derail\w*|dead|deaths?|died|dies|killed|killing|murder\w*|suicid\w*|rape[ds]?|assault\w*|terror\w*|bomb\w*|blasts?|shooting|kidnap\w*|arrest\w*|war|airstrikes?)\b/i;
const SENSITIVE_HI = ["चुनाव", "मतदान", "दंग", "भूकंप", "बाढ़", "बाढ़", "चक्रवात", "भूस्खलन", "भगदड़", "भगदड़", "मौत", "मृत", "मारे गए", "हत्या", "आत्महत्या", "बलात्कार", "दुष्कर्म", "आतंक", "धमाक", "गोलीबारी", "अपहरण", "गिरफ्तार", "गिरफ़्तार", "युद्ध"];
export const soundsSensitive = (s: string) => SENSITIVE_EN.test(s) || SENSITIVE_HI.some((w) => s.includes(w));

/** What an AI shot is asked for: a drawing of the idea, never fake footage of the event. */
export const illustrationPrompt = (prompt: string) => `Stylised editorial illustration in motion, clearly drawn and not photographic, clean flat shapes, muted colours. ${prompt} No readable text, no logos, no recognisable real person, no news studio.`;
