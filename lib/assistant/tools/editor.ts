import { SchemaType } from "@google/generative-ai";
import { Prisma } from "@prisma/client";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { billableCaptionMinutes, computeDubCost } from "@/lib/autoclip-pricing";
import { getAutoClipPricing } from "@/lib/autoclip-pricing-config";
import { applyCopilotPlan, readCopilotActions, type CopilotAction } from "@/lib/editor/copilot";
import { captionSourceRange, captionTrackWords, applyTranslatedWords, planCaptionGeneration, wordsToCaptionCues, type RawWordTiming } from "@/lib/editor/caption-generation";
import { docDuration } from "@/lib/editor/doc-utils";
import { checkExportQuality, isExportQuality } from "@/lib/editor/export-quality";
import {
  BG_REMOVAL_MAX_SEC, BROLL_CREDITS, BROLL_MAX_SEC, BROLL_MIN_SEC, DUB_MAX_SEC, REFRAME_CREDITS, REFRAME_MAX_SEC,
  UPSCALE_MAX_SEC, UPSCALE_TARGETS, bgRemovalCredits, upscaleCredits, type UpscaleTarget,
} from "@/lib/editor/ai-video-pricing";
import { FILTER_PRESETS, TRANSITION_PRESETS, type CaptionClip, type FocusKeyframe, type TimelineDoc, type VideoClip } from "@/lib/editor/types";
import { CAPTION_LANGUAGES, DUB_LANGUAGES } from "@/lib/languages";
import { tierAtLeast, type TierId } from "@/lib/plans/tiers";
import { prisma } from "@/lib/prisma";
import { EXPORT_4K_CREDIT_COST, quoteLocalRenderCredits } from "@/lib/render-pricing";
import { resignMediaUrl } from "@/lib/signed-media";
import { int, str } from "./args";
import type { ActionOutcome, ActionPlan, ActTool, Followed, ReadTool, Tool, ToolContext } from "./types";

// The video editor from the chat (PRD Sprint 9).
//
//   get_editor_project  what is on a project's timeline, so clips can be named
//   edit_project        the editor copilot's own changes (filter, transitions,
//                       shape, speed, fades, a title, …), all as one step with
//                       Undo. Free, as the command bar is.
//   translate_captions  the captions, in another language. Free; with Undo.
//   edit_clip_with_ai   the editor's paid AI tools on one clip, or captions for
//                       the whole edit: a card with the price first.
//   export_project      renders the edit, with the 4K plan and length rules.
//
// Every change goes through lib/editor/server-doc.ts, with the same version
// check as the editor's autosave: an editor open on the project reloads it
// (app/components/assistant/ActionCard.tsx sends the word), or, with unsaved
// work of its own, shows its "saved somewhere else" banner. Nothing is
// overwritten silently. Paid tools call the editor's own routes, so each
// tool's plan gate, limits, charge and refund apply unchanged.

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const editorHref = (projectId: string) => `/dashboard/editor?projectId=${encodeURIComponent(projectId)}`;
const failed = (id: string, why?: string): ActionOutcome => ({ items: { [id]: { state: "failed", note: "error", ...(why ? { why } : {}) } } });
/** lib/reframe.ts REFRAME_ASPECTS (a heavy module): the shapes the reframe and B-roll routes take. */
const REFRAME_SHAPES = ["9:16", "16:9", "1:1", "4:5"] as const;

// ── Finding the project and the clip ─────────────────────────────────────────

const PROJECT = { id: true, title: true, editorDoc: true, editorVersion: true, status: true, progress: true } as const;

/** Their project in the editor: by id, by the words they used, or else the one they edited last (with a note to check it). */
async function findProject(ctx: ToolContext, args: Record<string, unknown>) {
  const id = str(args.projectId, 64);
  const words = str(args.project, 80);
  const p = await prisma.project.findFirst({
    where: { userId: ctx.userId, editorDoc: { not: Prisma.AnyNull }, ...(id ? { id } : words ? { title: { contains: words, mode: "insensitive" } } : {}) },
    orderBy: { updatedAt: "desc" },
    select: PROJECT,
  });
  if (!p) return { error: id || words ? "None of their projects in the editor matches that. Look with list_projects, or ask which one." : "They have no project in the editor yet. They can start one from Home or the Tools page." } as const;
  return { project: p, ...(id || words ? {} : { note: "This is the project they edited last. If they meant another, call again with its name in project." }) };
}

const loadProject = (userId: string, id: string) => prisma.project.findFirst({ where: { id, userId }, select: PROJECT });

async function timeline(userId: string, id: string): Promise<{ title: string; doc: TimelineDoc; status: string } | null> {
  const p = await loadProject(userId, id);
  if (!p?.editorDoc) return null;
  const { normalizeDoc } = await import("@/lib/editor/types");
  return { title: p.title, doc: normalizeDoc(p.editorDoc as unknown as TimelineDoc), status: p.status };
}

/** A clip on the main video track, by id or by its number ("the second clip"). */
function pickClip(doc: TimelineDoc, args: Record<string, unknown>): VideoClip | string {
  const v = doc.tracks.video;
  if (!v.length) return "That project has no video on its timeline yet.";
  const id = str(args.clipId, 64);
  if (id) return v.find((c) => c.id === id) ?? "That clip isn't on the timeline. Look again with get_editor_project.";
  const n = int(args.clipNumber, 1, 999, 0);
  if (n) return v[n - 1] ?? `The timeline has ${v.length} video clip${v.length === 1 ? "" : "s"}.`;
  if (v.length === 1) return v[0]!;
  return `The timeline has ${v.length} video clips. Say which with clipNumber (1 is the first), or look with get_editor_project.`;
}

