// What an Auto Edit project remembers about itself, kept under
// Project.subtitlesStyle.autoEdit (the key is also what marks a project as an
// Auto Edit — billing.ts isAutoEditProject). No migration: the column is JSON.
//
//   * the choices the user made (template, pace, layers) — so a quick tweak
//     re-runs from them;
//   * `live`: what the AI has decided so far, written by the job stage by
//     stage, so the progress screen can show it as it happens;
//   * `run`: the transcript and the B-roll already made, so a quick tweak
//     re-plans without paying for transcription or images again;
//   * the result screen's bits: hook length (edit map), rating, tweak errors.

import type { ColorStats } from "@/lib/editor/color-match";
import type { TakeAnalysis } from "./analyze";
import type { LineFix } from "./line-fix-core";
import { prisma } from "@/lib/prisma";
import type { WordTiming } from "@/utils/elevenlabs";
import { DEFAULT_AUTO_EDIT_OPTIONS, parseAutoEditOptions, type AutoEditOptions } from "./templates";

export interface AutoEditLive {
  /** Which template "Let AI choose" landed on (or the one picked). */
  templateId?: string;
  hook?: { title: string | null; text: string | null; moved: boolean };
  cuts?: { pauses: number; fillers: number; retakes: number };
  broll?: { prompt: string; ready: boolean }[];
  finishing?: { music: boolean; grade: boolean };
}

export interface AutoEditRunCache {
  words: WordTiming[];
  durationSec: number;
  broll: { startSec: number; endSec: number; assetId: string; prompt: string; colour?: ColorStats | null; crop?: { x: number; y: number; w: number; h: number } }[];
  /** The take's audio + colour measurements, reused by tweaks. */
  analysis?: TakeAnalysis | null;
  /** Opt-in line fixes already re-voiced (the voice clone is deleted, so tweaks reuse these). */
  lineFixes?: LineFix[];
  /** Animated titles and counters already made (content hash → library asset), reused by tweaks. */
  graphics?: Record<string, string>;
}

export interface AutoEditMeta {
  /** As requested: a template id, or "auto". */
  templateId: string;
  options: AutoEditOptions;
  live?: AutoEditLive;
  run?: AutoEditRunCache;
  /** Output seconds the moved hook takes at the start (0 = not moved). */
  hookSec?: number;
  /** Seconds of the source and of the edit. */
  inSec?: number;
  outSec?: number;
  tweaks?: number;
  /** Why the last quick tweak failed (the previous video is kept). */
  tweakError?: string | null;
  rating?: "up" | "down" | null;
  /** Phase 3 chat revisions, newest last: what the user asked and what the AI made of it. */
  revisions?: { message: string; summary: string; at: string }[];
  /** Phase 3: the brand kit applied to this edit, by name (null = none). */
  brandKit?: string | null;
  /** The quick 540p draft render, shown while the full-quality one finishes. */
  draftUrl?: string | null;
  /** Phase 4: the planner's ready-to-post caption and hashtags. */
  postCopy?: { caption: string; hashtags: string[] } | null;
  /** Phase 4: the library asset of the posted video, and which render it is (a tweak makes a new one). */
  postAssetId?: string | null;
  postAssetUrl?: string | null;
  /** Phase 4: set for each edit of a bulk batch. */
  batchId?: string;
  /** Trend templates: the edit's signature moments (hook pack, transitions, ramps), output seconds. */
  moments?: { at: number; label: string }[];
  /** Trend montage (Release 3): the format and clips this project was cut from. */
  montage?: { format: string; assetIds: string[]; labels: (string | null)[]; title: string | null };
}

export function readAutoEditMeta(subtitlesStyle: unknown): AutoEditMeta | null {
  if (typeof subtitlesStyle !== "object" || subtitlesStyle === null) return null;
  const raw = (subtitlesStyle as Record<string, unknown>).autoEdit;
  if (typeof raw !== "object" || raw === null) return null;
  const m = raw as Record<string, unknown>;
  return {
    ...(m as Partial<AutoEditMeta>),
    templateId: typeof m.templateId === "string" ? m.templateId : "bold-talker",
    options: m.options ? parseAutoEditOptions(m.options) : DEFAULT_AUTO_EDIT_OPTIONS,
  };
}

/** The meta with the transcript cache left out (it's for the job, not the browser). */
export function publicAutoEditMeta(m: AutoEditMeta): Omit<AutoEditMeta, "run" | "draftUrl"> {
  // The draft's raw S3 URL stays server-side; the status route hands out a signed one.
  const { run: _run, draftUrl: _draft, ...rest } = m;
  return rest;
}

/**
 * Merge `patch` into the project's meta. Only the job and the owner's own
 * requests write it, one at a time per project, so read-modify-write is safe.
 */
export async function patchAutoEditMeta(projectId: string, patch: Partial<AutoEditMeta>): Promise<void> {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { subtitlesStyle: true } });
  if (!p) return;
  const style = (typeof p.subtitlesStyle === "object" && p.subtitlesStyle !== null ? p.subtitlesStyle : {}) as Record<string, unknown>;
  const current = (typeof style.autoEdit === "object" && style.autoEdit !== null ? style.autoEdit : {}) as Record<string, unknown>;
  await prisma.project.update({
    where: { id: projectId },
    data: { subtitlesStyle: { ...style, autoEdit: { ...current, ...patch } } as object },
  });
}
