// Chat revisions (PRD Phase 3): "Tell the AI what to change" on a finished
// Auto Edit. One cheap Gemini call turns the message into the same changes the
// quick tweaks make (pace, zooms, captions, music, B-roll, style, …) plus, for
// anything about the CONTENT ("cut the part about pricing", "open with the
// line about my mum"), a note the planner reads on the re-run. The mapping to
// options is pure (applyRevision), so every rule is unit-tested.

import { z } from "zod";
import { geminiJson } from "@/lib/autoclip-ai/gemini";
import { AUTO_EDIT_TEMPLATES, type AutoEditOptions } from "./templates";
import type { TweakResult } from "./tweaks";

export const MAX_REVISION_CHARS = 300;
/** The planner's note stays a paragraph, not a history. */
export const MAX_INSTRUCTIONS_CHARS = 800;

const onOff = z.enum(["on", "off"]);
export const revisionSchema = z.object({
  pace: z.enum(["calm", "balanced", "fast"]).nullish(),
  zooms: z.enum(["more", "fewer", "off", "on"]).nullish(),
  captions: z.enum(["bigger", "smaller", "off", "on"]).nullish(),
  music: z.enum(["different", "off", "on"]).nullish(),
  broll: z.enum(["new", "off", "on"]).nullish(),
  graphics: onOff.nullish(),
  sfx: onOff.nullish(),
  colour: onOff.nullish(),
  hookFirst: onOff.nullish(),
  removePauses: onOff.nullish(),
  style: z.string().max(40).nullish(),
  /** A change to what is said or kept, for the planner. */
  instruction: z.string().max(300).nullish(),
  /** One line back to the user: what will change. */
  summary: z.string().max(120),
});
export type Revision = z.infer<typeof revisionSchema>;

/** The revision applied to the finished edit's options; null when it changes nothing. */
export function applyRevision(
  r: Revision,
  current: AutoEditOptions,
  currentTemplateId: string,
): (TweakResult & { instruction: string | null }) | null {
  const o: AutoEditOptions = { ...current, layers: { ...current.layers } };
  let newBroll = false;
  let templateId = currentTemplateId;
  const step = (dir: 1 | -1) => {
    const order = ["calm", "balanced", "fast"] as const;
    o.pace = order[Math.max(0, Math.min(2, order.indexOf(o.pace) + dir))]!;
  };

  if (r.pace) o.pace = r.pace;
  if (r.zooms === "more") { o.layers.zooms = true; step(1); }
  if (r.zooms === "fewer") step(-1);
  if (r.zooms === "off") o.layers.zooms = false;
  if (r.zooms === "on") o.layers.zooms = true;
  if (r.captions === "bigger") { o.layers.captions = true; o.captionScale = Math.min(1.6, Math.round((o.captionScale + 0.25) * 100) / 100); }
  if (r.captions === "smaller") { o.layers.captions = true; o.captionScale = Math.max(0.6, Math.round((o.captionScale - 0.2) * 100) / 100); }
  if (r.captions === "off") o.layers.captions = false;
  if (r.captions === "on") o.layers.captions = true;
  if (r.music === "different") { o.layers.music = true; o.musicSeed += 1; }
  if (r.music === "off") o.layers.music = false;
  if (r.music === "on") o.layers.music = true;
  if (r.broll === "new") { o.layers.broll = true; newBroll = true; }
  if (r.broll === "off") o.layers.broll = false;
  if (r.broll === "on") o.layers.broll = true;
  if (r.graphics) o.layers.graphics = r.graphics === "on";
  if (r.sfx) o.layers.sfx = r.sfx === "on";
  if (r.colour) o.layers.colour = r.colour === "on";
  if (r.hookFirst) o.layers.hook = r.hookFirst === "on";
  if (r.removePauses) o.layers.cuts = r.removePauses === "on";
  if (r.style && r.style !== currentTemplateId && AUTO_EDIT_TEMPLATES.some((t) => t.id === r.style)) templateId = r.style;

  const instruction = r.instruction?.replace(/\s+/g, " ").trim() || null;
  const changed = JSON.stringify(o) !== JSON.stringify(current) || newBroll || templateId !== currentTemplateId || Boolean(instruction);
  return changed ? { options: o, newBroll, templateId, instruction } : null;
}

/** The project's planner note with a revision added (oldest dropped first past the cap). */
export function appendInstruction(previous: string | null, instruction: string | null): string | null {
  if (!instruction) return previous;
  const next = [previous?.trim(), `Revision: ${instruction}`].filter(Boolean).join("\n");
  return next.length <= MAX_INSTRUCTIONS_CHARS ? next : next.slice(next.length - MAX_INSTRUCTIONS_CHARS);
}

export function buildRevisionPrompt(message: string, currentTemplateId: string, options: AutoEditOptions): string {
  return `A creator is revising an AI-edited short video with a chat message. Turn the message into changes. Reply JSON with ONLY the fields that change:
{"pace":"calm"|"balanced"|"fast", "zooms":"more"|"fewer"|"off"|"on", "captions":"bigger"|"smaller"|"off"|"on", "music":"different"|"off"|"on", "broll":"new"|"off"|"on", "graphics":"on"|"off", "sfx":"on"|"off", "colour":"on"|"off", "hookFirst":"on"|"off", "removePauses":"on"|"off", "style":"<one of the style ids>", "instruction":"<what to cut, keep, move or emphasise in the content, in plain words>", "summary":"<one short line to the creator saying what will change, max 12 words>"}
- "B-roll" means the cutaway images; "graphics" means on-screen text pops and cards; "sfx" means sound effects.
- Anything about the words or parts of the video ("cut the bit about pricing", "start with the joke") goes in "instruction".
- If nothing in the message is a change you can make, return only {"summary":""}.
Current style: ${currentTemplateId}. Pace: ${options.pace}. Style ids: ${AUTO_EDIT_TEMPLATES.map((t) => `${t.id} (${t.label})`).join(", ")}.

Message: ${message.slice(0, MAX_REVISION_CHARS)}`;
}

/**
 * The model's reading of a revision message. When the model is unavailable,
 * the whole message becomes the planner's note: the re-run still acts on it.
 */
export async function interpretRevision(message: string, currentTemplateId: string, options: AutoEditOptions): Promise<Revision> {
  const answer = await geminiJson({
    label: "auto-edit-revise",
    parts: [buildRevisionPrompt(message, currentTemplateId, options)],
    schema: revisionSchema,
    timeoutMs: 15_000,
  });
  return answer ?? { instruction: message.slice(0, 300), summary: "Re-editing with your note" };
}
