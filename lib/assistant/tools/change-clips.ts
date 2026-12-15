import { SchemaType } from "@google/generative-ai";
import type { AssistantActionItem } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { AUTOCLIP_ASPECTS, MAX_CLIP_SEC, MIN_CLIP_SEC } from "@/lib/autoclip-create-input";
import { indexForTemplateId, templateIdForIndex } from "@/lib/captions/legacyStyleIndex";
import { prisma } from "@/lib/prisma";
import { clipEditorHref } from "@/lib/project-links";
import { runProgress } from "@/lib/run-progress";
import { layoutTemplateFor, SPEAKER_MODES, type SpeakerMode } from "@/lib/speaker-modes";
import { str } from "./args";
import { pickCaptions, pickColour, styleName } from "./caption-styles";
import type { ActionPayload, ActTool, Tool } from "./types";

// Changing finished clips: captions, layout, shape or where they start and end
// (PRD S4-5). Each goes through the same re-render as the clip panel, so it's
// free within the same daily limit per clip.

interface Changes {
  /** A template id, null = off, undefined = as it is. */
  captions?: string | null;
  colour?: string;
  layout?: SpeakerMode;
  shape?: (typeof AUTOCLIP_ASPECTS)[number];
  /** Seconds taken off each end; below 0 adds some back. */
  fromStart?: number;
  fromEnd?: number;
}
const changesOf = (p: ActionPayload): Changes => p.changes as unknown as Changes;

const SELECT = { id: true, index: true, title: true, projectId: true, status: true, startSec: true, endSec: true, captionStyleIndex: true, hasCaptions: true, subtitleStyleOverride: true, project: { select: { title: true, sourceAsset: { select: { duration: true } } } } } as const;
const owned = (userId: string, ids: string[]) => prisma.clip.findMany({ where: { id: { in: ids }, project: { userId, productType: "auto-clip" } }, select: SELECT });
type Row = Awaited<ReturnType<typeof owned>>[number];

/** The clip's new start and end, kept inside its video and the lengths a clip can have. Null = it can't be cut that way. */
export function cut(clip: { startSec: number; endSec: number }, c: Pick<Changes, "fromStart" | "fromEnd">, sourceSec: number | null): { startSec: number; endSec: number } | null {
  const startSec = Math.max(0, clip.startSec + (c.fromStart ?? 0));
  const endSec = Math.min(sourceSec ?? Infinity, clip.endSec - (c.fromEnd ?? 0));
  const length = endSec - startSec;
  return length >= MIN_CLIP_SEC && length <= MAX_CLIP_SEC ? { startSec, endSec } : null;
}

