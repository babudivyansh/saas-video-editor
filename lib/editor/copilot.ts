// AI copilot for the editor (Phase 7). The user types a request in the
// command bar ("make it cinematic and add a title"); Gemini answers with a
// plan drawn ONLY from the fixed actions below; the editor shows the plan and
// applies it as one undo step when the user confirms. Pure: the prompt, the
// parser/validator and the doc changes live here so they are unit-tested.
// Nothing the model says runs as code — unknown actions and bad arguments
// are dropped by parseCopilotPlan.

import type { Aspect, FilterPreset, FrameRate, TextClip, TimelineDoc, TransitionPreset, VideoAdjust } from "./types";
import {
  ASPECT_DIMENSIONS,
  FILTER_PRESETS,
  FRAME_RATES,
  MAX_TRANSITION_SEC,
  MIN_TRANSITION_SEC,
  NEUTRAL_ADJUST,
  SPEED_OPTIONS,
  TRANSITION_PRESETS,
} from "./types";
import { docDuration } from "./doc-utils";

export type CopilotAction =
  | { action: "setFilterAll"; filter: FilterPreset }
  | { action: "setTransitionAll"; transition: TransitionPreset; duration?: number }
  | { action: "setAdjustAll"; brightness?: number; contrast?: number; saturation?: number; warmth?: number }
  | { action: "setAspect"; aspect: Exclude<Aspect, "original"> }
  | { action: "setFps"; fps: FrameRate }
  | { action: "setBackground"; color: string }
  | { action: "setNormalizeAudio"; on: boolean }
  | { action: "setCleanVoice"; on: boolean; strong?: boolean }
  | { action: "setSpeedAll"; speed: number }
  | { action: "fadeInOut"; seconds: number }
  | { action: "addTitle"; text: string; at?: number; duration?: number }
  | { action: "openPanel"; panel: "captions" | "silences" | "music" | "voiceover" | "effects" };

export const MAX_COPILOT_STEPS = 8;
const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A short summary of the project for the model (no media, no ids). */
export function summarizeDoc(doc: TimelineDoc): string {
  const v = doc.tracks.video;
  return JSON.stringify({
    aspect: doc.aspect,
    fps: doc.fps ?? 30,
    lengthSec: Math.round(docDuration(doc) * 10) / 10,
    videoClips: v.length,
    filters: [...new Set(v.map((c) => c.filter ?? "none"))],
    hasCaptions: doc.tracks.caption.length > 0,
    textClips: doc.tracks.text.length,
    audioClips: doc.tracks.audio.length,
  });
}

export function buildCopilotPrompt(request: string, summary: string): string {
  const filters = Object.keys(FILTER_PRESETS).join(", ");
  const transitions = (Object.keys(TRANSITION_PRESETS) as TransitionPreset[]).filter((k) => TRANSITION_PRESETS[k].xfade).join(", ");
  return `You are the assistant inside a short-form video editor. Turn the user's request into a plan of editor actions.
Project: ${summary}
Available actions (JSON objects, use ONLY these):
- {"action":"setFilterAll","filter":one of [${filters}]}
- {"action":"setTransitionAll","transition":one of [${transitions}],"duration":seconds ${MIN_TRANSITION_SEC}-${MAX_TRANSITION_SEC}}
- {"action":"setAdjustAll","brightness":-0.3..0.3,"contrast":0.5..1.5,"saturation":0..2,"warmth":-1..1} (any subset)
- {"action":"setAspect","aspect":one of ["9:16","1:1","16:9","4:5"]}
- {"action":"setFps","fps":one of [${FRAME_RATES.join(", ")}]}
- {"action":"setBackground","color":"#rrggbb"}
- {"action":"setNormalizeAudio","on":true|false}
- {"action":"setCleanVoice","on":true|false,"strong":true|false} — remove background noise / hum and clarify the voice ("strong" for a noisy room)
- {"action":"setSpeedAll","speed":one of [${SPEED_OPTIONS.join(", ")}]}
- {"action":"fadeInOut","seconds":0.2..3} (fade the start and end of the video)
- {"action":"addTitle","text":"short title, max 60 chars","at":seconds,"duration":seconds}
- {"action":"openPanel","panel":one of ["captions","silences","music","voiceover","effects"]} (for things that need the user: generating captions, removing silences, picking music, recording a voiceover)
Rules: at most ${MAX_COPILOT_STEPS} actions; only what the user asked for; if nothing fits, return [].
Return ONLY a JSON array, no prose, no markdown.
User request: ${JSON.stringify(request.slice(0, 500))}`;
}

