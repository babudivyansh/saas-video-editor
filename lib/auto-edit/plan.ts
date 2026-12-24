// Auto Edit — the AI edit plan (PRD stage 2, "Plan").
//
// Two halves, both resolving to SOURCE seconds on the one uploaded take:
//   * deterministic cuts that need no model: long pauses (from the gaps
//     between transcript words) and non-word fillers ("um", "uh");
//   * Gemini's editorial plan: retakes to cut, the hook line, punch-ins and
//     B-roll moments, anchored to WORD INDEXES (a model is good at "the word
//     'million'", bad at "14.37s" — same rule as lib/autoclip-ai/edit-plan.ts).
//
// The template sets every limit, so a model that over-edits is clamped here,
// and a model that fails returns null: the run still ships the deterministic
// cuts + captions + music (never a failed edit for a planning error).

import { isNumberToken, spokenTokens } from "./numbers";
import { z } from "zod";
import type { WordTiming } from "@/utils/elevenlabs";
import { geminiJson } from "@/lib/autoclip-ai/gemini";
import { formatIndexedTranscript } from "@/lib/autoclip-ai/edit-plan";
import { normalizeRanges, type TimeRange } from "@/lib/editor/ripple-cut";
import { AUTO_EDIT_TEMPLATES, type AutoEditTemplate } from "./templates";
import { EMOJI_SET } from "@clipiro/shared/caption-emoji";
import { speakerCount, speakerTurns } from "./vision";

// ── What the model returns ──────────────────────────────────────────────────

const wordIdx = z.number().int().min(0);
const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cut"),
    fromWord: wordIdx,
    toWord: wordIdx,
    reason: z.enum(["retake", "false_start", "tangent"]).catch("retake"),
  }),
  z.object({
    type: z.literal("hook"),
    title: z.string().min(2).max(60),
    fromWord: wordIdx.optional(),
    toWord: wordIdx.optional(),
  }),
  z.object({ type: z.literal("punch_in"), fromWord: wordIdx, toWord: wordIdx }),
  z.object({
    type: z.literal("broll"),
    fromWord: wordIdx,
    toWord: wordIdx,
    prompt: z.string().min(4).max(200),
  }),
  // Motion graphics (Phase 2).
  z.object({ type: z.literal("keyword"), word: wordIdx, text: z.string().min(1).max(24) }),
  z.object({ type: z.literal("point"), fromWord: wordIdx, number: z.number().int().min(1).max(20), label: z.string().min(1).max(40) }),
  z.object({ type: z.literal("topic"), text: z.string().min(2).max(32) }),
  z.object({ type: z.literal("cta"), text: z.string().min(2).max(40) }),
  z.object({ type: z.literal("reveal"), word: wordIdx }),
  // Long-form (Phase 3).
  z.object({ type: z.literal("chapter"), word: wordIdx, title: z.string().min(2).max(40) }),
  // PRD follow-up: lower third, emoji pops, news source cards, product price.
  z.object({ type: z.literal("name"), word: wordIdx, name: z.string().min(2).max(40), role: z.string().max(48).optional() }),
  z.object({ type: z.literal("emoji"), word: wordIdx, emoji: z.string().min(1).max(8) }),
  z.object({ type: z.literal("source"), word: wordIdx, text: z.string().min(2).max(48) }),
  z.object({ type: z.literal("price"), text: z.string().min(1).max(24) }),
  z.object({ type: z.literal("speaker"), speaker: z.string().max(20), name: z.string().min(2).max(30) }),
  z.object({ type: z.literal("own_broll"), clip: z.number().int().min(0).max(9), fromWord: wordIdx, toWord: wordIdx }),
  z.object({ type: z.literal("fix"), fromWord: wordIdx, toWord: wordIdx, text: z.string().min(1).max(80) }),
  // Post copy (Phase 4): what the result screen pre-fills when posting.
  z.object({ type: z.literal("post"), caption: z.string().min(2).max(400), hashtags: z.array(z.string().max(40)).max(12).optional() }),
]);

// Models sometimes answer with the bare array instead of {"actions": [...]}
// (seen from gemini-3.5-flash-lite, 2026-12-03); both shapes are accepted.
export const autoEditPlanResponseSchema = z.preprocess(
  (v) => (Array.isArray(v) ? { actions: v } : v),
  z.object({
    actions: z.array(z.unknown()).max(60).transform((xs) =>
      xs.flatMap((x) => {
        const r = actionSchema.safeParse(x);
        return r.success ? [r.data] : [];
      }),
    ),
  }),
);
export type AutoEditAction = z.infer<typeof actionSchema>;

// ── What the assembler consumes ─────────────────────────────────────────────

