import { SchemaType } from "@google/generative-ai";
import type { AssistantCard } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { resignMediaUrl } from "@/lib/signed-media";
import { int, str } from "./args";
import type { Tool } from "./types";

// Projects and clips: finding them, their strongest hooks, what a clip says.

/** A clip's words as plain text (its transcriptJson is word timings). */
function transcriptText(json: unknown, maxWords: number): string {
  if (!Array.isArray(json)) return "";
  return json
    .slice(0, maxWords)
    .map((w) => (w && typeof w === "object" && "word" in w ? String((w as { word: unknown }).word) : ""))
    .filter(Boolean)
    .join(" ");
}

const FILLER = new Set(["my", "the", "a", "an", "of", "in", "on", "for", "and", "project", "projects", "video", "videos", "clip", "clips", "podcast", "episode", "latest", "last", "new"]);
/** The words worth searching titles for ("my demo project" → ["demo"]). */
export function queryWords(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !FILLER.has(w)))].slice(0, 6);
}

export const PROJECT_TOOLS: Record<string, Tool> = {
  list_projects: {
    level: "read",
    status: "Looking at your projects…",
    declaration: {
      name: "list_projects",
      description: "List the person's projects (AutoClip runs and edits), newest first. Use it to find the project they mean, e.g. 'my Ep. 42 podcast'.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: { query: { type: SchemaType.STRING, description: "Words from the project's title, if they named one." } },
      },
    },
    run: async (ctx, args) => {
      // People don't say a title exactly ("my demo project" for "demo-90s-480p.mp4"):
      // match any meaningful word, and fall back to the latest so the model can ask.
      const words = queryWords(str(args.query, 80));
      const select = { id: true, title: true, status: true, productType: true, createdAt: true, _count: { select: { clips: { where: { status: "ready" as const } } } } };
      const find = (byWords: boolean) =>
        prisma.project.findMany({
          where: { userId: ctx.userId, ...(byWords ? { OR: words.map((w) => ({ title: { contains: w, mode: "insensitive" as const } })) } : {}) },
          orderBy: { createdAt: "desc" },
          take: 8,
          select,
        });
      let projects = words.length ? await find(true) : [];
      const matched = projects.length > 0;
      if (!matched) projects = await find(false);
      return {
        result: {
          ...(words.length && !matched ? { note: "Nothing matched those words; these are the latest projects. Pick the likely one or ask which." } : {}),
          projects: projects.map((p) => ({ id: p.id, title: p.title, kind: p.productType === "editor" ? "edit" : "autoclip", status: p.status, readyClips: p._count.clips, created: p.createdAt.toISOString().slice(0, 10) })),
        },
      };
    },
  },

  find_hooks: {
    level: "read",
    status: "Finding the strongest hooks…",
    declaration: {
      name: "find_hooks",
      description: "The strongest clips of one AutoClip project by virality score, with each clip's opening words. Shows them to the person as a card.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          projectId: { type: SchemaType.STRING, description: "From list_projects." },
          count: { type: SchemaType.INTEGER, description: "How many clips, 1 to 6. Default 4." },
        },
        required: ["projectId"],
      },
    },
    run: async (ctx, args) => {
      const project = await prisma.project.findFirst({ where: { id: str(args.projectId, 64), userId: ctx.userId }, select: { id: true, title: true } });
      if (!project) return { result: { error: "No such project for this person." } };
      const clips = await prisma.clip.findMany({
        where: { projectId: project.id, status: "ready" },
        orderBy: [{ score: { sort: "desc", nulls: "last" } }, { index: "asc" }],
        take: int(args.count, 1, 6, 4),
        select: { id: true, index: true, title: true, score: true, durationSec: true, thumbnailUrl: true, transcriptJson: true, scoreBreakdown: true },
      });
      if (!clips.length) return { result: { project: project.title, clips: [], note: "This project has no finished clips yet." } };
      const card: AssistantCard = {
        type: "hooks",
        projectId: project.id,
        projectTitle: project.title,
        clips: await Promise.all(
          clips.map(async (c) => ({ id: c.id, title: c.title || `Clip ${c.index + 1}`, score: c.score, durationSec: c.durationSec, thumbnailUrl: await resignMediaUrl(c.thumbnailUrl) })),
        ),
      };
      return {
        card,
        result: {
          project: project.title,
          clips: clips.map((c) => ({
            id: c.id,
            title: c.title || `Clip ${c.index + 1}`,
            score: c.score,
            seconds: Math.round(c.durationSec),
            hookScore: (c.scoreBreakdown as { hook?: number } | null)?.hook ?? null,
            opensWith: transcriptText(c.transcriptJson, 18),
          })),
        },
      };
    },
  },

  get_clip: {
    level: "read",
    status: "Reading the clip…",
    declaration: {
      name: "get_clip",
      description: "One clip's title, length and what is said in it. Read it before writing a caption for the clip.",
      parameters: { type: SchemaType.OBJECT, properties: { clipId: { type: SchemaType.STRING } }, required: ["clipId"] },
    },
    run: async (ctx, args) => {
      const clip = await prisma.clip.findFirst({
        where: { id: str(args.clipId, 64), project: { userId: ctx.userId } },
        select: { id: true, index: true, title: true, durationSec: true, transcriptJson: true, project: { select: { title: true } } },
      });
      if (!clip) return { result: { error: "No such clip for this person." } };
      return { result: { id: clip.id, title: clip.title || `Clip ${clip.index + 1}`, project: clip.project.title, seconds: Math.round(clip.durationSec), transcript: transcriptText(clip.transcriptJson, 160) } };
    },
  },
};