const clipLabel = (doc: TimelineDoc, clipId: string) => {
  const i = doc.tracks.video.findIndex((c) => c.id === clipId);
  return i < 0 ? "Clip" : `Clip ${i + 1}`;
};

// ── get_editor_project ───────────────────────────────────────────────────────

const getEditorProject: ReadTool = {
  level: "read",
  clients: ["web"],
  status: "Looking at the edit…",
  declaration: {
    name: "get_editor_project",
    description: "What is on one of their projects in the video editor: shape, length, look, and each video clip on the timeline in order (with its clipId), captions, text and audio. Use it before changing a clip, to know which one they mean.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        projectId: { type: SchemaType.STRING, description: "The project's id, if you have it." },
        project: { type: SchemaType.STRING, description: "The words they called the project by, if they said which." },
      },
    },
  },
  run: async (ctx, args) => {
    const found = await findProject(ctx, args);
    if ("error" in found) return { result: { error: found.error } };
    const t = await timeline(ctx.userId, found.project.id);
    if (!t) return { result: { error: "That project isn't in the editor." } };
    const { doc } = t;
    const names = new Map((await prisma.asset.findMany({ where: { userId: ctx.userId, id: { in: doc.tracks.video.map((c) => c.assetId) } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
    return {
      result: {
        projectId: found.project.id,
        title: t.title,
        open: editorHref(found.project.id),
        shape: doc.aspect,
        length: clock(docDuration(doc)),
        exporting: t.status === "rendering",
        clips: doc.tracks.video.map((c, i) => ({
          clipNumber: i + 1,
          clipId: c.id,
          from: clock(c.timelineStart),
          seconds: Math.round(c.duration * 10) / 10,
          file: names.get(c.assetId) ?? "a file",
          ...(c.filter ? { filter: c.filter } : {}),
          ...(c.speed && c.speed !== 1 ? { speed: c.speed } : {}),
          ...(c.muted ? { muted: true } : {}),
        })),
        captions: doc.tracks.caption.length,
        textClips: doc.tracks.text.length,
        audioClips: doc.tracks.audio.length,
        overlays: doc.tracks.overlay.length,
        ...(found.note ? { check: found.note } : {}),
      },
    };
  },
};

// ── edit_project ─────────────────────────────────────────────────────────────

const STEPS = ["setFilterAll", "setTransitionAll", "setAdjustAll", "setAspect", "setFps", "setBackground", "setNormalizeAudio", "setCleanVoice", "setSpeedAll", "fadeInOut", "addTitle", "openPanel"] as const;

/** One row on the card per change, in words the card translates. */
function stepFact(a: CopilotAction): { key: NonNullable<AssistantActionItem["facts"]>[number]["key"]; value: string } | null {
  switch (a.action) {
    case "setFilterAll": return { key: "filter", value: FILTER_PRESETS[a.filter].label };
    case "setTransitionAll": return { key: "transition", value: `${TRANSITION_PRESETS[a.transition].label}${a.duration ? ` · ${a.duration}s` : ""}` };
    case "setAdjustAll": return { key: "look", value: (["brightness", "contrast", "saturation", "warmth"] as const).filter((k) => a[k] !== undefined).map((k) => `${k} ${a[k]}`).join(", ") };
    case "setAspect": return { key: "shape", value: a.aspect };
    case "setFps": return { key: "fps", value: String(a.fps) };
    case "setBackground": return { key: "colour", value: a.color };
    case "setNormalizeAudio": return { key: "loudness", value: a.on ? "on" : "off" };
    case "setCleanVoice": return { key: "cleanVoice", value: a.on ? (a.strong ? "strong" : "on") : "off" };
    case "setSpeedAll": return { key: "speed", value: `${a.speed}×` };
    case "fadeInOut": return { key: "fade", value: `${a.seconds}s` };
    case "addTitle": return { key: "title", value: a.text };
    default: return null;
  }
}

/** The copilot's changes, plus the shape (which the editor's store sets itself). */
function applySteps(doc: TimelineDoc, steps: CopilotAction[]): TimelineDoc {
  let next = applyCopilotPlan(doc, steps, () => crypto.randomUUID());
  const shape = steps.find((a) => a.action === "setAspect");
  if (shape?.action === "setAspect") next = { ...next, aspect: shape.aspect };
  return next;
}

/** Under this, the doc a change replaced is kept on the card for its Undo; Version history keeps it either way. */
const MAX_UNDO_BYTES = 400_000;

const editProject: ActTool = {
  level: "undo",
  clients: ["web"],
  status: "Changing the edit…",
  declaration: {
    name: "edit_project",
    description: "Changes a project in the video editor, as the editor's AI command bar does: a colour filter, transitions on every cut, colour adjustments, the shape, frame rate, canvas colour, loudness, voice clean-up, speed, a fade in and out, a title. All in one go, free, with an Undo button. Captions, dubbing, reframing, upscaling, background removal and B-roll are edit_clip_with_ai; exporting is export_project.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        projectId: { type: SchemaType.STRING, description: "The project's id, if you have it." },
        project: { type: SchemaType.STRING, description: "The words they called the project by, if they said which." },
        changes: {
          type: SchemaType.ARRAY,
          description: "Only what they asked for, at most 8.",
          items: {
            type: SchemaType.OBJECT,
            properties: {
              action: { type: SchemaType.STRING, format: "enum", enum: [...STEPS] },
              filter: { type: SchemaType.STRING, format: "enum", enum: Object.keys(FILTER_PRESETS), description: "setFilterAll" },
              transition: { type: SchemaType.STRING, format: "enum", enum: (Object.keys(TRANSITION_PRESETS) as (keyof typeof TRANSITION_PRESETS)[]).filter((k) => k === "none" || TRANSITION_PRESETS[k].xfade), description: "setTransitionAll" },
              duration: { type: SchemaType.NUMBER, description: "setTransitionAll seconds, or addTitle seconds on screen." },
              brightness: { type: SchemaType.NUMBER, description: "setAdjustAll, -0.3 to 0.3" },
              contrast: { type: SchemaType.NUMBER, description: "setAdjustAll, 0.5 to 1.5" },
              saturation: { type: SchemaType.NUMBER, description: "setAdjustAll, 0 to 2" },
              warmth: { type: SchemaType.NUMBER, description: "setAdjustAll, -1 to 1" },
              aspect: { type: SchemaType.STRING, format: "enum", enum: ["9:16", "1:1", "16:9", "4:5"], description: "setAspect" },
              fps: { type: SchemaType.INTEGER, description: "setFps: 24, 25, 30 or 60" },
              color: { type: SchemaType.STRING, description: "setBackground, #rrggbb" },
              on: { type: SchemaType.BOOLEAN, description: "setNormalizeAudio, setCleanVoice" },
              strong: { type: SchemaType.BOOLEAN, description: "setCleanVoice in a noisy room" },
              speed: { type: SchemaType.NUMBER, description: "setSpeedAll: 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3 or 4" },
              seconds: { type: SchemaType.NUMBER, description: "fadeInOut, 0.2 to 3" },
              text: { type: SchemaType.STRING, description: "addTitle, up to 60 characters" },
              at: { type: SchemaType.NUMBER, description: "addTitle start, in seconds" },
              panel: { type: SchemaType.STRING, format: "enum", enum: ["silences", "music", "voiceover", "effects"], description: "openPanel: work that needs them (removing silences, picking music, recording a voiceover, effects); you get a link to the editor on that panel" },
            },
            required: ["action"],
          },
        },
      },
      required: ["changes"],
    },
  },
  prepare: async (ctx, args) => {
    const asked = readCopilotActions(args.changes);
    const steps = asked.filter((a) => a.action !== "openPanel");
    const found = await findProject(ctx, args);
    if ("error" in found) return { error: found.error! };
    // Removing silences, picking music, recording a voiceover and effects need
    // the person: the editor opens on that panel instead (?panel=).
    const askedPanel = asked.find((a) => a.action === "openPanel");
    const panel = askedPanel?.action === "openPanel" && askedPanel.panel !== "captions" ? askedPanel : undefined;
    if (!steps.length && panel) {
      return { error: `That one needs them in the editor. Give them this link, which opens the right panel: ${editorHref(found.project.id)}&panel=${panel.panel}` };
    }
    if (!steps.length) return { error: "None of those are changes the editor can make this way. Captions, dubbing, reframing, upscaling, background removal and B-roll are edit_clip_with_ai." };
    return { payload: { ids: [found.project.id], changes: steps as never, ...(panel ? { panel: panel.panel } : {}) }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const t = await timeline(ctx.userId, p.ids[0]!);
    const steps = readCopilotActions(p.changes);
    return {
      kind: "editProject",
      title: "Change the edit",
      href: withPanel(p),
      items: t ? [{ id: p.ids[0]!, label: t.title, facts: steps.map(stepFact).filter((f): f is NonNullable<typeof f> => !!f) }] : [],
    };
  },
  perform: async (ctx, p) => {
    const id = p.ids[0]!;
    const steps = readCopilotActions(p.changes);
    const { changeEditorDoc } = await import("@/lib/editor/server-doc");
    const r = await changeEditorDoc(ctx.userId, id, (doc) => applySteps(doc, steps));
    if (!r.ok) return failed(id, r.why);
    const before = JSON.stringify(r.before.doc).length <= MAX_UNDO_BYTES ? (r.before.doc as never) : null;
    return { items: { [id]: { state: "done" } }, href: withPanel(p), undo: before ? { projectId: id, version: r.version, before } : null };
  },
  undo: async (ctx, data) => putBack(ctx, data),
};

/** The editor, on the panel they still need (removing silences, music, …) if they asked for one too. */
const withPanel = (p: { ids: string[]; panel?: unknown }) => `${editorHref(p.ids[0]!)}${typeof p.panel === "string" ? `&panel=${encodeURIComponent(p.panel)}` : ""}`;

/** Puts the doc back, if nothing has been saved over the change since. */
async function putBack(ctx: ToolContext, data: unknown): Promise<number> {
  const d = data as { projectId?: string; version?: number; before?: TimelineDoc } | null;
  if (!d?.projectId || typeof d.version !== "number" || !d.before) return 0;
  const { loadEditorDoc, saveEditorDoc } = await import("@/lib/editor/server-doc");
  const now = await loadEditorDoc(ctx.userId, d.projectId);
  if (!now || now.version !== d.version) return 0;
  return (await saveEditorDoc(ctx.userId, now, d.before)).ok ? 1 : 0;
}

// ── translate_captions ───────────────────────────────────────────────────────

const translateCaptions: ActTool = {
  level: "undo",
  clients: ["web"],
  status: "Translating the captions…",
  declaration: {
    name: "translate_captions",
    description: `Translates the captions already on a project in the video editor into another language, keeping their timing and style. Free, with an Undo button. Languages: ${CAPTION_LANGUAGES.map((l) => l.label).join(", ")}. With no captions yet, make them first with edit_clip_with_ai (tool captions).`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        projectId: { type: SchemaType.STRING, description: "The project's id, if you have it." },
        project: { type: SchemaType.STRING, description: "The words they called the project by, if they said which." },
        language: { type: SchemaType.STRING, description: "The language to translate into, by name." },
      },
      required: ["language"],
    },
  },
  prepare: async (ctx, args) => {
    const lang = pickCaptionLanguage(str(args.language, 40));
    if (!lang) return { error: `Captions can't be translated into that language. They can go into: ${CAPTION_LANGUAGES.map((l) => l.label).join(", ")}.` };
    const found = await findProject(ctx, args);
    if ("error" in found) return { error: found.error! };
    const t = await timeline(ctx.userId, found.project.id);
    if (!t?.doc.tracks.caption.length) return { error: "That project has no captions yet. Make them first with edit_clip_with_ai, tool captions." };
    return { payload: { ids: [found.project.id], language: lang.code }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const t = await timeline(ctx.userId, p.ids[0]!);
    const lang = CAPTION_LANGUAGES.find((l) => l.code === p.language);
    return { kind: "translateCaptions", title: "Translate the captions", name: lang?.label ?? String(p.language), href: editorHref(p.ids[0]!), items: t ? [{ id: p.ids[0]!, label: t.title, facts: [{ key: "language", value: lang?.label ?? String(p.language) }, { key: "captions", value: String(t.doc.tracks.caption.length) }] }] : [] };
  },
  perform: async (ctx, p) => {
    const id = p.ids[0]!;
    const t = await timeline(ctx.userId, id);
    if (!t || !ctx.req) return failed(id);
    const words = captionTrackWords(t.doc.tracks.caption);
    if (!words.length) return failed(id, "There are no caption words to translate.");
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/editor/ai/translate-captions/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/editor/ai/translate-captions", body: { targetLang: p.language, words }, maxCredits: 0 });
    const translated = r.json.words as RawWordTiming[] | undefined;
    if (r.status >= 400 || !Array.isArray(translated)) return failed(id, typeof r.json.error === "string" ? r.json.error : undefined);
    const { changeEditorDoc } = await import("@/lib/editor/server-doc");
    const done = await changeEditorDoc(ctx.userId, id, (doc) => ({ ...doc, tracks: { ...doc.tracks, caption: applyTranslatedWords(doc.tracks.caption, translated) } }));
    if (!done.ok) return failed(id, done.why);
    const before = JSON.stringify(done.before.doc).length <= MAX_UNDO_BYTES ? (done.before.doc as never) : null;
    return { items: { [id]: { state: "done" } }, href: editorHref(id), undo: before ? { projectId: id, version: done.version, before } : null };
  },
  undo: async (ctx, data) => putBack(ctx, data),
};

function pickCaptionLanguage(words: string) {
  const w = words.trim().toLowerCase();
  if (!w) return null;
  return CAPTION_LANGUAGES.find((l) => l.code === w || l.label.toLowerCase() === w) ?? CAPTION_LANGUAGES.find((l) => l.label.toLowerCase().startsWith(w.slice(0, 4))) ?? null;
}

function pickDubLanguage(words: string) {
  const w = words.trim().toLowerCase();
  if (!w) return null;
  return DUB_LANGUAGES.find((l) => l.code === w || l.label.toLowerCase() === w) ?? DUB_LANGUAGES.find((l) => l.label.toLowerCase().startsWith(w.slice(0, 4))) ?? null;
}

// ── edit_clip_with_ai ────────────────────────────────────────────────────────

const AI_TOOLS = ["captions", "reframe", "upscale", "remove_background", "dub", "broll"] as const;
type AiTool = (typeof AI_TOOLS)[number];
/** The route each paid tool runs, and the lowest plan it lets in. */
const ROUTES: Record<Exclude<AiTool, "captions">, { path: string; minTier?: TierId; label: string }> = {
  reframe: { path: "reframe", label: "Smart reframe" },
  upscale: { path: "upscale", minTier: "pro", label: "Upscale" },
  remove_background: { path: "remove-background", minTier: "pro", label: "Background removal" },
  dub: { path: "dub", minTier: "pro", label: "Dub" },
  broll: { path: "broll", label: "AI B-roll" },
};
const AI_KIND: Record<AiTool, string> = { captions: "editorCaptions", reframe: "reframeClip", upscale: "upscaleClip", remove_background: "removeClipBackground", dub: "dubEditorClip", broll: "addBroll" };
const AI_TITLE: Record<AiTool, string> = { captions: "Caption the edit", reframe: "Reframe a clip", upscale: "Upscale a clip", remove_background: "Remove a clip's background", dub: "Dub a clip", broll: "Add AI B-roll" };
/** Captions in the chat wait for the transcript, so they are kept to edits a reply can wait for. */
const CHAT_CAPTION_MAX_SEC = 5 * 60;

const range = (c: VideoClip) => ({ assetId: c.assetId, srcIn: c.srcIn, duration: c.duration, speed: c.speed ?? 1 });
const sourceSec = (c: VideoClip) => c.duration * (c.speed ?? 1);

/** What the captions would transcribe, per source file, clamped to the file. */
async function captionPlan(userId: string, doc: TimelineDoc) {
  const groups = planCaptionGeneration(doc);
  const files = new Map((await prisma.asset.findMany({ where: { userId, id: { in: groups.map((g) => g.assetId) } }, select: { id: true, duration: true } })).map((a) => [a.id, a.duration ?? 0]));
  return groups.map((g) => {
    const r = captionSourceRange(g.clips);
    const fileSec = files.get(g.assetId) ?? 0;
    const to = fileSec > 0 ? Math.min(r.toSec, fileSec) : r.toSec;
    const from = Math.min(r.fromSec, to);
    return { ...g, fromSec: from, toSec: to, minutes: billableCaptionMinutes(Math.max(0, to - from)) };
  });
}

async function videoSize(userId: string, assetId: string) {
  const { loadOwnedAsset, probeAssetVideo } = await import("@/lib/editor/ai-jobs");
  const asset = await loadOwnedAsset(userId, assetId, ["video"]);
  return asset ? probeAssetVideo(asset).catch(() => null) : null;
}

/** The price of a tool on a clip, as its route works it out. */
async function aiPrice(userId: string, tool: AiTool, doc: TimelineDoc, clip: VideoClip | null, p: Record<string, unknown>): Promise<{ credits: number; minutes: number } | string> {
  if (tool === "captions") return { credits: 0, minutes: (await captionPlan(userId, doc)).reduce((n, g) => n + g.minutes, 0) };
  if (tool === "reframe" || tool === "broll") return { credits: tool === "reframe" ? REFRAME_CREDITS : BROLL_CREDITS, minutes: 0 };
  if (!clip) return "That clip isn't on the timeline any more.";
  if (tool === "dub") return { credits: computeDubCost(sourceSec(clip), (await getAutoClipPricing()).dubPerMinute), minutes: 0 };
  const size = await videoSize(userId, clip.assetId);
  if (!size?.w || !size.h) return "That clip's video couldn't be read.";
  if (tool === "upscale") return { credits: upscaleCredits(size.w, size.h, sourceSec(clip), size.fps, p.target as UpscaleTarget), minutes: 0 };
  return { credits: bgRemovalCredits(sourceSec(clip), size.fps), minutes: 0 };
}

const editClipWithAi: ActTool = {
  level: "approve",
  clients: ["web"],
  status: "Getting the AI tool ready…",
  declaration: {
    name: "edit_clip_with_ai",
    description: "Runs one of the video editor's AI tools on a project: captions for the whole edit (Clip Minutes), or on one video clip smart reframe to the project's shape, upscale (Pro), background removal (Pro), dub into another language (Pro), or AI B-roll over a stretch of time. Shows a card with the price; runs only when they press it. The result lands on the timeline.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        tool: { type: SchemaType.STRING, format: "enum", enum: [...AI_TOOLS] },
        projectId: { type: SchemaType.STRING, description: "The project's id, if you have it." },
        project: { type: SchemaType.STRING, description: "The words they called the project by, if they said which." },
        clipId: { type: SchemaType.STRING, description: "The video clip's id from get_editor_project (not for captions or broll)." },
        clipNumber: { type: SchemaType.INTEGER, description: "Or the clip's place on the timeline, 1 for the first." },
        language: { type: SchemaType.STRING, description: "dub: the language to dub into. captions: the spoken language, only if they said." },
        target: { type: SchemaType.STRING, format: "enum", enum: [...UPSCALE_TARGETS], description: "upscale: 1080p unless they ask." },
        subject: { type: SchemaType.STRING, format: "enum", enum: ["person", "object"], description: "remove_background: person unless they say it's an object." },
        prompt: { type: SchemaType.STRING, description: "broll: the shot to make, in a few words." },
        at: { type: SchemaType.NUMBER, description: "broll: where it starts on the timeline, in seconds." },
        seconds: { type: SchemaType.NUMBER, description: `broll: how long, ${BROLL_MIN_SEC} to ${BROLL_MAX_SEC} seconds.` },
      },
      required: ["tool"],
    },
  },
  prepare: async (ctx, args) => {
    const tool = str(args.tool, 30) as AiTool;
    if (!AI_TOOLS.includes(tool)) return { error: `The editor's AI tools are: ${AI_TOOLS.join(", ")}.` };
    const found = await findProject(ctx, args);
    if ("error" in found) return { error: found.error! };
    const t = await timeline(ctx.userId, found.project.id);
    if (!t?.doc.tracks.video.length) return { error: "That project has no video on its timeline yet." };
    const doc = t.doc;
    const need = tool === "captions" ? undefined : ROUTES[tool].minTier;
    if (need && !tierAtLeast(await getUserTier(ctx.userId), need)) return { error: `${ROUTES[tool as keyof typeof ROUTES].label} is on the ${need === "pro" ? "Pro" : need} plan and up. Tell them, and offer the Billing page.` };
    const note = found.note ? { note: found.note } : {};
    const base = { ids: [found.project.id], tool };

    if (tool === "captions") {
      const lang = str(args.language, 40) ? pickCaptionLanguage(str(args.language, 40)) : null;
      if (str(args.language, 40) && !lang) return { error: `Captions don't transcribe that language. They do: ${CAPTION_LANGUAGES.map((l) => l.label).join(", ")}.` };
      const plan = await captionPlan(ctx.userId, doc);
      const total = plan.reduce((n, g) => n + (g.toSec - g.fromSec), 0);
      if (total > CHAT_CAPTION_MAX_SEC) return { error: `This edit has ${clock(total)} to transcribe, too long to wait for in the chat. Give them the editor's Captions panel: ${editorHref(found.project.id)}` };
      return { payload: { ...base, ...(lang ? { language: lang.code } : {}) }, ...note };
    }
    if (tool === "broll") {
      const prompt = str(args.prompt, 200);
      if (!prompt) return { error: "Say what the B-roll shot should show, in a few words." };
      if (!(REFRAME_SHAPES as readonly string[]).includes(doc.aspect)) return { error: "B-roll needs the project in 9:16, 16:9, 1:1 or 4:5. Change its shape first with edit_project." };
      const total = docDuration(doc);
      const at = Math.max(0, Math.min(typeof args.at === "number" ? args.at : 0, Math.max(0, total - BROLL_MIN_SEC)));
      const seconds = Math.min(BROLL_MAX_SEC, Math.max(BROLL_MIN_SEC, typeof args.seconds === "number" ? args.seconds : 3));
      return { payload: { ...base, prompt, at: Math.round(at * 10) / 10, seconds }, ...note };
    }
    const clip = pickClip(doc, args);
    if (typeof clip === "string") return { error: clip };
    const max = { reframe: REFRAME_MAX_SEC, upscale: UPSCALE_MAX_SEC, remove_background: BG_REMOVAL_MAX_SEC, dub: DUB_MAX_SEC }[tool];
    if (sourceSec(clip) > max) return { error: `${ROUTES[tool].label} takes clips up to ${clock(max)}; this one is ${clock(sourceSec(clip))}. They can split it in the editor first.` };
    if (tool === "reframe" && !(REFRAME_SHAPES as readonly string[]).includes(doc.aspect)) return { error: "Reframing aims the clip at the project's shape, and this project keeps its original shape. Change it first with edit_project (setAspect)." };
    if (tool === "dub") {
      const lang = pickDubLanguage(str(args.language, 40));
      if (!lang) return { error: `Dubbing doesn't have that language. It has: ${DUB_LANGUAGES.map((l) => l.label).join(", ")}.` };
      if ((clip.speed ?? 1) !== 1) return { error: "That clip plays at another speed. It needs to be back at 1× to be dubbed (edit_project, setSpeedAll 1)." };
      return { payload: { ...base, clip: clip.id, language: lang.code }, ...note };
    }
    if (tool === "upscale") {
      const target = (UPSCALE_TARGETS as readonly string[]).includes(str(args.target, 10)) ? str(args.target, 10) : "1080p";
      return { payload: { ...base, clip: clip.id, target }, ...note };
    }
    return { payload: { ...base, clip: clip.id, ...(tool === "remove_background" ? { subject: args.subject === "object" ? "object" : "person" } : {}) }, ...note };
  },
  describe: async (ctx, p) => {
    const tool = p.tool as AiTool;
    const t = await timeline(ctx.userId, p.ids[0]!);
    const plan: ActionPlan = { kind: AI_KIND[tool], title: AI_TITLE[tool], href: editorHref(p.ids[0]!), items: [] };
    if (!t || t.status === "rendering") return plan;
    const clip = typeof p.clip === "string" ? t.doc.tracks.video.find((c) => c.id === p.clip) ?? null : null;
    if (typeof p.clip === "string" && !clip) return plan;
    const price = await aiPrice(ctx.userId, tool, t.doc, clip, p);
    if (typeof price === "string") return plan;
    const facts: NonNullable<AssistantActionItem["facts"]> = [];
    if (tool === "dub") {
      const lang = DUB_LANGUAGES.find((l) => l.code === p.language);
      plan.name = lang?.label ?? String(p.language);
      facts.push({ key: "language", value: lang?.label ?? String(p.language) });
    }
    if (tool === "captions" && p.language) facts.push({ key: "language", value: CAPTION_LANGUAGES.find((l) => l.code === p.language)?.label ?? String(p.language) });
    if (tool === "upscale") facts.push({ key: "quality", value: String(p.target) });
    if (tool === "reframe") facts.push({ key: "shape", value: t.doc.aspect });
    if (tool === "broll") facts.push({ key: "prompt", value: String(p.prompt) }, { key: "at", value: `${clock(Number(p.at))} · ${p.seconds}s` });
    if (clip) facts.push({ key: "seconds", value: clock(sourceSec(clip)) });
    const label = clip ? `${clipLabel(t.doc, clip.id)} · ${t.title}` : t.title;
    plan.items = [{ id: p.ids[0]!, label, cost: { ...(price.credits ? { credits: price.credits } : {}), ...(price.minutes ? { minutes: price.minutes } : {}) }, facts }];
    return plan;
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const tool = p.tool as AiTool;
    const t = await timeline(ctx.userId, id);
    if (!t || !ctx.req) return failed(id);
    const { callRoute } = await import("../call-route");
    const overCap = "The price changed since this card was made, so nothing was charged. Ask again for a new card.";

    if (tool === "captions") {
      const { POST } = await import("@/app/api/editor/captions/route");
      const plan = await captionPlan(ctx.userId, t.doc);
      const cues: CaptionClip[] = [];
      let left = approved.minutes;
      for (const g of plan) {
        const r = await callRoute(POST, ctx.req, { path: "/api/editor/captions", body: { assetId: g.assetId, fromSec: g.fromSec, toSec: g.toSec, ...(p.language ? { languageCode: p.language } : {}) }, maxCredits: 0, maxMinutes: left });
        if (r.overCap) return failed(id, overCap);
        if (r.status >= 400 || !Array.isArray(r.json.words)) return failed(id, typeof r.json.error === "string" ? r.json.error : undefined);
        left -= typeof r.json.minutesCharged === "number" ? r.json.minutesCharged : g.minutes;
        for (const clip of g.clips) cues.push(...wordsToCaptionCues(r.json.words as RawWordTiming[], clip));
      }
      if (!cues.length) return failed(id, "No speech was heard in this edit, so there are no captions to add.");
      const { changeEditorDoc } = await import("@/lib/editor/server-doc");
      const done = await changeEditorDoc(ctx.userId, id, (doc) => ({ ...doc, tracks: { ...doc.tracks, caption: cues.sort((a, b) => a.timelineStart - b.timelineStart) } }));
      return done.ok ? { items: { [id]: { state: "done" } }, href: editorHref(id) } : failed(id, done.why);
    }

    const route = ROUTES[tool];
    const clip = typeof p.clip === "string" ? t.doc.tracks.video.find((c) => c.id === p.clip) : undefined;
    if (tool !== "broll" && !clip) return failed(id, "That clip isn't on the timeline any more.");
    const body =
      tool === "broll" ? { prompt: p.prompt, aspect: t.doc.aspect, durationSec: p.seconds }
      : tool === "reframe" ? { ...range(clip!), aspect: t.doc.aspect }
      : tool === "upscale" ? { ...range(clip!), target: p.target }
      : tool === "dub" ? { ...range(clip!), targetLang: p.language }
      : { ...range(clip!), subject: p.subject };
    const mod = await ({
      reframe: () => import("@/app/api/editor/ai/reframe/route"),
      upscale: () => import("@/app/api/editor/ai/upscale/route"),
      remove_background: () => import("@/app/api/editor/ai/remove-background/route"),
      dub: () => import("@/app/api/editor/ai/dub/route"),
      broll: () => import("@/app/api/editor/ai/broll/route"),
    } as const)[tool]();
    const r = await callRoute(mod.POST, ctx.req, { path: `/api/editor/ai/${route.path}`, body: { ...body, idempotencyKey: crypto.randomUUID() }, maxCredits: approved.credits });
    const why = r.overCap ? overCap : r.status === 402 ? "There aren't enough AI credits for this any more. Nothing was charged." : typeof r.json.error === "string" ? r.json.error : undefined;
    if (r.status >= 400 || typeof r.json.jobId !== "string") return failed(id, why);
    return { items: { [id]: { state: "done" } }, jobId: r.json.jobId, href: editorHref(id) };
  },
  follow: followAiJob,
  files: aiJobFiles,
};

