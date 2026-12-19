import { SchemaType } from "@google/generative-ai";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { AUTO_EDIT_CREDITS, AUTO_EDIT_TWEAK_CREDITS, AUTO_EDIT_VIDEO_SHOT_CREDITS, autoEditLengthRefusal, autoEditMinutes, autoEditPaidShots, isAutoEditProject } from "@/lib/auto-edit/billing";
import { AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { AUTO_EDIT_TEMPLATES, DEFAULT_AUTO_EDIT_TEMPLATE_ID, parseAutoEditOptions, templateExtraCredits } from "@/lib/auto-edit/templates";
import { CAPTION_LANGUAGES } from "@/lib/languages";
import { prisma } from "@/lib/prisma";
import { resignMediaUrl } from "@/lib/signed-media";
import { str } from "./args";
import type { ActionOutcome, ActTool, Followed, Tool, ToolContext } from "./types";

// Caption Studio and Autopilot from the chat (PRD S8-2, S8-5).
//
// A Caption Studio project is free to start: the card's Open takes them to it,
// where the captions are made. Autopilot edits a raw take for Clip Minutes and
// credits; it is hidden from everyone but admins until it launches
// (lib/auto-edit/launch.ts), as its page is. Both go through their own routes.

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const failed = (id: string, why?: string): ActionOutcome => ({ items: { [id]: { state: "failed", note: "error", ...(why ? { why } : {}) } } });

/** Their video: by id, by the words they used, or else the newest (with a note to check it). */
async function findVideo(ctx: ToolContext, args: Record<string, unknown>) {
  const id = str(args.fileId, 64);
  const words = str(args.file, 80);
  const v = await prisma.asset.findFirst({
    where: { userId: ctx.userId, kind: "video", status: "ready", archivedAt: null, ...(id ? { id } : words ? { name: { contains: words, mode: "insensitive" } } : {}) },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, duration: true },
  });
  if (!v) return { error: id || words ? "No video in their Assets matches that. Look with list_assets, or ask which one." : "There's no video in their Assets yet. They can add one with the paperclip button next to the message box." } as const;
  return { video: v, ...(id || words ? {} : { note: "This is their newest video. If they named or described a different one, call again with its name in file." }) };
}
const loadVideo = (userId: string, id: string) => prisma.asset.findFirst({ where: { id, userId, kind: "video", status: "ready", archivedAt: null }, select: { id: true, name: true, duration: true } });

// ── Caption Studio ───────────────────────────────────────────────────────────

/** lib/captions/studio.ts STUDIO_ASPECTS; the route checks them again. */
const SHAPES = ["9:16", "original", "4:5", "1:1", "16:9"] as const;

const startCaptionProject: ActTool = {
  level: "undo",
  clients: ["web"],
  feature: "caption-studio",
  status: "Starting Caption Studio…",
  declaration: {
    name: "start_caption_project",
    description: "Starts a Caption Studio project from one of their videos: a captioned video they then style and export in Caption Studio. Free to start; happens at once, with Open and Undo buttons.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        fileId: { type: SchemaType.STRING, description: "The video's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the video by, if they said which." },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...SHAPES], description: "9:16 unless they ask. original keeps the video's shape." },
        language: { type: SchemaType.STRING, description: "The language spoken in the video, only if they said." },
      },
    },
  },
  prepare: async (ctx, args) => {
    const found = await findVideo(ctx, args);
    if ("error" in found) return { error: found.error! };
    const asked = str(args.language, 40).toLowerCase();
    const lang = asked ? CAPTION_LANGUAGES.find((l) => l.code === asked || l.label.toLowerCase() === asked) : undefined;
    if (asked && !lang) return { error: `Caption Studio doesn't transcribe that language. It does: ${CAPTION_LANGUAGES.map((l) => l.label).join(", ")}.` };
    const shape = (SHAPES as readonly string[]).includes(str(args.shape, 10)) ? str(args.shape, 10) : "9:16";
    return { payload: { ids: [found.video.id], shape, ...(lang ? { language: lang.code } : {}) }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const v = await loadVideo(ctx.userId, p.ids[0]!);
    const lang = CAPTION_LANGUAGES.find((l) => l.code === p.language);
    return {
      kind: "startCaptionProject",
      title: "Start a Caption Studio project",
      items: v ? [{ id: v.id, label: v.name, facts: [{ key: "shape", value: p.shape as string }, ...(lang ? [{ key: "language" as const, value: lang.label }] : []), { key: "freeTool", value: "" }] }] : [],
    };
  },
  perform: async (ctx, p) => {
    const id = p.ids[0]!;
    if (!ctx.req) return failed(id);
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/captions/projects/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/captions/projects", body: { assetId: id, aspect: p.shape, ...(p.language ? { language: p.language } : {}) }, maxCredits: 0 });
    const projectId = typeof r.json.projectId === "string" ? r.json.projectId : null;
    if (r.status >= 400 || !projectId) return failed(id, typeof r.json.error === "string" ? r.json.error : undefined);
    const made = await prisma.project.findUnique({ where: { id: projectId }, select: { updatedAt: true } });
    return { items: { [id]: { state: "done" } }, href: `/dashboard/captions/${encodeURIComponent(projectId)}?step=edit`, undo: { projectId, updatedAt: made?.updatedAt.toISOString() ?? null } };
  },
  // Removes the project again, unless they've worked on it since (it was saved again).
  undo: async (ctx, data) => {
    const d = data as { projectId: string; updatedAt: string | null };
    if (!d.updatedAt) return 0;
    return (await prisma.project.deleteMany({ where: { id: d.projectId, userId: ctx.userId, status: "draft", updatedAt: new Date(d.updatedAt) } })).count;
  },
};

