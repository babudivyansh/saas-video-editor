// Auto Edit templates (PRD "AI Auto-Edit", Phase 1). A template is a recipe,
// not a video: it sets the rules the AI plan works within (cut pace, zooms,
// B-roll), the caption look, the hook title, the music bed and the colour
// look. The assembler (assemble.ts) turns plan + recipe into an ordinary
// editor TimelineDoc, so every choice a template makes stays editable.
// Phase 1 shipped 5; Phase 2 (2026-12-04) adds the PRD's other 10. Pure data;
// checked by auto-edit.test.ts.

import type { EffectPreset, FilterPreset, FontFamily, TextEntrancePreset, VideoAdjust } from "@/lib/editor/types";
import type { SfxId } from "./sfx";

export type AutoEditTemplateId =
  | "bold-talker"
  | "clean-minimal"
  | "story-time"
  | "listicle"
  | "product-showcase"
  | "raw-single-take"
  | "podcast-clip"
  | "tutorial"
  | "cinematic-vlog"
  | "news-explainer"
  | "hype-motivation"
  | "before-after"
  | "meme-edit"
  | "aesthetic-soft"
  | "faceless-voiceover";

export type MusicMood = "energetic" | "calm" | "warm" | "upbeat" | "cinematic" | "hype" | "playful" | "dreamy" | "none";

export interface AutoEditTemplate {
  id: AutoEditTemplateId;
  label: string;
  description: string;
  /** "Best for", on the picker card. */
  best: string;
  /** Caption words in the picker's live preview. */
  sample: string;
  /** What "Let AI choose" listens for (one line, for the model). */
  chooseHint: string;
  /** How hard the edit cuts. */
  cut: {
    /** A pause between words longer than this is cut (seconds). */
    maxPauseSec: number;
    /** Air kept either side of a cut so speech never sounds clipped. */
    padSec: number;
    /** Cut "um", "uh" and similar non-words. */
    removeFillers: boolean;
    /** Let the AI cut retakes and false starts. */
    removeRetakes: boolean;
    /** Let the AI move the strongest line to the very start. */
    moveHook: boolean;
  };
  zoom: {
    /** At most this many punch-ins per minute of output. */
    perMinute: number;
    minSpacingSec: number;
    /** Scale while punched in (1 = no zoom). */
    scale: number;
    /** An editor effect on each punched-in piece (Hype's shake). */
    effect?: EffectPreset;
  };
  broll: {
    max: number;
    minSpacingSec: number;
  };
  /** A Clipiro caption template id (packages/shared/src/captions/templates.ts). */
  captionTemplateId: string;
  hookTitle: {
    enabled: boolean;
    maxSec: number;
    fontFamily: FontFamily;
    fontSizePct: number;
    color: string;
    bgColor: string | null;
    y: number;
    entrance: TextEntrancePreset;
  };
  /**
   * Motion graphics (Phase 2): what the planner may add on top of the take.
   * All of it is plain text/image clips animated with keyframes, which the
   * export renders (text entrance presets are preview-only).
   */
  graphics: {
    /** Big pop-up words for numbers and punchlines, at most this many per minute (0 = none). */
    keywordsPerMinute: number;
    /** A numbered card as each list point starts. */
    points: boolean;
    /** A short topic tag near the top, after the hook. */
    topic: boolean;
    /** A call-to-action card over the last seconds. */
    cta: boolean;
    /** A thin bar along the top edge that fills as the video plays. */
    progressBar: boolean;
    /** BEFORE / AFTER tags around the reveal the planner marks. */
    beforeAfter: boolean;
    /** Chapter title cards (long-form only; set by applyAutoEditOptions). */
    chapters?: boolean;
    /** A name + role lower third when the speaker introduces themself. */
    lowerThird?: boolean;
    /** Emoji pops at the right words, at most this many per minute (0/absent = none). */
    emojiPerMinute?: number;
    /** A drawn circle + arrow on the thing the speaker points at on screen (vision pass). */
    callouts?: boolean;
    /** News: a small "Source: …" card when the speaker cites where something comes from. */
    sourceCards?: boolean;
    /** Product Showcase: the price, said aloud, on the end card. */
    priceCard?: boolean;
    fontFamily: FontFamily;
    /** Keyword pops, the bar and card fills. */
    accent: string;
    /** Text on an accent fill. */
    onAccent: string;
  };
  /** Sound effects (Phase 2): which effect plays on each moment, or null for none. */
  sfx: {
    /** As a B-roll cutaway comes in. */
    whoosh: SfxId | null;
    /** As a motion graphic pops on. */
    pop: SfxId | null;
    /** On a punch-in. */
    hit: SfxId | null;
    /** Building into the last big punch-in (the reveal). */
    riser: SfxId | null;
    volume: number;
  };
  music: { mood: MusicMood; volume: number };
  look: {
    filter: FilterPreset;
    adjust: VideoAdjust;
    /** An editor effect over the whole take (Story Time's film grain). */
    effect?: EffectPreset;
    effectStrength?: number;
    /** Black cinema bars top and bottom. */
    letterbox?: boolean;
  };
  /** One line on the editing voice, given to the planner. */
  plannerStyle: string;
  /** Podcast: the crop follows whoever is talking (diarization + the vision pass's faces). */
  speakerFollow?: boolean;
  /** Podcast: two people in frame → one face per half of the 9:16 frame, with name labels when known. */
  splitScreen?: boolean;
  /** Cinematic: B-roll lands on the music's beats. */
  beatSync?: boolean;
  /** Cinematic: each longer B-roll shot ramps into slow motion. */
  speedRamps?: boolean;
  /** Before / After: a wipe transition at the reveal. */
  revealWipe?: boolean;
  /** Aesthetic: soft warm light leaks drifting through. */
  lightLeaks?: boolean;
}