const clock = (sec: number) => `${Math.floor(Math.round(sec) / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;
const seconds = (v: unknown) => {
  const n = Number(v);
  return v === undefined || v === null || !Number.isFinite(n) || n === 0 ? undefined : Math.max(-60, Math.min(MAX_CLIP_SEC, Math.round(n * 10) / 10));
};

function facts(clip: Row, c: Changes): NonNullable<AssistantActionItem["facts"]> {
  const out: NonNullable<AssistantActionItem["facts"]> = [];
  if (c.captions !== undefined) out.push({ key: "captions", value: styleName(c.captions) });
  if (c.colour) out.push({ key: "colour", value: c.colour });
  if (c.layout) out.push({ key: "layout", value: layoutTemplateFor(c.layout).label });
  if (c.shape) out.push({ key: "shape", value: c.shape });
  if (c.fromStart !== undefined || c.fromEnd !== undefined) {
    const to = cut(clip, c, clip.project.sourceAsset?.duration ?? null);
    out.push({ key: "length", value: to ? `${clock(clip.endSec - clip.startSec)} → ${clock(to.endSec - to.startSec)}` : clock(clip.endSec - clip.startSec) });
  }
  return out;
}

const changeClips: ActTool = {
  level: "approve",
  feature: "auto-clip",
  clients: ["web"],
  status: "Preparing the change…",
  declaration: {
    name: "change_clips",
    description:
      "Change finished clips and render them again: caption style or colour, layout, shape, or trim the start or end. Several changes for the same clips go in one call. Shows a card; it starts only when they press the button. Costs nothing, up to 10 times a day for each clip.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        clipIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "Clip ids from another tool, at most 10." },
        captions: { type: SchemaType.STRING, description: 'A caption style by name or mood ("Boardroom", "minimal", "Hindi"), or "off". For only a colour, use colour.' },
        colour: { type: SchemaType.STRING, description: "The captions' highlight colour: yellow, red, green, lime, blue, cyan, orange, pink, purple, white, gold, teal, or #RRGGBB." },
        layout: { type: SchemaType.STRING, format: "enum", enum: [...SPEAKER_MODES], description: "split: two speakers stacked. single: follow the main face. active: whoever is talking. gaming: facecam over gameplay. gaming_pip: gameplay with the cam in a corner. fit: nothing cropped." },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...AUTOCLIP_ASPECTS] },
        cutFromStart: { type: SchemaType.NUMBER, description: "Seconds to take off the start. Negative starts it earlier." },
        cutFromEnd: { type: SchemaType.NUMBER, description: "Seconds to take off the end. Negative lets it run longer." },
      },
      required: ["clipIds"],
    },
  },

  prepare: async (ctx, args) => {
    const ids = [...new Set((Array.isArray(args.clipIds) ? args.clipIds : [args.clipIds]).map((x) => str(x, 64)).filter(Boolean))];
    if (!ids.length) return { error: "Say which clips, by their ids." };
    const c: Changes = {};
    const captions = str(args.captions, 60);
    // "Make the captions yellow" is the colour, not a style that happens to be yellow.
    const colour = str(args.colour, 20) || (pickColour(captions) ? captions : "");
    if (captions && !pickColour(captions)) {
      const pick = pickCaptions(captions, await getUserTier(ctx.userId));
      if ("error" in pick) return pick;
      c.captions = pick.id;
    }
    if (colour) {
      const hex = pickColour(colour);
      if (!hex) return { error: "That colour isn't one the captions know. Offer yellow, red, green, blue, orange, pink, purple or white, or ask for a #RRGGBB code." };
      c.colour = hex;
    }
    if (SPEAKER_MODES.includes(args.layout as SpeakerMode)) c.layout = args.layout as SpeakerMode;
    if ((AUTOCLIP_ASPECTS as readonly unknown[]).includes(args.shape)) c.shape = args.shape as Changes["shape"];
    const fromStart = seconds(args.cutFromStart);
    const fromEnd = seconds(args.cutFromEnd);
    if (fromStart !== undefined) c.fromStart = fromStart;
    if (fromEnd !== undefined) c.fromEnd = fromEnd;
    if (!Object.keys(c).length) return { error: "Say what to change: captions, colour, layout, shape, or seconds off the start or end." };

    if (fromStart !== undefined || fromEnd !== undefined) {
      const clips = await owned(ctx.userId, ids);
      const bad = clips.find((x) => !cut(x, c, x.project.sourceAsset?.duration ?? null));
      if (bad) return { error: `"${bad.title ?? "That clip"}" is ${Math.round(bad.endSec - bad.startSec)} seconds long. A clip has to stay between ${MIN_CLIP_SEC} and ${MAX_CLIP_SEC} seconds.` };
    }
    return { payload: { ids, changes: { ...c } } };
  },

  describe: async (ctx, p) => {
    const c = changesOf(p);
    const clips = await owned(ctx.userId, p.ids);
    const only = clips.length === 1 ? clips[0]! : null;
    return {
      kind: "changeClips",
      title: `Change ${clips.length} clip${clips.length === 1 ? "" : "s"} and render again`,
      ...(only ? { href: clipEditorHref(only.projectId, only.id) } : {}),
      items: p.ids.flatMap((id) => {
        const clip = clips.find((x) => x.id === id);
        return clip ? [{ id, label: clip.title || `Clip ${clip.index + 1}`, detail: clip.project.title, facts: facts(clip, c) }] : [];
      }),
    };
  },

  perform: async (ctx, p) => {
    const c = changesOf(p);
    const { requestRerender } = await import("@/lib/autoclip-rerender");
    const clips = await owned(ctx.userId, p.ids);
    const items: Awaited<ReturnType<ActTool["perform"]>>["items"] = {};
    for (const id of p.ids) {
      const clip = clips.find((x) => x.id === id);
      if (!clip) {
        items[id] = { state: "failed", note: "gone" };
        continue;
      }
      if (clip.status === "queued" || clip.status === "rendering") {
        items[id] = { state: "skipped", note: "busy" };
        continue;
      }
      const trim = c.fromStart !== undefined || c.fromEnd !== undefined ? cut(clip, c, clip.project.sourceAsset?.duration ?? null) : undefined;
      if (trim === null) {
        items[id] = { state: "failed", note: "error", why: `A clip has to stay between ${MIN_CLIP_SEC} and ${MAX_CLIP_SEC} seconds.` };
        continue;
      }
      // Asking for a colour means wanting captions, so a clip without any gets them back.
      const templateId = c.captions === undefined && c.colour && !clip.hasCaptions ? ((clip.subtitleStyleOverride as { templateId?: string } | null)?.templateId ?? templateIdForIndex(0)) : c.captions;
      const style = { ...(templateId ? { templateId } : {}), ...(c.colour ? { accent: c.colour } : {}) };
      const r = await requestRerender({
        userId: ctx.userId,
        projectId: clip.projectId,
        clipId: id,
        reason: "assistant",
        patch: {
          ...trim,
          ...(c.shape ? { aspectRatio: c.shape } : {}),
          ...(templateId === null ? { captionStyleIndex: -1 } : templateId ? { captionStyleIndex: indexForTemplateId(templateId) } : {}),
          ...(Object.keys(style).length ? { subtitleStyleOverride: style } : {}),
          ...(c.layout ? { silenceSettings: { speakerMode: c.layout } } : {}),
        },
      });
      items[id] = r.ok ? { state: "done" } : r.status === 409 ? { state: "skipped", note: "busy" } : r.status === 429 ? { state: "skipped", note: "limit" } : { state: "failed", note: "error", why: r.error };
    }
    const started = p.ids.filter((id) => items[id]?.state === "done");
    return { items, ...(started.length ? { jobId: "clips" } : {}) };
  },

  // "done" on a row means its render was started; here it becomes how that went.
  follow: async (userId, _jobId, items) => {
    const started = items.filter((i) => i.state === "done");
    const clips = await prisma.clip.findMany({ where: { id: { in: started.map((i) => i.id) }, project: { userId } }, select: { id: true, status: true, progress: true, failureReason: true } });
    const going = clips.filter((x) => x.status === "queued" || x.status === "rendering");
    const now = items.map((i): AssistantActionItem => {
      if (i.state !== "done") return i;
      const clip = clips.find((x) => x.id === i.id);
      if (!clip) return { ...i, state: "failed", note: "gone" };
      if (clip.status === "failed") return { ...i, state: "failed", note: "error", ...(clip.failureReason ? { why: clip.failureReason } : {}) };
      if (clip.status === "ready") return i;
      const { state: _state, ...waiting } = i;
      return waiting;
    });
    if (going.length) return { status: "running", progress: runProgress(clips), stage: "rendering", items: now };
    return { status: now.some((i) => i.state === "done") ? "done" : "failed", items: now };
  },
  result: async (userId, _jobId, items) => (await import("./top-clips")).topClips(userId, { clipIds: items.filter((i) => i.state === "done").map((i) => i.id) }, 10),
};

export const CHANGE_CLIPS_TOOLS: Record<string, Tool> = { change_clips: changeClips };
