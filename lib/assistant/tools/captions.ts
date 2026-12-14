import { SchemaType } from "@google/generative-ai";
import { CAPTION_MAX, POST_HASHTAGS_MAX } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";
import { str } from "./args";
import type { Tool } from "./types";

// Words: the model writes them, the tool tidies them and shows them.

export const CAPTION_TOOLS: Record<string, Tool> = {
  show_caption: {
    level: "read",
    status: "Writing the caption…",
    declaration: {
      name: "show_caption",
      description: "Show a caption you wrote as a card the person can copy or post. Write the caption yourself first (read the clip with get_clip).",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          clipId: { type: SchemaType.STRING, description: "The clip it's for, if any." },
          caption: { type: SchemaType.STRING, description: "The caption text, without hashtags." },
          hashtags: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "Up to 8 hashtags." },
        },
        required: ["caption"],
      },
    },
    run: async (ctx, args) => {
      const caption = str(args.caption, CAPTION_MAX);
      if (!caption) return { result: { error: "The caption was empty." } };
      let clipId: string | null = str(args.clipId, 64) || null;
      if (clipId && !(await prisma.clip.findFirst({ where: { id: clipId, project: { userId: ctx.userId } }, select: { id: true } }))) clipId = null;
      // One tag per item: "#Founder Life" becomes #founderlife, not two tags.
      const tags = (Array.isArray(args.hashtags) ? args.hashtags : []).map((t) => `#${String(t).replace(/[^\p{L}\p{N}_]/gu, "").toLowerCase()}`);
      const hashtags = [...new Set(tags)].filter((t) => /^#[\p{L}\p{N}_]{1,60}$/u.test(t)).slice(0, Math.min(8, POST_HASHTAGS_MAX));
      return { card: { type: "caption", clipId, caption, hashtags }, result: { shown: true } };
    },
  },
};