export const AUTO_EDIT_TEMPLATES: readonly AutoEditTemplate[] = [
  {
    id: "bold-talker",
    label: "Bold Talker",
    description: "Fast cuts, hard punch-ins and big word-by-word captions. For tips and opinions.",
    best: "Tips and opinions",
    sample: "This changed it",
    chooseHint: "tips, opinions, hot takes, fast energetic talking",
    cut: { maxPauseSec: 0.35, padSec: 0.08, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 8, minSpacingSec: 3, scale: 1.22 },
    broll: { max: 4, minSpacingSec: 6 },
    captionTemplateId: "slam",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Anton", fontSizePct: 0.055, color: "#ffffff", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 4, points: false, topic: false, cta: true, progressBar: false, beforeAfter: false, lowerThird: true, emojiPerMinute: 2, fontFamily: "Anton", accent: "#facc15", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: null, riser: null, volume: 0.45 },
    music: { mood: "energetic", volume: 0.18 },
    look: { filter: "punch", adjust: { brightness: 0.02, contrast: 1.12, saturation: 1.15, warmth: 0.05, sharpen: 0.3 } },
    plannerStyle: "High energy. Cut every pause and every wasted word. Punch in on every strong claim, number or punchline.",
  },
  {
    id: "clean-minimal",
    label: "Clean Minimal",
    description: "Only the pauses go. Small captions, a soft neutral look, no gimmicks.",
    best: "Founders and coaches",
    sample: "here is the idea",
    chooseHint: "a calm explainer, a founder or coach speaking thoughtfully",
    cut: { maxPauseSec: 0.7, padSec: 0.15, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 2, minSpacingSec: 8, scale: 1.1 },
    broll: { max: 2, minSpacingSec: 10 },
    captionTemplateId: "clean",
    hookTitle: { enabled: false, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.04, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 0, points: false, topic: true, cta: false, progressBar: false, beforeAfter: false, lowerThird: true, fontFamily: "Poppins", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-soft", pop: "pop-soft", hit: null, riser: null, volume: 0.3 },
    music: { mood: "calm", volume: 0.12 },
    look: { filter: "none", adjust: { brightness: 0.02, contrast: 1.04, saturation: 1.02, warmth: 0.02 } },
    plannerStyle: "Restrained. Keep the speaker's rhythm; zoom rarely and only on the single most important line.",
  },
  {
    id: "story-time",
    label: "Story Time",
    description: "Keeps pauses for tension, warm film look with grain, gentle zooms on the turns of the story.",
    best: "Personal stories",
    sample: "and then it happened",
    chooseHint: "a personal story with a turn or reveal",
    cut: { maxPauseSec: 1.0, padSec: 0.2, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 4, minSpacingSec: 6, scale: 1.15 },
    broll: { max: 3, minSpacingSec: 8 },
    captionTemplateId: "story",
    hookTitle: { enabled: true, maxSec: 3, fontFamily: "Playfair Display", fontSizePct: 0.045, color: "#fff7e6", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 1, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, lowerThird: true, fontFamily: "Playfair Display", accent: "#fde68a", onAccent: "#1c1917" },
    sfx: { whoosh: "whoosh-soft", pop: null, hit: null, riser: "riser-tension", volume: 0.35 },
    music: { mood: "warm", volume: 0.14 },
    look: {
      filter: "golden",
      adjust: { brightness: 0, contrast: 1.06, saturation: 0.95, warmth: 0.25, vignette: 0.25, grade: { shadows: { hue: 200, amount: 0.15 }, highlights: { hue: 35, amount: 0.2 } } },
      effect: "filmGrain",
      effectStrength: 0.5,
    },
    plannerStyle: "Narrative. Keep dramatic pauses. Zoom in at the turn and the reveal; never zoom during setup.",
  },
  {
    id: "listicle",
    label: "Listicle / Top 5",
    description: "Fast pace with B-roll for each point. Made for \"5 things you need to know\".",
    best: "“5 things you need…”",
    sample: "#3 Sleep early",
    chooseHint: "a numbered list (\"3 things\", \"first… second…\")",
    cut: { maxPauseSec: 0.4, padSec: 0.1, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 6, minSpacingSec: 4, scale: 1.18 },
    broll: { max: 4, minSpacingSec: 5 },
    captionTemplateId: "boardroom",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#facc15", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 2, points: true, topic: false, cta: true, progressBar: true, beforeAfter: false, emojiPerMinute: 2, fontFamily: "Poppins", accent: "#facc15", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: null, riser: null, volume: 0.45 },
    music: { mood: "upbeat", volume: 0.16 },
    look: { filter: "vivid", adjust: { brightness: 0.02, contrast: 1.08, saturation: 1.1, warmth: 0 } },
    plannerStyle: "Structured. Punch in as each new point starts. Give each point a B-roll that shows it.",
  },
  {
    id: "product-showcase",
    label: "Product Showcase",
    description: "Punchy cuts, product B-roll, callouts on the product and the price on the end card. For brands and UGC ads.",
    best: "Brands and UGC ads",
    sample: "try it today",
    chooseHint: "selling or reviewing a product or service",
    cut: { maxPauseSec: 0.35, padSec: 0.08, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 6, minSpacingSec: 4, scale: 1.2 },
    broll: { max: 4, minSpacingSec: 5 },
    captionTemplateId: "pill",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bgColor: "#00a968", y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 3, points: false, topic: false, cta: true, progressBar: false, beforeAfter: false, lowerThird: true, callouts: true, priceCard: true, fontFamily: "Poppins", accent: "#00a968", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: "hit-bass", riser: null, volume: 0.45 },
    music: { mood: "upbeat", volume: 0.16 },
    look: { filter: "none", adjust: { brightness: 0.04, contrast: 1.1, saturation: 1.12, warmth: 0.05, sharpen: 0.35 } },
    plannerStyle: "Sales. Hook on the problem or the result. B-roll shows the product and the benefit, never abstract ideas.",
  },
  // ── Phase 2 templates ────────────────────────────────────────────────────
  {
    id: "raw-single-take",
    label: "Raw Single Take",
    description: "Almost untouched: dead air trimmed, one clean caption line, natural colour. The authentic look.",
    best: "Honest, unpolished stories",
    sample: "this is just me talking",
    chooseHint: "an authentic, unscripted single take where polish would hurt",
    cut: { maxPauseSec: 1.4, padSec: 0.25, removeFillers: false, removeRetakes: false, moveHook: false },
    zoom: { perMinute: 0, minSpacingSec: 10, scale: 1 },
    broll: { max: 0, minSpacingSec: 10 },
    captionTemplateId: "lowkey",
    hookTitle: { enabled: false, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.04, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 0, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, fontFamily: "Poppins", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: null, pop: null, hit: null, riser: null, volume: 0 },
    music: { mood: "none", volume: 0 },
    look: { filter: "none", adjust: { brightness: 0, contrast: 1, saturation: 1, warmth: 0 } },
    plannerStyle: "Barely edit. Keep every word and the speaker's natural rhythm; no zooms, no B-roll.",
  },
  {
    id: "podcast-clip",
    label: "Podcast Clip",
    description: "A tight interview moment: the best line first, the crop follows whoever talks, a split screen when both are in frame.",
    best: "Interviews and podcasts",
    sample: "that's the part nobody says",
    chooseHint: "a conversation, interview or podcast excerpt, often two voices",
    cut: { maxPauseSec: 0.6, padSec: 0.12, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 3, minSpacingSec: 7, scale: 1.12 },
    broll: { max: 1, minSpacingSec: 12 },
    captionTemplateId: "twomic",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.045, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 1, points: false, topic: true, cta: false, progressBar: false, beforeAfter: false, lowerThird: true, fontFamily: "Poppins", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-soft", pop: "pop-soft", hit: null, riser: null, volume: 0.3 },
    music: { mood: "calm", volume: 0.08 },
    look: { filter: "none", adjust: { brightness: 0.02, contrast: 1.06, saturation: 1.04, warmth: 0.03 } },
    speakerFollow: true,
    splitScreen: true,
    plannerStyle: "Conversational. Open on the most quotable line. Zoom only on the strongest answer; keep both voices' timing.",
  },
  {
    id: "tutorial",
    label: "Tutorial / How-to",
    description: "Step cards as each step starts, circles and arrows on what you point at, calm pacing so viewers can follow.",
    best: "Teaching and how-tos",
    sample: "step two, open settings",
    chooseHint: "teaching how to do something in steps",
    cut: { maxPauseSec: 0.6, padSec: 0.12, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 3, minSpacingSec: 6, scale: 1.12 },
    broll: { max: 2, minSpacingSec: 8 },
    captionTemplateId: "explainer",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bgColor: "#2563eb", y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 1, points: true, topic: false, cta: true, progressBar: true, beforeAfter: false, lowerThird: true, callouts: true, fontFamily: "Poppins", accent: "#2563eb", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-soft", pop: "pop-soft", hit: null, riser: null, volume: 0.3 },
    music: { mood: "calm", volume: 0.1 },
    look: { filter: "none", adjust: { brightness: 0.03, contrast: 1.05, saturation: 1.04, warmth: 0 } },
    plannerStyle: "Clear and patient. Number every step as it starts. Zoom when the speaker points at a detail; B-roll only to show a step.",
  },
  {
    id: "cinematic-vlog",
    label: "Cinematic Vlog",
    description: "Teal-orange film look with letterbox bars, B-roll on the beat with slow-motion ramps, and an airy soundtrack.",
    best: "Travel and lifestyle",
    sample: "and then we found this place",
    chooseHint: "a vlog about travel, a day out or lifestyle moments",
    cut: { maxPauseSec: 0.8, padSec: 0.18, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 2, minSpacingSec: 8, scale: 1.1 },
    broll: { max: 4, minSpacingSec: 5 },
    captionTemplateId: "cinema",
    hookTitle: { enabled: true, maxSec: 3, fontFamily: "Bebas Neue", fontSizePct: 0.06, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 0, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, fontFamily: "Bebas Neue", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-soft", pop: null, hit: null, riser: null, volume: 0.35 },
    music: { mood: "cinematic", volume: 0.2 },
    look: { filter: "tealOrange", adjust: { brightness: 0, contrast: 1.08, saturation: 1.05, warmth: 0.05 }, letterbox: true },
    beatSync: true,
    speedRamps: true,
    plannerStyle: "Cinematic. Let moments breathe. Generous B-roll of places and details; zoom rarely.",
  },
  {
    id: "news-explainer",
    label: "News / Explainer",
    description: "A headline tag, key numbers counting up, source cards and B-roll for each fact. For updates and commentary.",
    best: "Updates and commentary",
    sample: "here's what happened",
    chooseHint: "news, an update or commentary explaining what happened",
    cut: { maxPauseSec: 0.5, padSec: 0.1, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 3, minSpacingSec: 6, scale: 1.12 },
    broll: { max: 4, minSpacingSec: 6 },
    captionTemplateId: "breaking",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Oswald", fontSizePct: 0.055, color: "#ffffff", bgColor: "#dc2626", y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 2, points: false, topic: true, cta: false, progressBar: false, beforeAfter: false, lowerThird: true, sourceCards: true, fontFamily: "Oswald", accent: "#dc2626", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-soft", hit: null, riser: null, volume: 0.35 },
    music: { mood: "calm", volume: 0.1 },
    look: { filter: "none", adjust: { brightness: 0.02, contrast: 1.08, saturation: 1.02, warmth: -0.03 } },
    plannerStyle: "Informative. Lead with the news. Put key numbers on screen; B-roll shows each fact concretely.",
  },
  {
    id: "hype-motivation",
    label: "Hype / Motivation",
    description: "Very fast cuts, shaking punch-ins with bass hits, high saturation and a heavy beat.",
    best: "Fitness and mindset",
    sample: "NO EXCUSES",
    chooseHint: "motivational, fitness or mindset talk with intense energy",
    cut: { maxPauseSec: 0.28, padSec: 0.06, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 10, minSpacingSec: 2.5, scale: 1.25, effect: "shake" },
    broll: { max: 3, minSpacingSec: 5 },
    captionTemplateId: "hypestack",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Anton", fontSizePct: 0.065, color: "#ffffff", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 4, points: false, topic: false, cta: true, progressBar: false, beforeAfter: false, emojiPerMinute: 3, fontFamily: "Anton", accent: "#ef4444", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-fast", pop: null, hit: "hit-bass", riser: null, volume: 0.5 },
    music: { mood: "hype", volume: 0.22 },
    look: { filter: "punch", adjust: { brightness: 0, contrast: 1.15, saturation: 1.2, warmth: 0 } },
    plannerStyle: "Relentless. Cut every breath. Punch in on every command, number and promise.",
  },
  {
    id: "before-after",
    label: "Before / After",
    description: "Builds to the reveal: a BEFORE tag, a wipe, then AFTER the moment the result lands.",
    best: "Transformations and results",
    sample: "and this is after",
    chooseHint: "a transformation or result shown as before and after",
    cut: { maxPauseSec: 0.45, padSec: 0.1, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 4, minSpacingSec: 5, scale: 1.18 },
    broll: { max: 2, minSpacingSec: 8 },
    captionTemplateId: "marker",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 1, points: false, topic: false, cta: true, progressBar: false, beforeAfter: true, fontFamily: "Poppins", accent: "#22c55e", onAccent: "#ffffff" },
    sfx: { whoosh: "whoosh-fast", pop: "pop-bright", hit: "hit-bass", riser: "riser-tension", volume: 0.45 },
    music: { mood: "upbeat", volume: 0.15 },
    look: { filter: "vivid", adjust: { brightness: 0.02, contrast: 1.08, saturation: 1.1, warmth: 0 } },
    revealWipe: true,
    plannerStyle: "Build-up then payoff. Keep the setup tight, punch in hard on the reveal.",
  },
  {
    id: "meme-edit",
    label: "Meme Edit",
    description: "Snap zooms on the face with a boom, emoji pops and a playful beat. For comedy and reactions.",
    best: "Comedy and reactions",
    sample: "wait what 😭",
    chooseHint: "comedy, a funny reaction or a joke",
    cut: { maxPauseSec: 0.35, padSec: 0.08, removeFillers: true, removeRetakes: true, moveHook: true },
    zoom: { perMinute: 6, minSpacingSec: 4, scale: 1.4 },
    broll: { max: 1, minSpacingSec: 10 },
    captionTemplateId: "emojirain",
    hookTitle: { enabled: true, maxSec: 2.5, fontFamily: "Impact", fontSizePct: 0.06, color: "#ffffff", bgColor: null, y: 0.2, entrance: "pop" },
    graphics: { keywordsPerMinute: 2, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, emojiPerMinute: 6, fontFamily: "Impact", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: null, pop: "pop-bright", hit: "hit-bass", riser: null, volume: 0.5 },
    music: { mood: "playful", volume: 0.16 },
    look: { filter: "vivid", adjust: { brightness: 0.02, contrast: 1.1, saturation: 1.15, warmth: 0 } },
    plannerStyle: "Comic timing. Punch in hard on the face right on the punchline or reaction, nowhere else.",
  },
  {
    id: "aesthetic-soft",
    label: "Aesthetic / Soft",
    description: "Slow and smooth: pastel grade, serif captions, soft light leaks and a dreamy bed.",
    best: "Beauty, fashion and food",
    sample: "my slow morning routine",
    chooseHint: "beauty, fashion, food or a calm aesthetic routine",
    cut: { maxPauseSec: 0.9, padSec: 0.2, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 1, minSpacingSec: 10, scale: 1.06 },
    broll: { max: 3, minSpacingSec: 7 },
    captionTemplateId: "journal",
    hookTitle: { enabled: true, maxSec: 3, fontFamily: "Playfair Display", fontSizePct: 0.045, color: "#fdf2f8", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 0, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, fontFamily: "Playfair Display", accent: "#fbcfe8", onAccent: "#1f2937" },
    sfx: { whoosh: "whoosh-soft", pop: null, hit: null, riser: null, volume: 0.25 },
    music: { mood: "dreamy", volume: 0.16 },
    look: { filter: "pastel", adjust: { brightness: 0.03, contrast: 0.95, saturation: 0.95, warmth: 0.08 } },
    lightLeaks: true,
    plannerStyle: "Soft and slow. Keep breathing room; B-roll of textures and details; barely zoom.",
  },
  {
    id: "faceless-voiceover",
    label: "Faceless Voiceover",
    description: "Narration over AI B-roll from start to finish, with centred captions.",
    best: "Narration over visuals",
    sample: "most people never notice this",
    chooseHint: "narration or a voiceover about facts or a story, not tied to a face on camera",
    cut: { maxPauseSec: 0.5, padSec: 0.1, removeFillers: true, removeRetakes: true, moveHook: false },
    zoom: { perMinute: 0, minSpacingSec: 10, scale: 1 },
    broll: { max: 10, minSpacingSec: 3.5 },
    captionTemplateId: "documentary",
    hookTitle: { enabled: true, maxSec: 3, fontFamily: "Bebas Neue", fontSizePct: 0.06, color: "#ffffff", bgColor: null, y: 0.2, entrance: "fade" },
    graphics: { keywordsPerMinute: 1, points: false, topic: false, cta: true, progressBar: false, beforeAfter: false, fontFamily: "Bebas Neue", accent: "#ffffff", onAccent: "#111111" },
    sfx: { whoosh: "whoosh-soft", pop: null, hit: null, riser: null, volume: 0.3 },
    music: { mood: "cinematic", volume: 0.18 },
    look: { filter: "cinematic", adjust: { brightness: 0, contrast: 1.06, saturation: 0.95, warmth: 0 } },
    plannerStyle: "Visual storytelling. Give nearly every sentence its own B-roll shot that shows exactly what is said.",
  },
];