/** How long a Generation may stay pending (lib/editor/ai-jobs.ts EDITOR_AI_JOB_STALE_MS). */
const AI_JOB_STALE_MS = 60 * 60 * 1000;
/** Another look may take over placing a result after this long (its server went away mid-way). */
const PLACING_MS = 2 * 60 * 1000;

/**
 * The job, and once it's done its result on the timeline. Placing it is the one
 * change made here, once: the action row is claimed first (finishedAt marks a
 * look that is placing it), so two looks at once can't place it twice.
 */
async function followAiJob(userId: string, jobId: string, items: AssistantActionItem[]): Promise<Followed> {
  const fail = (why: string): Followed => ({ status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why })) });
  const g = await prisma.generation.findFirst({ where: { id: jobId, userId }, select: { status: true, progress: true, errorMessage: true, createdAt: true, result: true, resultAssetId: true, creditsCost: true } });
  if (!g) return fail("This job can't be found any more.");
  if (g.status === "failed" || g.status === "refunded" || g.status === "cancelled") return fail(g.errorMessage && g.errorMessage.length < 160 ? g.errorMessage : "This didn't work. Your credits were refunded.");
  if (g.status !== "completed") {
    if (Date.now() - g.createdAt.getTime() > AI_JOB_STALE_MS) return fail("This stopped before it finished. Your credits were refunded.");
    return { status: "running", progress: Math.max(3, Math.min(95, g.progress)) };
  }
  const action = await prisma.assistantAction.findFirst({ where: { userId, jobId, tool: "edit_clip_with_ai" }, select: { id: true, payload: true } });
  if (!action) return fail("This job can't be found any more.");
  const claimed = await prisma.assistantAction.updateMany({
    where: { id: action.id, status: "running", OR: [{ finishedAt: null }, { finishedAt: { lt: new Date(Date.now() - PLACING_MS) } }] },
    data: { finishedAt: new Date() },
  });
  if (!claimed.count) return { status: "running", progress: 98 };

  const p = action.payload as { ids: string[]; tool: AiTool; clip?: string; language?: string; at?: number; seconds?: number };
  const result = (g.result ?? {}) as { srcInOffset?: number; focusKeyframes?: FocusKeyframe[]; label?: string };
  const asset = g.resultAssetId;
  const { changeEditorDoc } = await import("@/lib/editor/server-doc");
  const { swapAssetInDoc, reframeInDoc, dubInDoc, brollInDoc } = await import("@/lib/editor/ai-result-doc");
  const newId = () => crypto.randomUUID();
  const placed = await changeEditorDoc(userId, p.ids[0]!, (doc) => {
    if (p.tool === "reframe") return reframeInDoc(doc, p.clip!, result.focusKeyframes ?? []);
    if (!asset) throw new Error("Nothing was saved to your Assets, so there is nothing to put on the timeline.");
    if (p.tool === "dub") return dubInDoc(doc, p.clip!, asset, result.label ?? DUB_LANGUAGES.find((l) => l.code === p.language)?.label ?? "", newId);
    if (p.tool === "broll") return brollInDoc(doc, asset, p.at ?? 0, p.seconds ?? BROLL_MIN_SEC, newId);
    return swapAssetInDoc(doc, p.clip!, asset, result.srcInOffset ?? 0);
  });
  // Paid for and made: whatever stopped it going on the timeline, the file is kept.
  if (!placed.ok) return fail(/Assets/.test(placed.why) ? placed.why : `${placed.why} The result is in your Assets.`);
  return { status: "done" };
}

