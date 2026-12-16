import { SchemaType } from "@google/generative-ai";
import { prisma } from "@/lib/prisma";
import { str } from "./args";
import type { Tool } from "./types";

// AutoClip for those who can't start it from the chat (the app, and anyone
// actions are switched off for): setting a run up. It starts, and is paid for,
// on the AutoClip screen. Everyone else has ./make-clips.ts.

export const AUTOCLIP_TOOLS: Record<string, Tool> = {
  create_clips: {
    level: "read", // proposes only: nothing is started or charged
    feature: "auto-clip",
    onlyWithoutActions: true,
    status: "Finding the video…",
    declaration: {
      name: "create_clips",
      description:
        "Set up an AutoClip run on a long video from the person's Assets. This does NOT start it: it shows a card, and the run starts (and uses Clip Minutes) only if the person taps Start on the AutoClip screen.",
      parameters: { type: SchemaType.OBJECT, properties: { query: { type: SchemaType.STRING, description: "Words from the video's file name, if they named one." } } },
    },
    run: async (ctx, args) => {
      const query = str(args.query, 80);
      const videos = await prisma.asset.findMany({
        where: { userId: ctx.userId, kind: "video", status: "ready", archivedAt: null, ...(query ? { name: { contains: query, mode: "insensitive" } } : {}) },
        orderBy: { createdAt: "desc" },
        take: 3,
        select: { id: true, name: true, duration: true, thumbnailS3Key: true },
      });
      const v = videos[0];
      if (!v) return { result: { error: query ? `No video in Assets matches "${query}".` : "There are no videos in Assets yet. They can upload one on the AutoClip screen." } };
      const minutes = v.duration ? Math.max(1, Math.ceil(v.duration / 60)) : 0;
      return {
        card: { type: "autoclip", assetId: v.id, name: v.name, durationSec: v.duration, estimatedMinutes: minutes },
        result: { video: v.name, minutes, otherMatches: videos.slice(1).map((x) => x.name), note: "Not started. The person starts it from the card." },
      };
    },
  },
};