export const DEFAULT_AUTO_EDIT_TEMPLATE_ID: AutoEditTemplateId = "bold-talker";

export function findAutoEditTemplate(id: string | null | undefined): AutoEditTemplate | null {
  return AUTO_EDIT_TEMPLATES.find((t) => t.id === id) ?? null;
}

export function resolveAutoEditTemplate(id: string | null | undefined): AutoEditTemplate {
  return findAutoEditTemplate(id) ?? findAutoEditTemplate(DEFAULT_AUTO_EDIT_TEMPLATE_ID)!;
}

// ── User options (A+ "Fine-tune" and quick tweaks) ──────────────────────────
// The picker's pace control and layer switches, and the result screen's quick
// tweaks, never edit a template: they adjust a COPY for one run, so the 5
// recipes stay the single source of truth.

export type AutoEditPace = "calm" | "balanced" | "fast";
export const AUTO_EDIT_LAYERS = ["cuts", "hook", "captions", "zooms", "broll", "graphics", "sfx", "music", "colour"] as const;
export type AutoEditLayer = (typeof AUTO_EDIT_LAYERS)[number];

export interface AutoEditOptions {
  pace: AutoEditPace;
  /** false = that layer is left out of the edit. */
  layers: Record<AutoEditLayer, boolean>;
  /** Caption size multiplier over the caption template's own (quick tweak "Bigger captions"). */
  captionScale: number;
  /** Changes which licensed track a mood picks (quick tweak "Different music"). */
  musicSeed: number;
  /** Phase 3: a vertical Short (9:16) or a horizontal long-form video (16:9). */
  format: AutoEditFormat;
  /** Phase 3: generated AI video shots asked for (0..MAX_VIDEO_SHOTS); the rest of the B-roll stays images. */
  videoShots: number;
  /** Phase 3: apply the user's brand kit (caption style, accent colour, logo) when they have one. */
  brandKit: boolean;
  /** The user's own clips (library asset ids) the AI may cut to as B-roll before generating any. */
  ownBroll: string[];
  /** Opt-in: re-voice a clearly fluffed word or line in the speaker's own (cloned, then deleted) voice. */
  fixLines: boolean;
  /** Export quality: 4K on Pro and Agency (export-quality.ts rules); the start route downgrades otherwise. */
  quality: "1080p" | "4k";
}