// ── Autopilot ────────────────────────────────────────────────────────────────

const autopilotLive = () => AUTO_EDIT_LIVE;
const STYLES = AUTO_EDIT_TEMPLATES.map((t) => t.id as string);
const styleLabel = (id: string) => (id === "auto" ? "Picked by the AI" : (AUTO_EDIT_TEMPLATES.find((t) => t.id === id)?.label ?? id));

/** What an edit of this length costs this person: lib/auto-edit/start-edit.ts's charges, in the same order. */
async function editPrice(userId: string, seconds: number, styleId: string) {
  const tier = await getUserTier(userId);
  const shots = autoEditPaidShots(tier, parseAutoEditOptions({}).videoShots);
  return { minutes: autoEditMinutes(seconds), credits: AUTO_EDIT_CREDITS + templateExtraCredits(styleId) + shots * AUTO_EDIT_VIDEO_SHOT_CREDITS };
}

async function followEdit(userId: string, jobId: string, items: AssistantActionItem[]): Promise<Followed> {
  const p = await prisma.project.findFirst({ where: { id: jobId, userId }, select: { status: true, progress: true, failureReason: true } });
  if (!p) return { status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "gone" })) };
  if (p.status === "completed") return { status: "done" };
  if (p.status === "failed") return { status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why: p.failureReason ?? "This edit didn't work. Your minutes and credits were refunded." })) };
  return { status: "running", progress: Math.max(3, Math.min(99, p.progress)) };
}

async function editFiles(userId: string, jobId: string): Promise<AssistantActionView["files"]> {
  const p = await prisma.project.findFirst({ where: { id: jobId, userId }, select: { title: true, videoUrl: true } });
  const url = p?.videoUrl ? await resignMediaUrl(p.videoUrl).catch(() => null) : null;
  if (!p || !url) return null;
  const name = `${p.title}.mp4`;
  return [{ assetId: null, name, kind: "video", url, download: `/api/media/download?${new URLSearchParams({ src: url, name })}` }];
}

const startAutopilot: ActTool = {
  level: "approve",
  clients: ["web"],
  feature: "autopilot",
  hiddenUntil: autopilotLive,
  status: "Finding the video…",
  declaration: {
    name: "start_autopilot",
    description: `Autopilot: edits a raw take (up to 3 minutes) into a finished vertical video with cuts, captions, B-roll and music. Shows a card with the price in Clip Minutes and credits; it runs only when they press it. Styles: ${AUTO_EDIT_TEMPLATES.map((t) => `${t.id} (${t.label})`).join(", ")}, or auto to let the AI pick.`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        fileId: { type: SchemaType.STRING, description: "The video's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the video by, if they said which." },
        style: { type: SchemaType.STRING, format: "enum", enum: [...STYLES, "auto"], description: `${DEFAULT_AUTO_EDIT_TEMPLATE_ID} unless they ask for a style.` },
        notes: { type: SchemaType.STRING, description: "What they want from the edit, in their words, if they said." },
      },
    },
  },
  prepare: async (ctx, args) => {
    const found = await findVideo(ctx, args);
    if ("error" in found) return { error: found.error! };
    const refusal = autoEditLengthRefusal(found.video.duration ?? 0, await getUserTier(ctx.userId));
    if (refusal) return { error: refusal };
    const style = (STYLES as string[]).includes(str(args.style, 40)) || args.style === "auto" ? str(args.style, 40) : DEFAULT_AUTO_EDIT_TEMPLATE_ID;
    return { payload: { ids: [found.video.id], style, notes: str(args.notes, 500) }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const v = await loadVideo(ctx.userId, p.ids[0]!);
    if (!v) return { kind: "startAutopilot", title: "Edit with Autopilot", items: [] };
    const cost = await editPrice(ctx.userId, v.duration ?? 0, p.style as string);
    return {
      kind: "startAutopilot",
      title: "Edit with Autopilot",
      href: `/dashboard/auto-edit?asset=${encodeURIComponent(v.id)}`,
      items: [{ id: v.id, label: v.name, cost, facts: [{ key: "style", value: styleLabel(p.style as string) }, { key: "seconds", value: clock(v.duration ?? 0) }, ...(p.notes ? [{ key: "focus" as const, value: p.notes as string }] : [])] }],
    };
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    if (!ctx.req) return failed(id);
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/auto-edit/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/auto-edit", body: { assetId: id, templateId: p.style, ...(p.notes ? { instructions: p.notes } : {}) }, maxCredits: approved.credits, maxMinutes: approved.minutes });
    const projectId = typeof r.json.projectId === "string" ? r.json.projectId : null;
    if (r.overCap) return failed(id, "The price changed since this card was made, so nothing was charged. Ask again for a new card.");
    if (r.status >= 400 || !projectId) return failed(id, typeof r.json.error === "string" ? r.json.error : undefined);
    return { items: { [id]: { state: "done" } }, jobId: projectId, href: `/dashboard/auto-edit?projectId=${encodeURIComponent(projectId)}` };
  },
  follow: followEdit,
  files: editFiles,
};

