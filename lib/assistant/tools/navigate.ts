import { SchemaType } from "@google/generative-ai";
import type { AssistantLink } from "@clipiro/shared";
import { getHelpArticle, HELP_ARTICLES } from "@/app/help/articles";
import { prisma } from "@/lib/prisma";
import { clipHref, projectHref } from "@/lib/project-links";
import { ASSISTANT_PAGES } from "../pages";
import { str } from "./args";
import { queryWords } from "./projects";
import type { Tool } from "./types";

// Getting around: opening a screen, finding something by name, and help.

const PER_KIND = 4;
const PAGE_IDS = Object.keys(ASSISTANT_PAGES);
const ARTICLE_IDS = HELP_ARTICLES.map((a) => a.slug);

export const NAVIGATE_TOOLS: Record<string, Tool> = {
  open_page: {
    level: "read",
    clients: ["web"],
    status: "Finding the page…",
    declaration: {
      name: "open_page",
      description:
        "Show a button that opens a screen. Use it when they want to go somewhere, and whenever they ask for something you can't do yourself (posting, deleting, editing, buying, cancelling, password, account): pick the screen where they can do it.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: { page: { type: SchemaType.STRING, format: "enum", enum: PAGE_IDS, description: "The screen." } },
        required: ["page"],
      },
    },
    run: async (_ctx, args) => {
      const id = str(args.page, 60);
      const page = Object.hasOwn(ASSISTANT_PAGES, id) ? ASSISTANT_PAGES[id] : undefined;
      if (!page) return { result: { error: "No such screen." } };
      return { card: { type: "links", items: [{ kind: "page", ...page }] }, result: { shown: page.label, whatItDoes: page.detail, note: "They see a button. Nothing has been done for them." } };
    },
  },

  search_library: {
    level: "read",
    clients: ["web"],
    status: "Searching…",
    declaration: {
      name: "search_library",
      description: "Search the person's projects, clips and Assets (videos, images and audio) by name, and show what's found as links. For how a project is doing, use list_projects instead.",
      parameters: { type: SchemaType.OBJECT, properties: { query: { type: SchemaType.STRING, description: "Words from the name. Names are usually English: put other languages into English too, e.g. \"शादी\" as \"wedding\"." } }, required: ["query"] },
    },
    run: async (ctx, args) => {
      const query = str(args.query, 80);
      // Filler words ("my video") find nothing useful; if that's all there is, use it as typed.
      const words = queryWords(query);
      const terms = words.length ? words : query ? [query] : [];
      if (!terms.length) return { result: { error: "Nothing to search for." } };
      const named = (field: "title" | "name") => ({ OR: terms.map((w) => ({ [field]: { contains: w, mode: "insensitive" as const } })) });
      const [projects, clips, assets] = await Promise.all([
        prisma.project.findMany({ where: { userId: ctx.userId, ...named("title") }, orderBy: { createdAt: "desc" }, take: PER_KIND, select: { id: true, title: true, productType: true, status: true } }),
        prisma.clip.findMany({ where: { project: { userId: ctx.userId }, status: "ready", ...named("title") }, orderBy: { createdAt: "desc" }, take: PER_KIND, select: { id: true, title: true, projectId: true, project: { select: { title: true } } } }),
        prisma.asset.findMany({ where: { userId: ctx.userId, archivedAt: null, ...named("name") }, orderBy: { createdAt: "desc" }, take: PER_KIND, select: { id: true, name: true, kind: true } }),
      ]);
      const items: AssistantLink[] = [
        ...projects.map((p) => ({ kind: "project" as const, label: p.title, detail: p.productType === "editor" ? "Edit" : "AutoClip project", href: p.productType === "editor" ? `/dashboard/editor?projectId=${encodeURIComponent(p.id)}` : projectHref(p.id) })),
        ...clips.map((c) => ({ kind: "clip" as const, label: c.title ?? "Clip", detail: `Clip from ${c.project.title}`, href: clipHref(c.projectId, c.id) })),
        ...assets.map((a) => ({ kind: "asset" as const, label: a.name, detail: `${a.kind[0]!.toUpperCase()}${a.kind.slice(1)} in Assets`, href: `/dashboard/assets/${encodeURIComponent(a.id)}` })),
      ];
      if (!items.length) {
        // Often the name was said in another language ("शादी" for "Wedding…"): with the latest titles the model can see which was meant.
        const latest = await prisma.project.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, title: true } });
        return { result: { found: 0, latestProjects: latest, note: "Nothing has that name. If one of the latest projects is clearly what they mean, in another language or spelling, use it; otherwise ask." } };
      }
      return {
        card: { type: "links", items },
        result: {
          projects: projects.map((p) => ({ id: p.id, title: p.title, status: p.status })),
          clips: clips.map((c) => ({ id: c.id, title: c.title, project: c.project.title })),
          assets: assets.map((a) => ({ id: a.id, name: a.name, kind: a.kind })),
          note: "Shown to them as links.",
        },
      };
    },
  },

  get_help: {
    level: "read",
    clients: ["web"],
    status: "Reading the help centre…",
    declaration: {
      name: "get_help",
      description: `Read a help article before answering how Clipiro works, what something costs, or what a plan includes. Articles: ${HELP_ARTICLES.map((a) => `${a.slug} (${a.title}: ${a.summary})`).join("; ")}`,
      parameters: { type: SchemaType.OBJECT, properties: { article: { type: SchemaType.STRING, format: "enum", enum: ARTICLE_IDS } }, required: ["article"] },
    },
    run: async (_ctx, args) => {
      const a = getHelpArticle(str(args.article, 80));
      if (!a) return { result: { error: "No such article." } };
      return {
        card: { type: "links", items: [{ kind: "help", label: a.title, detail: a.summary, href: `/help/${a.slug}` }] },
        result: { title: a.title, text: a.paragraphs.map((p) => [p.lead, p.text].filter(Boolean).join(" ")).join("\n") },
      };
    },
  },
};