export const MAX_OWN_BROLL = 5;

export type AutoEditFormat = "short" | "long";
export const MAX_VIDEO_SHOTS = 4;

export const DEFAULT_AUTO_EDIT_OPTIONS: AutoEditOptions = {
  pace: "balanced",
  layers: { cuts: true, hook: true, captions: true, zooms: true, broll: true, graphics: true, sfx: true, music: true, colour: true },
  captionScale: 1,
  musicSeed: 0,
  format: "short",
  videoShots: 0,
  brandKit: true,
  ownBroll: [],
  fixLines: false,
  quality: "1080p",
};

/** Untrusted JSON (the API body, a stored run) → valid options. Unknown keys are dropped. */
export function parseAutoEditOptions(raw: unknown): AutoEditOptions {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const pace: AutoEditPace = o.pace === "calm" || o.pace === "fast" ? o.pace : "balanced";
  const rawLayers = (typeof o.layers === "object" && o.layers !== null ? o.layers : {}) as Record<string, unknown>;
  const layers = { ...DEFAULT_AUTO_EDIT_OPTIONS.layers };
  for (const k of AUTO_EDIT_LAYERS) if (typeof rawLayers[k] === "boolean") layers[k] = rawLayers[k] as boolean;
  const scale = Number(o.captionScale);
  const seed = Number(o.musicSeed);
  const shots = Number(o.videoShots);
  return {
    pace,
    layers,
    captionScale: Number.isFinite(scale) ? Math.min(1.6, Math.max(0.6, scale)) : 1,
    musicSeed: Number.isInteger(seed) && seed >= 0 ? Math.min(seed, 1000) : 0,
    format: o.format === "long" ? "long" : "short",
    videoShots: Number.isInteger(shots) && shots > 0 ? Math.min(shots, MAX_VIDEO_SHOTS) : 0,
    brandKit: o.brandKit !== false,
    ownBroll: Array.isArray(o.ownBroll)
      ? [...new Set(o.ownBroll.filter((x): x is string => typeof x === "string" && /^[\w-]{6,64}$/.test(x)))].slice(0, MAX_OWN_BROLL)
      : [],
    fixLines: o.fixLines === true,
    quality: o.quality === "4k" ? "4k" : "1080p",
  };
}