async function aiJobFiles(userId: string, jobId: string): Promise<AssistantActionView["files"]> {
  const g = await prisma.generation.findFirst({ where: { id: jobId, userId }, select: { resultAssetId: true } });
  const a = g?.resultAssetId ? await prisma.asset.findFirst({ where: { id: g.resultAssetId, userId }, select: { id: true, name: true, kind: true, url: true } }) : null;
  if (!a) return null;
  const url = await resignMediaUrl(a.url).catch(() => null);
  const kind = a.kind === "video" || a.kind === "audio" || a.kind === "image" ? a.kind : "file";
  return [{ assetId: a.id, name: a.name, kind, url, download: url ? `/api/media/download?${new URLSearchParams({ src: url, name: a.name })}` : null }];
}

// ── export_project ───────────────────────────────────────────────────────────

const exportProject: ActTool = {
  level: "approve",
  clients: ["web"],
  status: "Getting the export ready…",
  declaration: {
    name: "export_project",
    description: "Exports a project from the video editor to an MP4, as its last save stands. 1080p, or 4K on Pro and up for videos up to 5 minutes. Shows a card with the price (often free on a paid plan); runs only when they press it. The video appears on the card when it's ready.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        projectId: { type: SchemaType.STRING, description: "The project's id, if you have it." },
        project: { type: SchemaType.STRING, description: "The words they called the project by, if they said which." },
        quality: { type: SchemaType.STRING, format: "enum", enum: ["1080p", "4k"], description: "1080p unless they ask for 4K." },
      },
    },
  },
  prepare: async (ctx, args) => {
    const quality = isExportQuality(str(args.quality, 10).toLowerCase()) ? str(args.quality, 10).toLowerCase() : "1080p";
    const found = await findProject(ctx, args);
    if ("error" in found) return { error: found.error! };
    const t = await timeline(ctx.userId, found.project.id);
    if (!t?.doc.tracks.video.length) return { error: "That project has no video on its timeline yet, so there is nothing to export." };
    if (t.status === "rendering") return { error: "That project is already exporting. It will be ready soon." };
    const refused = checkExportQuality(quality as "1080p" | "4k", await getUserTier(ctx.userId), docDuration(t.doc));
    if (refused) return { error: `${refused.body.message} Offer 1080p instead.` };
    return { payload: { ids: [found.project.id], quality }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const t = await timeline(ctx.userId, p.ids[0]!);
    const plan: ActionPlan = { kind: "exportProject", title: "Export the video", href: editorHref(p.ids[0]!), items: [] };
    if (!t || t.status === "rendering" || !t.doc.tracks.video.length) return plan;
    const credits = p.quality === "4k" ? EXPORT_4K_CREDIT_COST : await quoteLocalRenderCredits(ctx.userId, await getUserTier(ctx.userId));
    plan.items = [{ id: p.ids[0]!, label: t.title, cost: credits ? { credits } : undefined, facts: [{ key: "quality", value: p.quality === "4k" ? "4K" : "1080p" }, { key: "length", value: clock(docDuration(t.doc)) }, ...(credits ? [] : [{ key: "free" as const, value: "" }])] }];
    return plan;
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    if (!ctx.req) return failed(id);
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/editor/render/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/editor/render", body: { projectId: id, quality: p.quality }, maxCredits: approved.credits });
    const why = r.overCap ? "The price changed since this card was made (today's free exports may have run out), so nothing was charged. Ask again for a new card."
      : r.status === 402 ? "There aren't enough AI credits for this any more. Nothing was charged."
      : typeof r.json.message === "string" ? r.json.message : typeof r.json.error === "string" ? r.json.error : undefined;
    if (r.status >= 400) return failed(id, why);
    return { items: { [id]: { state: "done" } }, jobId: id, href: editorHref(id) };
  },
  follow: async (userId, jobId, items) => {
    const p = await prisma.project.findFirst({ where: { id: jobId, userId }, select: { status: true, progress: true, failureReason: true } });
    const fail = (why: string): Followed => ({ status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why })) });
    if (!p) return fail("That project can't be found any more.");
    if (p.status === "completed") return { status: "done" };
    if (p.status === "failed") return fail(`${p.failureReason ?? "The export didn't work."} Any credit it cost was refunded.`);
    return { status: "running", progress: Math.max(3, Math.min(99, p.progress ?? 0)) };
  },
  files: async (userId, jobId) => {
    const p = await prisma.project.findFirst({ where: { id: jobId, userId }, select: { title: true, videoUrl: true } });
    const url = p?.videoUrl ? await resignMediaUrl(p.videoUrl).catch(() => null) : null;
    if (!p || !url) return null;
    const name = `${p.title || "Video"}.mp4`;
    return [{ assetId: null, name, kind: "video", url, download: `/api/media/download?${new URLSearchParams({ src: url, name })}` }];
  },
};

export const EDITOR_TOOLS: Record<string, Tool> = {
  get_editor_project: getEditorProject,
  edit_project: editProject,
  translate_captions: translateCaptions,
  edit_clip_with_ai: editClipWithAi,
  export_project: exportProject,
};