/** All times are seconds on the uploaded source. */
export interface AutoEditPlan {
  v: 1;
  /** Ranges to remove (pauses, fillers, retakes), sorted and merged. */
  cuts: TimeRange[];
  /** On-screen hook title, and the line to move to the front (null = keep order). */
  hook: { title: string | null; range: TimeRange | null; text: string | null };
  zooms: TimeRange[];
  /** B-roll windows; `assetId` = one of the user's own clips (nothing to generate). */
  broll: { startSec: number; endSec: number; prompt: string; sentence: string; assetId?: string }[];
  /** Motion graphics: keywords and points at source seconds; the topic tag and CTA are placed by the assembler. */
  graphics: {
    keywords: { sec: number; text: string }[];
    points: { sec: number; number: number; label: string }[];
    topic: string | null;
    cta: string | null;
    /** Before / After: where the result is revealed (source seconds). */
    reveal: number | null;
    /** Long-form chapter cards (source seconds). */
    chapters?: { sec: number; title: string }[];
    /** The speaker's name lower third, where they introduce themself. */
    name?: { sec: number; name: string; role: string | null } | null;
    /** Emoji pops at words (one of EMOJI_SET, each has a PNG). */
    emoji?: { sec: number; emoji: string }[];
    /** News source cards ("Source: Reuters"). */
    sources?: { sec: number; text: string }[];
    /** Product price for the end card. */
    price?: string | null;
    /** Podcast: diarized speaker label → the name they're called in the take. */
    speakers?: Record<string, string>;
  };
  /** Opt-in line fixes: a fluffed word/line re-voiced in the speaker's cloned voice (source seconds). */
  fixes?: { fromWord: number; toWord: number; startSec: number; endSec: number; text: string }[];
  /** What the cuts were, for the live feed ("14 pauses, 3 um/uh, 1 retake"). */
  stats: { pauses: number; fillers: number; retakes: number };
  /** Phase 4: a ready-to-post caption and hashtags, when the model wrote them. */
  post?: { caption: string; hashtags: string[] } | null;
}

export const PLAN_LIMITS = {
  /** Silence kept at the very start/end of the take (seconds). */
  edgeKeepSec: 0.1,
  zoomMinSec: 1,
  zoomMaxSec: 5,
  brollMinSec: 1.5,
  brollMaxSec: 4,
  /** No B-roll over the first seconds of the output (the hook). */
  brollNotBeforeSec: 2.5,
  /** A moved hook is one line, not a section. */
  hookMinSec: 1.5,
  hookMaxSec: 8,
  /** A model "retake" cut longer than this is a guess too risky to apply. */
  retakeMaxSec: 20,
  /** Keyword pops closer together than this read as clutter. */
  keywordMinSpacingSec: 4,
  emojiMinSpacingSec: 3,
  maxSources: 4,
  maxPoints: 10,
  maxChapters: 6,
  /** Chapters closer than this aren't chapters. */
  chapterMinSpacingSec: 12,
} as const;

/** Non-words always safe to cut. "like", "actually" are real words too often. */
export const NON_WORD_FILLERS = new Set(["um", "umm", "uh", "uhh", "uhm", "erm", "er", "hmm", "mm", "ah"]);