/** Faceless Voiceover needs B-roll nearly throughout; nothing else goes past 4. */
export const MAX_BROLL = 10;

const PACE = {
  calm: { pause: 1.6, pad: 1.5, zoom: 0.5, spacing: 1.5, broll: -1 },
  balanced: { pause: 1, pad: 1, zoom: 1, spacing: 1, broll: 0 },
  fast: { pause: 0.7, pad: 0.75, zoom: 1.5, spacing: 0.75, broll: 0 },
} as const;

/**
 * Long-form 16:9 (PRD "Long-form differences"): fewer zooms, chapter cards
 * instead of a topic tag, a YouTube-style end card, music sitting lower, and
 * no progress bar (it reads as a Shorts device). Captions stay (the layer
 * switch turns them off) but a touch smaller.
 */
function applyLongForm(t: AutoEditTemplate): void {
  t.zoom.perMinute = t.zoom.perMinute * 0.4;
  t.zoom.minSpacingSec = Math.max(t.zoom.minSpacingSec, 8);
  t.zoom.scale = Math.min(t.zoom.scale, 1.15);
  t.graphics.topic = false;
  t.graphics.progressBar = false;
  t.graphics.chapters = true;
  // The outro: an end card whether or not the short-form style has one.
  if (t.graphics.keywordsPerMinute > 0 || t.graphics.cta || t.hookTitle.enabled) t.graphics.cta = true;
  t.music.volume = Math.round(t.music.volume * 0.75 * 100) / 100;
}