/** Their Autopilot edits, newest first. */
async function autopilotEdits(userId: string, words = "") {
  const rows = await prisma.project.findMany({
    where: { userId, productType: "editor", ...(words ? { title: { contains: words, mode: "insensitive" } } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 30,
    select: { id: true, title: true, status: true, subtitlesStyle: true },
  });
  return rows.filter((r) => isAutoEditProject(r.subtitlesStyle));
}

const reviseAutopilot: ActTool = {
  level: "approve",
  clients: ["web"],
  feature: "autopilot",
  hiddenUntil: autopilotLive,
  status: "Finding the edit…",
  declaration: {
    name: "revise_autopilot",
    description: `Changes a finished Autopilot edit as they describe ("calmer pace", "bigger captions", "cut the part about pricing"). ${AUTO_EDIT_TWEAK_CREDITS} credits; the card shows it, and it runs only when they press it.`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        editId: { type: SchemaType.STRING, description: "The edit's project id, if you have it." },
        edit: { type: SchemaType.STRING, description: "Words from the edit's title, if they said which; else their latest edit." },
        change: { type: SchemaType.STRING, description: "What to change, in their words." },
      },
      required: ["change"],
    },
  },
  prepare: async (ctx, args) => {
    const change = str(args.change, 300);
    if (!change) return { error: "Ask what they'd like changed in the edit." };
    const id = str(args.editId, 64);
    const edits = await autopilotEdits(ctx.userId, id ? "" : str(args.edit, 80));
    const edit = id ? edits.find((e) => e.id === id) : edits[0];
    if (!edit) return { error: "No Autopilot edit of theirs matches that." };
    if (edit.status !== "completed") return { error: "That edit hasn't finished yet. It can be changed once it's done." };
    return { payload: { ids: [edit.id], change } };
  },
  describe: async (ctx, p) => {
    const edit = (await autopilotEdits(ctx.userId)).find((e) => e.id === p.ids[0]);
    return {
      kind: "reviseAutopilot",
      title: "Change an Autopilot edit",
      href: `/dashboard/auto-edit?projectId=${encodeURIComponent(p.ids[0]!)}`,
      items: edit && edit.status === "completed" ? [{ id: edit.id, label: edit.title, cost: { credits: AUTO_EDIT_TWEAK_CREDITS }, facts: [{ key: "focus", value: p.change as string }] }] : [],
    };
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    if (!ctx.req) return failed(id);
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/auto-edit/revise/route");
    const r = await callRoute(POST, ctx.req, { path: "/api/auto-edit/revise", body: { projectId: id, message: p.change }, maxCredits: approved.credits });
    if (r.overCap) return failed(id, "The price changed since this card was made, so nothing was charged. Ask again for a new card.");
    if (r.status >= 400) return failed(id, typeof r.json.error === "string" ? r.json.error : undefined);
    return { items: { [id]: { state: "done" } }, jobId: id, href: `/dashboard/auto-edit?projectId=${encodeURIComponent(id)}` };
  },
  follow: followEdit,
  files: editFiles,
};

export const STUDIO_TOOLS: Record<string, Tool> = { start_caption_project: startCaptionProject, start_autopilot: startAutopilot, revise_autopilot: reviseAutopilot };
export const AUTOPILOT_PRICE = editPrice;