const clean = (w: string) => w.toLowerCase().replace(/[^a-z']/g, "");

/** Long pauses between words (and dead air before the first / after the last). */
export function pauseCuts(words: WordTiming[], durationSec: number, maxPauseSec: number, padSec: number): TimeRange[] {
  const out: TimeRange[] = [];
  if (words.length === 0) return out;
  const first = words[0]!.start / 1000;
  if (first > PLAN_LIMITS.edgeKeepSec + 0.05) out.push({ start: 0, end: first - PLAN_LIMITS.edgeKeepSec });
  for (let i = 1; i < words.length; i++) {
    const gapStart = words[i - 1]!.end / 1000;
    const gapEnd = words[i]!.start / 1000;
    if (gapEnd - gapStart > maxPauseSec) out.push({ start: gapStart + padSec, end: gapEnd - padSec });
  }
  const last = words[words.length - 1]!.end / 1000;
  if (durationSec - last > PLAN_LIMITS.edgeKeepSec + 0.05) out.push({ start: last + PLAN_LIMITS.edgeKeepSec, end: durationSec });
  return out.filter((r) => r.end - r.start > 0.05);
}

/** Every "um"/"uh" word, cut whole. */
export function fillerCuts(words: WordTiming[]): TimeRange[] {
  return words.filter((w) => NON_WORD_FILLERS.has(clean(w.word))).map((w) => ({ start: w.start / 1000, end: w.end / 1000 }));
}

/**
 * Is this model cut really a slip? A retake is said again right beside it; a
 * countdown or a list of figures only looks repetitive, and cutting it removes
 * the story (first live test: "sixty, fifty-nine, fifty-eight…" went).
 */
export function isSafeModelCut(words: WordTiming[], from: number, to: number, reason: "retake" | "false_start" | "tangent"): boolean {
  const said = (a: number, b: number) => spokenTokens(words.slice(Math.max(0, a), Math.max(0, b)).map((w) => w.word).join(" "));
  const cut = said(from, to + 1);
  if (cut.length === 0) return true;
  const share = (near: string[]) => {
    const set = new Set(near);
    return cut.filter((t) => set.has(t)).length / cut.length;
  };
  const len = to - from + 1;
  const numbers = cut.filter(isNumberToken).length;
  if (numbers >= 2 && numbers / cut.length >= 0.4) return share(said(to + 1, to + 1 + len + 2)) >= 0.8;
  // A few words can be a stumble with nothing to compare; a longer "retake" must be heard again.
  if (reason === "tangent" || len <= 4) return true;
  return Math.max(share(said(to + 1, to + 1 + len * 2 + 4)), share(said(from - len * 2 - 4, from))) >= 0.3;
}

/** Joins cuts with no word between them: the scrap of silence left over would only flash by. */
export function joinWordlessGaps(cuts: TimeRange[], words: WordTiming[]): TimeRange[] {
  const out: TimeRange[] = [];
  for (const c of cuts) {
    const prev = out[out.length - 1];
    const gap = prev ? c.start - prev.end : Infinity;
    const heard = prev && words.some((w) => {
      const mid = (w.start + w.end) / 2000;
      return mid >= prev.end && mid < c.start;
    });
    if (prev && gap < 0.4 && !heard) prev.end = Math.max(prev.end, c.end);
    else out.push({ ...c });
  }
  return out;
}

const inside = (t: number, ranges: TimeRange[]) => ranges.some((r) => t >= r.start && t < r.end);

/**
 * Deterministic cuts + the model's actions → the plan, with the template's
 * limits enforced. Pure, so every rule is unit-tested.
 */
/** One of the user's own B-roll clips, as described to the planner. */
export interface OwnClip {
  assetId: string;
  description: string;
}

export interface PlanExtras {
  ownClips?: OwnClip[];
  /** The user opted in to re-voicing a fluffed line. */
  fixLines?: boolean;
}

export const MAX_LINE_FIXES = 2;
export const LINE_FIX_MAX_SEC = 4;

export function resolveAutoEditPlan(
  actions: AutoEditAction[],
  words: WordTiming[],
  durationSec: number,
  template: AutoEditTemplate,
  opts?: PlanExtras,
): AutoEditPlan {
  const n = words.length;
  const L = PLAN_LIMITS;
  const wStart = (i: number) => words[Math.min(n - 1, i)]!.start / 1000;
  const wEnd = (i: number) => words[Math.min(n - 1, i)]!.end / 1000;
  const span = (a: number, b: number) => ({ from: Math.min(a, b), to: Math.min(n - 1, Math.max(a, b)) });

  const pauses = pauseCuts(words, durationSec, template.cut.maxPauseSec, template.cut.padSec);
  const fillers = template.cut.removeFillers ? fillerCuts(words) : [];
  let retakes = 0;
  const cutsRaw: TimeRange[] = [...pauses, ...fillers];
  if (template.cut.removeRetakes && n > 0) {
    for (const a of actions) {
      if (a.type !== "cut" || a.fromWord >= n) continue;
      const { from, to } = span(a.fromWord, a.toWord);
      // Never let the model cut most of the take.
      if (to - from + 1 > n * 0.4) continue;
      const r = { start: wStart(from), end: wEnd(to) };
      if (r.end - r.start > L.retakeMaxSec) continue;
      if (!isSafeModelCut(words, from, to, a.reason)) continue;
      cutsRaw.push(r);
      retakes++;
    }
  }
  const cuts = joinWordlessGaps(normalizeRanges(cutsRaw.map((r) => ({ start: Math.max(0, r.start), end: Math.min(durationSec, r.end) }))), words);

  // Hook: the first valid hook action wins.
  let hookTitle: string | null = null;
  let hookRange: TimeRange | null = null;
  let hookText: string | null = null;
  const hook = actions.find((a): a is Extract<AutoEditAction, { type: "hook" }> => a.type === "hook");
  if (hook) {
    hookTitle = hook.title.trim().replace(/\s+/g, " ").slice(0, 60) || null;
    if (n > 0 && hook.fromWord !== undefined && hook.toWord !== undefined && hook.fromWord < n) {
      const { from, to } = span(hook.fromWord, hook.toWord);
      // Quoted as it will be heard: without the "um"s the edit cuts.
      hookText = words.slice(from, Math.min(to + 1, from + 40))
        .filter((w) => !(template.cut.removeFillers && NON_WORD_FILLERS.has(clean(w.word))))
        .map((w) => w.word).join(" ").slice(0, 300) || null;
    }
    if (template.cut.moveHook && n > 0 && hook.fromWord !== undefined && hook.toWord !== undefined && hook.fromWord < n) {
      const { from, to } = span(hook.fromWord, hook.toWord);
      const r = { start: Math.max(0, wStart(from) - 0.05), end: Math.min(durationSec, wEnd(to) + 0.1) };
      // Only move a line that isn't already the opening, and is one line long.
      const len = r.end - r.start;
      if (from > 0 && len >= L.hookMinSec && len <= L.hookMaxSec) hookRange = r;
    }
  }
  if (!template.hookTitle.enabled) hookTitle = null;

  // Punch-ins, spaced and capped per minute of the take.
  const maxZooms = template.zoom.perMinute <= 0 ? 0 : Math.max(1, Math.round((template.zoom.perMinute * durationSec) / 60));
  const zooms: TimeRange[] = [];
  const zoomCandidates = actions
    .filter((a): a is Extract<AutoEditAction, { type: "punch_in" }> => a.type === "punch_in" && a.fromWord < n)
    .map((a) => {
      const { from, to } = span(a.fromWord, a.toWord);
      const start = Math.max(0, wStart(from) - 0.1);
      const end = Math.min(durationSec, Math.max(start + L.zoomMinSec, Math.min(start + L.zoomMaxSec, wEnd(to) + 0.2)));
      return { start, end };
    })
    .sort((a, b) => a.start - b.start);
  for (const z of zoomCandidates) {
    if (zooms.length >= maxZooms) break;
    if (inside(z.start, cuts)) continue;
    const prev = zooms[zooms.length - 1];
    if (prev && z.start - prev.start < template.zoom.minSpacingSec) continue;
    if (prev && z.start < prev.end) continue;
    zooms.push(z);
  }

  // B-roll windows, kept clear of the hook line and of each other.
  const broll: AutoEditPlan["broll"] = [];
  const own = opts?.ownClips ?? [];
  const window = (fromWord: number, toWord: number) => {
    const { from, to } = span(fromWord, toWord);
    // Cut away just after the trigger word (same rule as AutoClip).
    const start = wEnd(from) + 0.15;
    const end = Math.min(start + L.brollMaxSec, Math.max(start + L.brollMinSec, wEnd(to)));
    const sentence = words.slice(Math.max(0, from - 6), Math.min(n, to + 7)).map((w) => w.word).join(" ");
    return { startSec: start, endSec: Math.min(end, durationSec), sentence };
  };
  // The user's own clips go first (they shot them for this), then generated ones.
  const brollCandidates = [
    ...actions
      .filter((a): a is Extract<AutoEditAction, { type: "own_broll" }> => a.type === "own_broll" && a.fromWord < n && a.clip < own.length)
      .map((a) => ({ ...window(a.fromWord, a.toWord), prompt: own[a.clip]!.description.slice(0, 200), assetId: own[a.clip]!.assetId })),
    ...actions
      .filter((a): a is Extract<AutoEditAction, { type: "broll" }> => a.type === "broll" && a.fromWord < n)
      .map((a) => ({ ...window(a.fromWord, a.toWord), prompt: a.prompt.trim().slice(0, 200) })),
  ].sort((a, b) => a.startSec - b.startSec);
  const firstSpoken = n > 0 ? wStart(0) : 0;
  for (const b of brollCandidates) {
    if (broll.length >= template.broll.max) break;
    if (b.endSec - b.startSec < L.brollMinSec * 0.75) continue;
    if (b.startSec - firstSpoken < L.brollNotBeforeSec) continue;
    // Starting inside a cut pause: slide to where the speech picks up again
    // (fast styles cut the pause right after almost every trigger word).
    const gap = cuts.find((c) => b.startSec >= c.start && b.startSec < c.end);
    if (gap) {
      if (b.endSec - gap.end < L.brollMinSec * 0.75) continue;
      b.startSec = gap.end;
    }
    if (hookRange && b.startSec < hookRange.end && b.endSec > hookRange.start) continue;
    const prev = broll[broll.length - 1];
    if (prev && b.startSec - prev.startSec < template.broll.minSpacingSec) continue;
    // Each own clip once.
    if ("assetId" in b && broll.some((x) => x.assetId === b.assetId)) continue;
    broll.push(b);
  }

  const graphics = resolveGraphics(actions, words, durationSec, cuts, template);

  // Line fixes (opt-in): short, inside kept speech, not overlapping each other.
  const fixes: NonNullable<AutoEditPlan["fixes"]> = [];
  if (opts?.fixLines) {
    for (const a of actions) {
      if (a.type !== "fix" || a.fromWord >= n || fixes.length >= MAX_LINE_FIXES) continue;
      const { from, to } = span(a.fromWord, a.toWord);
      const start = wStart(from), end = wEnd(to);
      const text = a.text.replace(/\s+/g, " ").trim();
      if (!text || end - start > LINE_FIX_MAX_SEC || end <= start) continue;
      if (cuts.some((c) => c.start < end && c.end > start)) continue;
      if (fixes.some((f) => f.startSec < end && f.endSec > start)) continue;
      fixes.push({ fromWord: from, toWord: to, startSec: Math.round(start * 1000) / 1000, endSec: Math.round(end * 1000) / 1000, text });
    }
  }

  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const rr = (r: TimeRange) => ({ start: r3(r.start), end: r3(r.end) });
  return {
    v: 1,
    cuts: cuts.map(rr),
    hook: { title: hookTitle, range: hookRange ? rr(hookRange) : null, text: hookText },
    zooms: zooms.map(rr),
    broll: broll.map((b) => ({ ...b, startSec: r3(b.startSec), endSec: r3(b.endSec) })),
    graphics,
    ...(fixes.length ? { fixes } : {}),
    stats: { pauses: pauses.length, fillers: fillers.length, retakes },
    post: resolvePostCopy(actions),
  };
}

/** The model's post copy, cleaned: one caption, up to 8 plain #hashtags. */
export function resolvePostCopy(actions: AutoEditAction[]): AutoEditPlan["post"] {
  const a = actions.find((x): x is Extract<AutoEditAction, { type: "post" }> => x.type === "post");
  if (!a) return null;
  const caption = a.caption.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, 300);
  const seen = new Set<string>();
  const hashtags: string[] = [];
  for (const raw of a.hashtags ?? []) {
    // \p{M} keeps Devanagari vowel signs (#सुबह, not #सबह).
    const tag = raw.replace(/^#+/, "").replace(/[^\p{L}\p{M}\p{N}_]/gu, "").slice(0, 30);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    hashtags.push(`#${tag}`);
    if (hashtags.length >= 8) break;
  }
  return caption ? { caption, hashtags } : null;
}

/** The long-form end card when the planner didn't write one. */
export const LONG_FORM_OUTRO = "Subscribe for more";

/** On-screen words: one line, no control characters, trimmed to fit a card. */
export function cleanGraphicText(s: string, max: number): string {
  return s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

/** A source time that was cut plays nowhere: move it to where speech picks up again. */
function uncut(t: number, cuts: TimeRange[]): number {
  const gap = cuts.find((c) => t >= c.start && t < c.end);
  return gap ? gap.end : t;
}

function resolveGraphics(
  actions: AutoEditAction[],
  words: WordTiming[],
  durationSec: number,
  cuts: TimeRange[],
  template: AutoEditTemplate,
): AutoEditPlan["graphics"] {
  const g = template.graphics;
  const n = words.length;
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const firstSpoken = n > 0 ? words[0]!.start / 1000 : 0;

  const maxKeywords = g.keywordsPerMinute <= 0 ? 0 : Math.max(1, Math.round((g.keywordsPerMinute * durationSec) / 60));
  const keywords: AutoEditPlan["graphics"]["keywords"] = [];
  const kwCandidates = actions
    .filter((a): a is Extract<AutoEditAction, { type: "keyword" }> => a.type === "keyword" && a.word < n)
    .map((a) => ({ sec: uncut(words[a.word]!.start / 1000, cuts), text: cleanGraphicText(a.text, 24) }))
    .filter((k) => k.text.length > 0 && k.sec < durationSec - 0.5)
    .sort((a, b) => a.sec - b.sec);
  for (const k of kwCandidates) {
    if (keywords.length >= maxKeywords) break;
    // The hook title owns the opening seconds.
    if (k.sec - firstSpoken < PLAN_LIMITS.brollNotBeforeSec) continue;
    const prev = keywords[keywords.length - 1];
    if (prev && k.sec - prev.sec < PLAN_LIMITS.keywordMinSpacingSec) continue;
    keywords.push({ sec: r3(k.sec), text: k.text });
  }

  const points: AutoEditPlan["graphics"]["points"] = [];
  if (g.points) {
    const cands = actions
      .filter((a): a is Extract<AutoEditAction, { type: "point" }> => a.type === "point" && a.fromWord < n)
      .map((a) => ({ sec: uncut(words[a.fromWord]!.start / 1000, cuts), number: a.number, label: cleanGraphicText(a.label, 40) }))
      .filter((p) => p.label.length > 0)
      .sort((a, b) => a.sec - b.sec);
    for (const p of cands) {
      if (points.length >= PLAN_LIMITS.maxPoints) break;
      // Points count up through the take; one out of order is a model slip.
      const prev = points[points.length - 1];
      if (prev && (p.number <= prev.number || p.sec - prev.sec < 1.5)) continue;
      points.push({ sec: r3(p.sec), number: p.number, label: p.label });
    }
  }

  // The reveal: somewhere past the opening and before the end, else none.
  let reveal: number | null = null;
  const revealA = g.beforeAfter ? actions.find((a): a is Extract<AutoEditAction, { type: "reveal" }> => a.type === "reveal" && a.word < n) : undefined;
  if (revealA) {
    const sec = uncut(words[revealA.word]!.start / 1000, cuts);
    if (sec - firstSpoken >= PLAN_LIMITS.brollNotBeforeSec && sec < durationSec - 2) reveal = r3(sec);
  }

  const chapters: { sec: number; title: string }[] = [];
  if (g.chapters) {
    const cands = actions
      .filter((a): a is Extract<AutoEditAction, { type: "chapter" }> => a.type === "chapter" && a.word < n)
      .map((a) => ({ sec: uncut(words[a.word]!.start / 1000, cuts), title: cleanGraphicText(a.title, 40) }))
      .filter((c) => c.title.length > 0 && c.sec < durationSec - 4)
      .sort((a, b) => a.sec - b.sec);
    for (const c of cands) {
      if (chapters.length >= PLAN_LIMITS.maxChapters) break;
      if (c.sec - firstSpoken < PLAN_LIMITS.brollNotBeforeSec) continue;
      const prev = chapters[chapters.length - 1];
      if (prev && c.sec - prev.sec < PLAN_LIMITS.chapterMinSpacingSec) continue;
      chapters.push({ sec: r3(c.sec), title: c.title });
    }
  }

  // Lower third: the first self-introduction past the opening second.
  let name: NonNullable<AutoEditPlan["graphics"]["name"]> | null = null;
  const nameA = g.lowerThird ? actions.find((a): a is Extract<AutoEditAction, { type: "name" }> => a.type === "name" && a.word < n) : undefined;
  if (nameA) {
    const sec = uncut(words[nameA.word]!.start / 1000, cuts);
    const clean = cleanGraphicText(nameA.name, 40);
    if (clean && sec < durationSec - 3) name = { sec: r3(sec), name: clean, role: nameA.role ? cleanGraphicText(nameA.role, 48) || null : null };
  }

  const maxEmoji = !g.emojiPerMinute ? 0 : Math.max(1, Math.round((g.emojiPerMinute * durationSec) / 60));
  const emoji: { sec: number; emoji: string }[] = [];
  const emojiCands = actions
    .filter((a): a is Extract<AutoEditAction, { type: "emoji" }> => a.type === "emoji" && a.word < n)
    .map((a) => ({ sec: uncut(words[a.word]!.start / 1000, cuts), emoji: a.emoji.trim() }))
    .filter((e) => EMOJI_SET.includes(e.emoji) && e.sec < durationSec - 0.8)
    .sort((a, b) => a.sec - b.sec);
  for (const e of emojiCands) {
    if (emoji.length >= maxEmoji) break;
    if (e.sec - firstSpoken < PLAN_LIMITS.brollNotBeforeSec) continue;
    const prev = emoji[emoji.length - 1];
    if (prev && e.sec - prev.sec < PLAN_LIMITS.emojiMinSpacingSec) continue;
    emoji.push({ sec: r3(e.sec), emoji: e.emoji });
  }

  const sources: { sec: number; text: string }[] = [];
  if (g.sourceCards) {
    for (const a of actions) {
      if (a.type !== "source" || a.word >= n || sources.length >= PLAN_LIMITS.maxSources) continue;
      const text = cleanGraphicText(a.text, 48);
      const sec = uncut(words[a.word]!.start / 1000, cuts);
      if (text && sec < durationSec - 2 && !sources.some((s) => Math.abs(s.sec - sec) < 4)) sources.push({ sec: r3(sec), text });
    }
    sources.sort((a, b) => a.sec - b.sec);
  }

  // Podcast speaker names: only labels the transcript actually has.
  const known = new Set(words.map((w) => w.speaker).filter(Boolean));
  const speakers: Record<string, string> = {};
  if (template.splitScreen) {
    for (const a of actions) {
      if (a.type !== "speaker" || !known.has(a.speaker) || speakers[a.speaker]) continue;
      const nm = cleanGraphicText(a.name, 30);
      if (nm) speakers[a.speaker] = nm;
    }
  }
  const priceA = g.priceCard ? actions.find((a): a is Extract<AutoEditAction, { type: "price" }> => a.type === "price") : undefined;
  const topicA = g.topic ? actions.find((a): a is Extract<AutoEditAction, { type: "topic" }> => a.type === "topic") : undefined;
  const ctaA = g.cta ? actions.find((a): a is Extract<AutoEditAction, { type: "cta" }> => a.type === "cta") : undefined;
  return {
    keywords,
    points,
    topic: topicA ? cleanGraphicText(topicA.text, 32) || null : null,
    // Long-form always closes on an end card (the YouTube outro).
    cta: (ctaA ? cleanGraphicText(ctaA.text, 40) || null : null) ?? (g.chapters && g.cta ? LONG_FORM_OUTRO : null),
    reveal,
    ...(g.chapters ? { chapters } : {}),
    ...(name ? { name } : {}),
    ...(emoji.length ? { emoji } : {}),
    ...(sources.length ? { sources } : {}),
    ...(priceA && cleanGraphicText(priceA.text, 24) ? { price: cleanGraphicText(priceA.text, 24) } : {}),
    ...(Object.keys(speakers).length ? { speakers } : {}),
  };
}

/** The plan with no model input: pauses + fillers only. */
export function fallbackAutoEditPlan(words: WordTiming[], durationSec: number, template: AutoEditTemplate): AutoEditPlan {
  return resolveAutoEditPlan([], words, durationSec, template);
}

// ── Prompt ──────────────────────────────────────────────────────────────────

export function buildAutoEditPrompt(args: {
  words: WordTiming[];
  durationSec: number;
  template: AutoEditTemplate;
  instructions?: string;
  /** The vision pass's per-shot summary ("0-8s talking head; 8-30s screen"). */
  scene?: string | null;
} & PlanExtras): string {
  const t = args.template;
  const zoomCount = t.zoom.perMinute <= 0 ? 0 : Math.max(1, Math.round((t.zoom.perMinute * args.durationSec) / 60));
  const opening = t.graphics.chapters
    ? `You are a professional YouTube video editor cutting a creator's raw take (${args.durationSec.toFixed(1)}s) into a finished horizontal 16:9 video.`
    : `You are a professional short-form video editor cutting a creator's raw vertical take (${args.durationSec.toFixed(1)}s) into a finished Reel/Short.`;
  return `${opening}
Edit style: "${t.label}". ${t.plannerStyle}
Below is the transcript. Each word has its index in parentheses.

Return JSON: {"actions":[...]} using ONLY these action types:
- {"type":"cut","fromWord":<i>,"toWord":<i>,"reason":"retake"|"false_start"|"tangent"} — remove a flubbed line the speaker then says again (cut the FIRST attempt), a false start, or an off-topic tangent. Do not cut pauses or "um"/"uh" — those are handled already. A countdown, a list, or figures that change are NOT retakes, however alike they sound: keep them whole. Most takes need no cut.${t.cut.removeRetakes ? "" : " (This style keeps the take as spoken: return no cut actions.)"}
- {"type":"hook","title":"<on-screen hook, max 8 words>","fromWord":<i>,"toWord":<i>} — exactly one. The title is a punchy on-screen headline for the first seconds. fromWord/toWord mark the single strongest line (1.5-8 seconds) to open the video with${t.cut.moveHook ? "" : " (this style keeps the original order; the line range is optional)"}.
- {"type":"punch_in","fromWord":<i>,"toWord":<i>} — a jump-cut zoom on a key claim, number, punchline or emotional peak. ${zoomCount > 0 ? `At most ${zoomCount}, spaced out.` : "This edit has zooms switched off: return none."}
- {"type":"broll","fromWord":<i>,"toWord":<i>,"prompt":"<image prompt>"} — cut away to a generated vertical image illustrating that phrase. The prompt describes ONE concrete photographic shot ("close-up of a hand dropping coins into a glass jar, warm light"), never text, logos or real people. ${t.broll.max > 0 ? `At most ${t.broll.max}; never in the first few seconds.` : "This edit has B-roll switched off: return none."}

${ownClipsPrompt(t, args.ownClips)}${fixPrompt(args.fixLines)}${graphicsPrompt(t, args.durationSec)}${speakerPrompt(t, args.words)}- {"type":"post","caption":"<1-2 sentence caption for posting this video, in the speaker's language and voice, no hashtags inside>","hashtags":["<3-6 relevant hashtags>"]} — exactly one.

Fewer, better edits beat many.
${args.scene ? `\nWhat the camera shows (seconds of the raw take): ${args.scene}. Don't punch in during screen recordings, and don't cover a product demo with B-roll.\n` : ""}${args.instructions?.trim() ? `\nThe creator asked: ${args.instructions.trim().slice(0, 500)}\n` : ""}
Transcript:
${formatIndexedTranscript(args.words)}`;
}

/** The user's own clips, offered before generated B-roll. */
function ownClipsPrompt(t: AutoEditTemplate, own: OwnClip[] | undefined): string {
  if (!own?.length || t.broll.max <= 0) return "";
  return `- {"type":"own_broll","clip":<n>,"fromWord":<i>,"toWord":<i>} — cut away to one of the creator's OWN clips where it fits what is said (prefer these over generated B-roll; each at most once; same limits as B-roll). Their clips:
${own.map((c, i) => `  ${i}: ${c.description}`).join("\n")}
`;
}

/** Opt-in line fixes. */
function fixPrompt(on: boolean | undefined): string {
  if (!on) return "";
  return `- {"type":"fix","fromWord":<i>,"toWord":<i>,"text":"<what they meant to say>"} — ONLY for a clear slip the speaker never corrects (a wrong word or number, a mangled phrase, at most 1-6 words). It is re-voiced in their own voice. At most ${MAX_LINE_FIXES}. Never change meaning or add claims.
`;
}

/** Podcast: ask for each speaker's name, with their turns so the model can tell who is who. */
function speakerPrompt(t: AutoEditTemplate, words: WordTiming[]): string {
  if (!t.splitScreen || speakerCount(words) < 2) return "";
  return `- {"type":"speaker","speaker":"<speaker label>","name":"<their first name>"} — ONLY when a speaker's name is said in the take (an intro, someone addressing them). Never guess. The speaker turns are:
${speakerTurns(words, 8).map((s) => `  ${s}`).join("\n")}

`;
}

/** The motion-graphics actions this style allows, as prompt lines (empty when it uses none). */
function graphicsPrompt(t: AutoEditTemplate, durationSec: number): string {
  const g = t.graphics;
  const kw = g.keywordsPerMinute <= 0 ? 0 : Math.max(1, Math.round((g.keywordsPerMinute * durationSec) / 60));
  const lines: string[] = [];
  if (kw > 0) lines.push(`- {"type":"keyword","word":<i>,"text":"<1-3 words>"} — a big on-screen pop for a number, result or punchline as it is said ("$10K", "3X FASTER", "NEVER"). Write numbers as digits with a short unit ("15 KM/S", not "FIFTEEN"). At most ${kw}, spaced out, never in the first few seconds.`);
  if (g.points) lines.push(`- {"type":"point","fromWord":<i>,"number":<n>,"label":"<2-5 words>"} — when the speaker starts list item n, a numbered card naming it. Only for a real list, numbered in order.`);
  if (g.topic) lines.push(`- {"type":"topic","text":"<2-4 words>"} — at most one: a short tag naming what the video is about ("Pricing lessons").`);
  if (g.chapters) lines.push(`- {"type":"chapter","word":<i>,"title":"<2-5 words>"} — where the video moves to a new section, a chapter card naming it (YouTube-style). 2 to ${PLAN_LIMITS.maxChapters}, at least ${PLAN_LIMITS.chapterMinSpacingSec}s apart, never in the first few seconds.`);
  if (g.beforeAfter) lines.push(`- {"type":"reveal","word":<i>} — exactly one: the word where the result or "after" is first shown or stated.`);
  if (g.lowerThird) lines.push(`- {"type":"name","word":<i>,"name":"<their name>","role":"<what they do, optional, max 6 words>"} — ONLY if the speaker says who they are ("I'm Priya, I run a bakery"): a name card where they say it. Never invent a name.`);
  const emo = !g.emojiPerMinute ? 0 : Math.max(1, Math.round((g.emojiPerMinute * durationSec) / 60));
  if (emo > 0) lines.push(`- {"type":"emoji","word":<i>,"emoji":"<one of ${EMOJI_SET.join(" ")}>"} — an emoji that pops up as a word is said, for a feeling or a punchline. At most ${emo}, spaced out.`);
  if (g.sourceCards) lines.push(`- {"type":"source","word":<i>,"text":"<Source: who, max 6 words>"} — when the speaker cites where a fact comes from (a report, a publication, a study). Only real citations they say.`);
  if (g.priceCard) lines.push(`- {"type":"price","text":"<the price as said, e.g. ₹999 or $29/month>"} — at most one: the product's price, ONLY if the speaker says it.`);
  if (g.cta) lines.push(`- {"type":"cta","text":"<2-6 words>"} — at most one: the closing call to action, from what the speaker asks for, else a natural one ("Follow for part 2", "Save this for later").`);
  return lines.length ? lines.join("\n") + "\n\n" : "";
}

/** Ask Gemini, resolve, and fall back to pauses + fillers on any failure. */
export async function generateAutoEditPlan(args: {
  words: WordTiming[];
  durationSec: number;
  template: AutoEditTemplate;
  instructions?: string;
  scene?: string | null;
} & PlanExtras): Promise<{ plan: AutoEditPlan; usedModel: boolean }> {
  if (args.words.length < 4) return { plan: fallbackAutoEditPlan(args.words, args.durationSec, args.template), usedModel: false };
  const answer = await geminiJson({
    label: "auto-edit-plan",
    parts: [buildAutoEditPrompt(args)],
    schema: autoEditPlanResponseSchema,
    timeoutMs: 30_000,
  });
  if (!answer) return { plan: fallbackAutoEditPlan(args.words, args.durationSec, args.template), usedModel: false };
  return { plan: resolveAutoEditPlan(answer.actions, args.words, args.durationSec, args.template, { ownClips: args.ownClips, fixLines: args.fixLines }), usedModel: true };
}

// ── "Let AI choose" ─────────────────────────────────────────────────────────

const chooseSchema = z.object({ templateId: z.string(), reason: z.string().max(200).optional() });

/**
 * Pick one of the templates from the transcript, with a one-line reason
 * the picker can show ("It sounds like a fast tips video…"). One cheap text
 * call. Falls back to the default (reason null) on any failure.
 */
export async function chooseAutoEditTemplate(
  words: WordTiming[],
  ids: readonly string[],
  fallback: string,
  /** The vision pass's shot summary, when the take has been watched. */
  scene?: string | null,
): Promise<{ templateId: string; reason: string | null; fromModel: boolean }> {
  if (words.length < 4) return { templateId: fallback, reason: null, fromModel: false };
  const text = words.slice(0, 400).map((w) => w.word).join(" ");
  const answer = await geminiJson({
    label: "auto-edit-choose",
    parts: [`Pick the editing style that fits this short vertical video best. Reply JSON {"templateId": one of ${JSON.stringify(ids)}, "reason": "<one short sentence, max 14 words, addressed to the creator, saying what the video sounds like>"}.
${AUTO_EDIT_TEMPLATES.filter((t) => ids.includes(t.id)).map((t) => `- ${t.id}: ${t.chooseHint}.`).join("\n")}
${scene ? `\nWhat the camera shows: ${scene}.\n` : ""}
Transcript:
${text}`],
    schema: chooseSchema,
    timeoutMs: 15_000,
  });
  if (!answer || !ids.includes(answer.templateId)) return { templateId: fallback, reason: null, fromModel: false };
  const reason = answer.reason?.trim().replace(/\s+/g, " ").slice(0, 140) || null;
  return { templateId: answer.templateId, reason, fromModel: true };
}

/** Just the id (the job's "Let AI choose"). */
export async function chooseAutoEditTemplateId(words: WordTiming[], ids: readonly string[], fallback: string, scene?: string | null): Promise<string> {
  return (await chooseAutoEditTemplate(words, ids, fallback, scene)).templateId;
}