/** The template as this run uses it: pace scaled, switched-off layers removed. */
export function applyAutoEditOptions(t: AutoEditTemplate, opts: AutoEditOptions): AutoEditTemplate {
  const p = PACE[opts.pace];
  const L = opts.layers;
  const out: AutoEditTemplate = structuredClone(t);
  out.cut.maxPauseSec = Math.max(0.25, t.cut.maxPauseSec * p.pause);
  out.cut.padSec = t.cut.padSec * p.pad;
  out.zoom.perMinute = t.zoom.perMinute * p.zoom;
  out.zoom.minSpacingSec = t.zoom.minSpacingSec * p.spacing;
  out.graphics.keywordsPerMinute = t.graphics.keywordsPerMinute * p.zoom;
  out.broll.max = Math.max(0, Math.min(MAX_BROLL, t.broll.max + p.broll));
  if (!L.cuts) {
    // Only dead air at the very start/end is still trimmed.
    out.cut.maxPauseSec = 1e6;
    out.cut.removeFillers = false;
    out.cut.removeRetakes = false;
  }
  if (!L.hook) {
    out.cut.moveHook = false;
    out.hookTitle.enabled = false;
  }
  if (!L.captions) out.captionTemplateId = "";
  if (!L.zooms) out.zoom.perMinute = 0;
  if (!L.broll) out.broll.max = 0;
  if (!L.graphics) out.graphics = { ...t.graphics, keywordsPerMinute: 0, points: false, topic: false, cta: false, progressBar: false, beforeAfter: false, lowerThird: false, emojiPerMinute: 0, callouts: false, sourceCards: false, priceCard: false };
  if (!L.sfx) out.sfx = { ...t.sfx, whoosh: null, pop: null, hit: null, riser: null };
  if (!L.music) out.music = { ...t.music, mood: "none" };
  if (!L.colour) out.look = { filter: "none", adjust: { brightness: 0, contrast: 1, saturation: 1, warmth: 0 } };
  if (!L.zooms) delete out.zoom.effect;
  if (opts.format === "long") {
    applyLongForm(out);
    // The graphics switch also takes the long-form chapter cards and end card.
    if (!L.graphics) out.graphics = { ...out.graphics, chapters: false, cta: false };
  }
  return out;
}
