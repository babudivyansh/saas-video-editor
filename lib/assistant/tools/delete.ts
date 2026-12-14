import { SchemaType } from "@google/generative-ai";
import { clipDeleteBlocker, deleteClipAndMedia } from "@/lib/clip-delete";
import { deleteProjects } from "@/lib/mobile/projects";
import { prisma } from "@/lib/prisma";
import { callRoute } from "../call-route";
import { idsOf, NOUN, ownItems, plural, type Kind } from "./organise";
import type { ActionOutcome, ActTool } from "./types";

// Deleting for good. The only thing in Clipiro AI that can't be put back, so it
// only ever makes a card: nothing is deleted until the person presses Delete,
// and then each item is deleted the way its own page does it.

const KINDS = ["projects", "clips", "assets"] as const;
/** A project whose worker is still running: deleting it now would break that job and its refund. */
const BUSY = new Set(["queued", "analyzing", "rendering"]);
const CARD = { projects: "deleteProjects", clips: "deleteClips", assets: "deleteAssets" } as const;
const HREF = { projects: "/dashboard/projects", clips: "/dashboard/projects", assets: "/dashboard/assets" } as const;

const deleteItems: ActTool = {
  level: "approve",
  clients: ["web"],
  status: "Checking what would be deleted…",
  declaration: {
    name: "delete_items",
    description:
      "Ask to permanently delete projects (with every clip in them), clips, or files in Assets. This does NOT delete anything: it shows a card, and they're deleted only if the person presses Delete on it. For files, prefer organise_assets archive unless they ask for permanent.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        kind: { type: SchemaType.STRING, format: "enum", enum: [...KINDS] },
        ids: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING }, description: "Ids from another tool, at most 10." },
      },
      required: ["kind", "ids"],
    },
  },
  prepare: async (_ctx, args) => {
    const kind = KINDS.find((k) => k === args.kind);
    const ids = idsOf(args.ids);
    return kind && ids.length ? { payload: { ids, kind } } : { error: "Say which projects, clips or files, by id." };
  },
  describe: async (ctx, p) => {
    const kind = p.kind as Kind;
    const items = await ownItems(ctx.userId, kind, p.ids);
    return { kind: CARD[kind], title: `Delete ${plural(items.length, NOUN[kind])} for good`, items, danger: true, href: HREF[kind] };
  },
  perform: async (ctx, p) => {
    const items: ActionOutcome["items"] = {};
    if (p.kind === "assets") {
      if (!ctx.req) throw new Error("deleting assets needs the person's request");
      // Loaded only now: the route brings the zip and moderation queues with it,
      // and importing them starts their workers.
      const { POST: assetsBulk } = await import("@/app/api/assets/bulk/route");
      const res = await callRoute(assetsBulk, ctx.req, { path: "/api/assets/bulk", body: { action: "permanentDelete", ids: p.ids } });
      if (res.status !== 200) throw new Error(`assets/bulk answered ${res.status}`);
      for (const id of p.ids) items[id] = { state: "done" };
      return { items };
    }
    // One at a time, so one that can't go doesn't stop the others.
    for (const id of p.ids) {
      try {
        items[id] = p.kind === "projects" ? await dropProject(ctx.userId, id) : await dropClip(ctx.userId, id);
      } catch {
        items[id] = { state: "failed", note: "error" };
      }
    }
    return { items };
  },
};

async function dropProject(userId: string, id: string): Promise<ActionOutcome["items"][string]> {
  const p = await prisma.project.findFirst({ where: { id, userId }, select: { status: true } });
  if (!p) return { state: "failed", note: "gone" };
  if (BUSY.has(p.status)) return { state: "skipped", note: "busy" };
  return (await deleteProjects(userId, [id])).deleted ? { state: "done" } : { state: "failed", note: "gone" };
}

async function dropClip(userId: string, id: string): Promise<ActionOutcome["items"][string]> {
  const c = await prisma.clip.findFirst({ where: { id, project: { userId } }, select: { id: true, status: true, videoUrl: true, thumbnailUrl: true } });
  if (!c) return { state: "failed", note: "gone" };
  if (await clipDeleteBlocker(c)) return { state: "skipped", note: "busy" };
  await deleteClipAndMedia(c, userId);
  return { state: "done" };
}

export const DELETE_TOOLS = { delete_items: deleteItems };