/** Validates the model's answer into known actions; anything else is dropped. */
export function parseCopilotPlan(text: string): CopilotAction[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  return readCopilotActions(raw);
}

/** The same checks for a list that arrived as arguments (Clipiro AI's edit_project), not as text. */
export function readCopilotActions(raw: unknown): CopilotAction[] {
  if (!Array.isArray(raw)) return [];
  const out: CopilotAction[] = [];
  for (const r of raw.slice(0, MAX_COPILOT_STEPS) as Record<string, unknown>[]) {
    const a = validate(r);
    if (a) out.push(a);
  }
  return out;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function validate(r: Record<string, unknown>): CopilotAction | null {
  if (!r || typeof r !== "object") return null;
  switch (r.action) {
    case "setFilterAll":
      return typeof r.filter === "string" && r.filter in FILTER_PRESETS ? { action: "setFilterAll", filter: r.filter as FilterPreset } : null;
    case "setTransitionAll": {
      if (typeof r.transition !== "string" || !(r.transition in TRANSITION_PRESETS)) return null;
      const d = num(r.duration);
      return { action: "setTransitionAll", transition: r.transition as TransitionPreset, ...(d !== undefined ? { duration: clamp(d, MIN_TRANSITION_SEC, MAX_TRANSITION_SEC) } : {}) };
    }
    case "setAdjustAll": {
      const a: CopilotAction = { action: "setAdjustAll" };
      const b = num(r.brightness), c = num(r.contrast), s = num(r.saturation), w = num(r.warmth);
      if (b !== undefined) a.brightness = clamp(b, -0.3, 0.3);
      if (c !== undefined) a.contrast = clamp(c, 0.5, 1.5);
      if (s !== undefined) a.saturation = clamp(s, 0, 2);
      if (w !== undefined) a.warmth = clamp(w, -1, 1);
      return Object.keys(a).length > 1 ? a : null;
    }
    case "setAspect":
      return typeof r.aspect === "string" && r.aspect !== "original" && r.aspect in ASPECT_DIMENSIONS ? { action: "setAspect", aspect: r.aspect as Exclude<Aspect, "original"> } : null;
    case "setFps":
      return FRAME_RATES.includes(r.fps as FrameRate) ? { action: "setFps", fps: r.fps as FrameRate } : null;
    case "setBackground":
      return typeof r.color === "string" && HEX.test(r.color) ? { action: "setBackground", color: r.color } : null;
    case "setNormalizeAudio":
      return typeof r.on === "boolean" ? { action: "setNormalizeAudio", on: r.on } : null;
    case "setCleanVoice":
      return typeof r.on === "boolean" ? { action: "setCleanVoice", on: r.on, ...(r.strong === true ? { strong: true } : {}) } : null;
    case "setSpeedAll":
      return (SPEED_OPTIONS as readonly number[]).includes(r.speed as number) ? { action: "setSpeedAll", speed: r.speed as number } : null;
    case "fadeInOut": {
      const s = num(r.seconds);
      return s !== undefined ? { action: "fadeInOut", seconds: clamp(s, 0.2, 3) } : null;
    }
    case "addTitle": {
      if (typeof r.text !== "string" || !r.text.trim()) return null;
      const at = num(r.at), d = num(r.duration);
      return { action: "addTitle", text: r.text.trim().slice(0, 60), ...(at !== undefined ? { at: Math.max(0, at) } : {}), ...(d !== undefined ? { duration: clamp(d, 0.5, 15) } : {}) };
    }
    case "openPanel":
      return ["captions", "silences", "music", "voiceover", "effects"].includes(r.panel as string)
        ? { action: "openPanel", panel: r.panel as "captions" | "silences" | "music" | "voiceover" | "effects" }
        : null;
    default:
      return null;
  }
}

/** One line a person can read in the confirmation list. */
export function describeAction(a: CopilotAction): string {
  switch (a.action) {
    case "setFilterAll": return `Filter “${FILTER_PRESETS[a.filter].label}” on every video clip`;
    case "setTransitionAll": return `“${TRANSITION_PRESETS[a.transition].label}” transition on every cut${a.duration ? ` (${a.duration}s)` : ""}`;
    case "setAdjustAll": return `Adjust colour on every clip (${Object.entries(a).filter(([k]) => k !== "action").map(([k, v]) => `${k} ${v}`).join(", ")})`;
    case "setAspect": return `Change the shape to ${a.aspect}`;
    case "setFps": return `Export at ${a.fps} fps`;
    case "setBackground": return `Canvas colour ${a.color}`;
    case "setNormalizeAudio": return a.on ? "Normalise loudness on export" : "Don't normalise loudness";
    case "setCleanVoice": return a.on ? `Clean up the voice${a.strong ? " (strong)" : ""}` : "Don't clean up the voice";
    case "setSpeedAll": return `Play every clip at ${a.speed}×`;
    case "fadeInOut": return `Fade in and out (${a.seconds}s)`;
    case "addTitle": return `Add the title “${a.text}”`;
    case "openPanel": return `Open ${a.panel === "silences" ? "Remove silences" : a.panel}`;
  }
}

/**
 * Applies the document-changing actions (everything except openPanel and
 * setAspect, which the store handles because they have their own rules).
 */
export function applyCopilotPlan(doc: TimelineDoc, plan: CopilotAction[], newId: () => string): TimelineDoc {
  let d: TimelineDoc = { ...doc, tracks: { ...doc.tracks } };
  const video = () => d.tracks.video;
  for (const a of plan) {
    switch (a.action) {
      case "setFilterAll":
        d.tracks.video = video().map((c) => ({ ...c, filter: a.filter === "none" ? undefined : a.filter }));
        break;
      case "setTransitionAll":
        d.tracks.video = video().map((c, i, all) =>
          i < all.length - 1 ? { ...c, transitionOut: a.transition === "none" ? undefined : a.transition, transitionDurationSec: a.duration } : c,
        );
        break;
      case "setAdjustAll":
        d.tracks.video = video().map((c) => {
          const next: VideoAdjust = { ...NEUTRAL_ADJUST, ...(c.adjust ?? {}) };
          if (a.brightness !== undefined) next.brightness = a.brightness;
          if (a.contrast !== undefined) next.contrast = a.contrast;
          if (a.saturation !== undefined) next.saturation = a.saturation;
          if (a.warmth !== undefined) next.warmth = a.warmth;
          return { ...c, adjust: next };
        });
        break;
      case "setFps":
        d = { ...d, fps: a.fps };
        break;
      case "setBackground":
        d = { ...d, background: a.color };
        break;
      case "setCleanVoice":
        d = { ...d, cleanVoice: a.on ? { denoise: a.strong ? "strong" : "light" } : undefined };
        break;
      case "setNormalizeAudio":
        d = { ...d, normalizeAudio: a.on || undefined };
        break;
      case "setSpeedAll":
        d.tracks.video = video().map((c) => ({ ...c, speed: a.speed === 1 ? undefined : a.speed }));
        break;
      case "fadeInOut": {
        const v = [...video()];
        if (v.length) {
          const first = v[0]!;
          const last = v[v.length - 1]!;
          v[0] = { ...first, fadeIn: Math.min(a.seconds, first.duration) };
          v[v.length - 1] = { ...v[v.length - 1]!, fadeOut: Math.min(a.seconds, last.duration) };
        }
        d.tracks.video = v;
        break;
      }
      case "addTitle": {
        const total = docDuration(d) || 5;
        const at = Math.min(a.at ?? 0, Math.max(0, total - 0.5));
        const title: TextClip = {
          type: "text", id: newId(), timelineStart: at, duration: Math.min(a.duration ?? 3, Math.max(0.5, total - at)),
          text: a.text, fontFamily: "Montserrat", fontSizePct: 0.06, color: "#ffffff", bold: true, align: "center",
          x: 0.5, y: 0.2, bgColor: null, strokeColor: "#000000", strokeWidthPct: 0.004,
        };
        d.tracks.text = [...d.tracks.text, title];
        break;
      }
      default:
        break;
    }
  }
  return d;
}
