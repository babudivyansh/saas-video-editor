import { SchemaType } from "@google/generative-ai";
import { auditAssetAction } from "@/lib/asset-audit";
import { FAVORITES_ID, MAX_COLLECTIONS_PER_USER } from "@/lib/clip-collections";
import { invalidateDashboardSummary } from "@/lib/dashboard-summary-cache";
import { duplicateProject } from "@/lib/mobile/projects";
import { prisma } from "@/lib/prisma";
import { str } from "./args";
import type { ActionOutcome, ActionPayload, ActTool, ReadTool } from "./types";

// Small changes that can be put back (PRD Sprint 3, S3-7). Every write is
// scoped to the person, every `describe` drops ids that aren't theirs, and
// every `undo` restores only what still looks the way the action left it, so
// it never overwrites something they changed afterwards.

type Kind = "projects" | "clips" | "assets";
const WEB = ["web"] as const;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const NOUN: Record<Kind, string> = { projects: "project", clips: "clip", assets: "file" };

export const idsOf = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : [v]).map((x) => str(x, 64)).filter(Boolean))];
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | null => (all.includes(v as T) ? (v as T) : null);
const ID_LIST = (what: string) => ({ type: SchemaType.ARRAY as const, items: { type: SchemaType.STRING as const }, description: `${what} ids from another tool, at most 10.` });
const allDone = (ids: string[]): ActionOutcome["items"] => Object.fromEntries(ids.map((id) => [id, { state: "done" as const }]));
/** Ids the write didn't touch because they were already that way, or went missing meanwhile. */
const someDone = (ids: string[], done: string[]): ActionOutcome["items"] => Object.fromEntries(ids.map((id) => [id, done.includes(id) ? { state: "done" as const } : { state: "skipped" as const, note: "same" as const }]));

/** The person's own things among `ids`, named, in the order given. */
export async function ownItems(userId: string, kind: Kind, ids: string[]): Promise<{ id: string; label: string; detail?: string }[]> {
  const rows =
    kind === "projects"
      ? (await prisma.project.findMany({ where: { id: { in: ids }, userId }, select: { id: true, title: true, productType: true, _count: { select: { clips: true } } } })).map((p) => ({
          id: p.id,
          label: p.title,
          detail: p.productType === "editor" ? "Edit" : plural(p._count.clips, "clip"),
        }))
      : kind === "clips"
        ? (await prisma.clip.findMany({ where: { id: { in: ids }, project: { userId } }, select: { id: true, title: true, index: true, project: { select: { title: true } } } })).map((c) => ({ id: c.id, label: c.title || `Clip ${c.index + 1}`, detail: c.project.title }))
        : (await prisma.asset.findMany({ where: { id: { in: ids }, userId }, select: { id: true, name: true, kind: true } })).map((a) => ({ id: a.id, label: a.name, detail: a.kind }));
  return ids.flatMap((id) => rows.find((r) => r.id === id) ?? []);
}

const renameItem: ActTool = {
  level: "undo",
  clients: WEB,
  status: "Renaming…",
  declaration: {
    name: "rename_item",
    description: "Rename one project or one clip. Happens at once; they get an Undo button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        kind: { type: SchemaType.STRING, format: "enum", enum: ["project", "clip"] },
        id: { type: SchemaType.STRING, description: "From another tool." },
        name: { type: SchemaType.STRING, description: "The new name." },
      },
      required: ["kind", "id", "name"],
    },
  },
  prepare: async (_ctx, args) => {
    const kind = oneOf(args.kind, ["project", "clip"] as const);
    const name = str(args.name, 200);
    const ids = idsOf(args.id).slice(0, 1);
    if (!kind || !ids.length) return { error: "Say which project or clip, by its id." };
    return name ? { payload: { ids, kind, name } } : { error: "The new name is missing." };
  },
  describe: async (ctx, p) => ({
    kind: p.kind === "clip" ? "renameClip" : "renameProject",
    title: `Rename ${p.kind} to "${p.name}"`,
    name: p.name as string,
    items: await ownItems(ctx.userId, p.kind === "clip" ? "clips" : "projects", p.ids),
  }),
  perform: async (ctx, p) => {
    const id = p.ids[0]!;
    const name = p.name as string;
    let before: string | null;
    if (p.kind === "clip") {
      const clip = await prisma.clip.findFirst({ where: { id, project: { userId: ctx.userId } }, select: { title: true } });
      if (!clip) return { items: { [id]: { state: "failed", note: "gone" } } };
      before = clip.title;
      await prisma.clip.updateMany({ where: { id, project: { userId: ctx.userId } }, data: { title: name } });
    } else {
      const project = await prisma.project.findFirst({ where: { id, userId: ctx.userId }, select: { title: true } });
      if (!project) return { items: { [id]: { state: "failed", note: "gone" } } };
      before = project.title;
      await prisma.project.updateMany({ where: { id, userId: ctx.userId }, data: { title: name } });
      await invalidateDashboardSummary(ctx.userId);
    }
    return { items: allDone([id]), undo: { kind: p.kind!, id, before, after: name } };
  },
  undo: async (ctx, data) => {
    const u = data as { kind: string; id: string; before: string | null; after: string };
    // Only if it still has the name we gave it.
    if (u.kind === "clip") return (await prisma.clip.updateMany({ where: { id: u.id, title: u.after, project: { userId: ctx.userId } }, data: { title: u.before } })).count;
    const { count } = await prisma.project.updateMany({ where: { id: u.id, title: u.after, userId: ctx.userId }, data: { title: u.before ?? "" } });
    await invalidateDashboardSummary(ctx.userId);
    return count;
  },
};

const duplicate: ActTool = {
  level: "undo",
  clients: WEB,
  status: "Copying the project…",
  declaration: {
    name: "duplicate_project",
    description: "Make a copy of an editor project (kind 'edit', not an AutoClip run). Happens at once; they get an Undo button.",
    parameters: { type: SchemaType.OBJECT, properties: { projectId: { type: SchemaType.STRING, description: "From list_projects." } }, required: ["projectId"] },
  },
  prepare: async (ctx, args) => {
    const ids = idsOf(args.projectId).slice(0, 1);
    const p = ids.length ? await prisma.project.findFirst({ where: { id: ids[0], userId: ctx.userId }, select: { productType: true } }) : null;
    if (!p) return { error: "No such project for this person." };
    return p.productType === "editor" ? { payload: { ids } } : { error: "Only edits can be copied, not AutoClip projects." };
  },
  describe: async (ctx, p) => ({ kind: "duplicateProject", title: "Duplicate project", items: await ownItems(ctx.userId, "projects", p.ids) }),
  perform: async (ctx, p) => {
    const copy = await duplicateProject(ctx.userId, p.ids[0]!);
    if (typeof copy === "string") return { items: { [p.ids[0]!]: { state: "failed", note: "gone" } } };
    return { items: allDone(p.ids), undo: { copyId: copy.projectId }, href: `/dashboard/editor?projectId=${encodeURIComponent(copy.projectId)}` };
  },
  undo: async (ctx, data) => {
    // The copy goes only while nobody has worked on it: the first save bumps
    // editorVersion. It shares its files with the original, so no storage is touched.
    const { count } = await prisma.project.deleteMany({ where: { id: (data as { copyId: string }).copyId, userId: ctx.userId, editorVersion: 1, status: "draft" } });
    await invalidateDashboardSummary(ctx.userId);
    return count;
  },
};

const favourite: ActTool = {
  level: "undo",
  clients: WEB,
  status: "Updating favourites…",
  declaration: {
    name: "set_favourite",
    description: "Add clips or files in Assets to favourites, or take them out. Happens at once; they get an Undo button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: { kind: { type: SchemaType.STRING, format: "enum", enum: ["clips", "assets"] }, ids: ID_LIST("Clip or asset"), on: { type: SchemaType.BOOLEAN, description: "False to take them out. Default true." } },
      required: ["kind", "ids"],
    },
  },
  prepare: async (_ctx, args) => {
    const kind = oneOf(args.kind, ["clips", "assets"] as const);
    const ids = idsOf(args.ids);
    return kind && ids.length ? { payload: { ids, kind, on: args.on !== false } } : { error: "Say which clips or files, by id." };
  },
  describe: async (ctx, p) => {
    const kind = p.kind as "clips" | "assets";
    const items = await ownItems(ctx.userId, kind, p.ids);
    const what = plural(items.length, NOUN[kind]);
    return { kind: `${p.on ? "favourite" : "unfavourite"}${kind === "clips" ? "Clips" : "Assets"}`, title: p.on ? `Add ${what} to favourites` : `Remove ${what} from favourites`, items };
  },
  perform: async (ctx, p) => {
    const on = p.on as boolean;
    // Only the ones this changes, so Undo doesn't touch the others. A clip's
    // heart and thumbs-down are one choice, so the thumbs-down is remembered.
    if (p.kind === "clips") {
      const rows = await prisma.clip.findMany({ where: { id: { in: p.ids }, project: { userId: ctx.userId }, isFavorite: !on }, select: { id: true, isDisliked: true } });
      const ids = rows.map((r) => r.id);
      await prisma.clip.updateMany({ where: { id: { in: ids }, project: { userId: ctx.userId } }, data: { isFavorite: on, ...(on ? { isDisliked: false } : {}) } });
      return { items: someDone(p.ids, ids), undo: ids.length ? { kind: "clips", on, ids, disliked: rows.filter((r) => on && r.isDisliked).map((r) => r.id) } : null };
    }
    const ids = (await prisma.asset.findMany({ where: { id: { in: p.ids }, userId: ctx.userId, isFavorite: !on }, select: { id: true } })).map((r) => r.id);
    await prisma.asset.updateMany({ where: { id: { in: ids }, userId: ctx.userId }, data: { isFavorite: on } });
    if (ids.length) await auditAssetAction(ctx.userId, "bulk_favorite", undefined, { ids, favorite: on, by: "assistant" });
    return { items: someDone(p.ids, ids), undo: ids.length ? { kind: "assets", on, ids, disliked: [] } : null };
  },
  undo: async (ctx, data) => {
    const u = data as { kind: string; on: boolean; ids: string[]; disliked?: string[] };
    if (u.kind === "clips") {
      const { count } = await prisma.clip.updateMany({ where: { id: { in: u.ids }, project: { userId: ctx.userId }, isFavorite: u.on }, data: { isFavorite: !u.on } });
      if (u.disliked?.length) await prisma.clip.updateMany({ where: { id: { in: u.disliked }, project: { userId: ctx.userId }, isFavorite: false }, data: { isDisliked: true } });
      return count;
    }
    return (await prisma.asset.updateMany({ where: { id: { in: u.ids }, userId: ctx.userId, isFavorite: u.on }, data: { isFavorite: !u.on } })).count;
  },
};

const findCollection = (userId: string, name: string) => prisma.clipCollection.findFirst({ where: { userId, name: { equals: name, mode: "insensitive" } }, select: { id: true, name: true } });

const collect: ActTool = {
  level: "undo",
  clients: WEB,
  status: "Updating the collection…",
  declaration: {
    name: "change_collection",
    description: "Add clips to one of the person's collections (made if it doesn't exist) or take them out of it. Happens at once; they get an Undo button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: { change: { type: SchemaType.STRING, format: "enum", enum: ["add", "remove"] }, collection: { type: SchemaType.STRING, description: "The collection's name." }, clipIds: ID_LIST("Clip") },
      required: ["change", "collection", "clipIds"],
    },
  },
  prepare: async (ctx, args) => {
    const change = oneOf(args.change, ["add", "remove"] as const);
    const asked = str(args.collection, 80);
    const ids = idsOf(args.clipIds);
    if (!change || !asked || !ids.length) return { error: "Say which clips, by id, and the collection's name." };
    if (asked.toLowerCase() === FAVORITES_ID || asked.toLowerCase() === "favourites") return { error: "Favourites isn't a collection; use set_favourite." };
    const existing = await findCollection(ctx.userId, asked);
    if (!existing && change === "remove") return { error: `They have no collection called "${asked}".` };
    if (!existing && (await prisma.clipCollection.count({ where: { userId: ctx.userId } })) >= MAX_COLLECTIONS_PER_USER) return { error: "They already have as many collections as they can." };
    return { payload: { ids, change, collection: existing?.name ?? asked } };
  },
  describe: async (ctx, p) => {
    const items = await ownItems(ctx.userId, "clips", p.ids);
    const what = plural(items.length, "clip");
    return { kind: p.change === "add" ? "collectionAdd" : "collectionRemove", title: p.change === "add" ? `Add ${what} to "${p.collection}"` : `Remove ${what} from "${p.collection}"`, name: p.collection as string, items };
  },
  perform: async (ctx, p) => {
    const name = p.collection as string;
    const own = (await ownItems(ctx.userId, "clips", p.ids)).map((c) => c.id);
    const existing = await findCollection(ctx.userId, name);
    if (!existing && p.change === "remove") return { items: {} };
    const collection = existing ?? (await prisma.clipCollection.create({ data: { userId: ctx.userId, name }, select: { id: true, name: true } }));
    const inside = new Set((await prisma.clipCollectionItem.findMany({ where: { collectionId: collection.id, clipId: { in: own } }, select: { clipId: true } })).map((i) => i.clipId));
    const ids = own.filter((id) => inside.has(id) === (p.change === "remove"));
    if (p.change === "add") await prisma.clipCollectionItem.createMany({ data: ids.map((clipId) => ({ collectionId: collection.id, clipId })), skipDuplicates: true });
    else await prisma.clipCollectionItem.deleteMany({ where: { collectionId: collection.id, clipId: { in: ids } } });
    return {
      items: someDone(p.ids, ids),
      undo: ids.length ? { change: p.change!, collectionId: collection.id, ids, created: !existing } : null,
      href: `/dashboard/projects/collections/${encodeURIComponent(collection.id)}`,
    };
  },
  undo: async (ctx, data) => {
    const u = data as { change: string; collectionId: string; ids: string[]; created: boolean };
    const mine = await prisma.clipCollection.findFirst({ where: { id: u.collectionId, userId: ctx.userId }, select: { id: true } });
    if (!mine) return 0;
    if (u.change === "remove") {
      const own = (await ownItems(ctx.userId, "clips", u.ids)).map((c) => c.id);
      return (await prisma.clipCollectionItem.createMany({ data: own.map((clipId) => ({ collectionId: u.collectionId, clipId })), skipDuplicates: true })).count;
    }
    const { count } = await prisma.clipCollectionItem.deleteMany({ where: { collectionId: u.collectionId, clipId: { in: u.ids } } });
    // A collection made for this goes too, unless they've put something else in it.
    if (u.created) await prisma.clipCollection.deleteMany({ where: { id: u.collectionId, userId: ctx.userId, items: { none: {} } } });
    return count;
  },
};

const ASSET_CHANGES = ["move", "tag", "archive", "restore"] as const;
const ASSET_KIND = { move: "moveAssets", tag: "tagAssets", archive: "archiveAssets", restore: "restoreAssets" } as const;

const organiseAssets: ActTool = {
  level: "undo",
  clients: WEB,
  status: "Tidying your files…",
  declaration: {
    name: "organise_assets",
    description:
      "Organise files in Assets: move to a folder (made if it doesn't exist; empty name = out of any folder), add a tag, archive, or restore from the archive. Happens at once; they get an Undo button. Archived files are deleted for good after a while, so archive only what they ask for.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        change: { type: SchemaType.STRING, format: "enum", enum: [...ASSET_CHANGES] },
        assetIds: ID_LIST("Asset"),
        name: { type: SchemaType.STRING, description: "The folder's name for move, the tag for tag." },
      },
      required: ["change", "assetIds"],
    },
  },
  prepare: async (_ctx, args) => {
    const change = oneOf(args.change, ASSET_CHANGES);
    const ids = idsOf(args.assetIds);
    if (!change || !ids.length) return { error: "Say which files, by id, and what to do with them." };
    const name = change === "tag" ? str(args.name, 50).toLowerCase() : change === "move" ? str(args.name, 100) : "";
    return change === "tag" && !name ? { error: "The tag is missing." } : { payload: { ids, change, name } };
  },
  describe: async (ctx, p) => {
    const change = p.change as (typeof ASSET_CHANGES)[number];
    const items = await ownItems(ctx.userId, "assets", p.ids);
    const what = plural(items.length, "file");
    const name = p.name as string;
    const out = change === "move" && !name;
    const title = { move: out ? `Take ${what} out of their folder` : `Move ${what} to "${name}"`, tag: `Tag ${what} "${name}"`, archive: `Archive ${what}`, restore: `Restore ${what}` }[change];
    return { kind: out ? "unfolderAssets" : ASSET_KIND[change], title, ...(name ? { name } : {}), items };
  },
  perform: (ctx, p) => ASSET_PERFORM[p.change as (typeof ASSET_CHANGES)[number]](ctx.userId, p),
  undo: async (ctx, data) => {
    const u = data as AssetUndo;
    const { userId } = ctx;
    if (u.change === "archive") return (await prisma.asset.updateMany({ where: { id: { in: u.ids }, userId, archivedAt: { not: null } }, data: { archivedAt: null } })).count;
    // Back in the archive with the date it had, so it isn't kept longer than it would have been.
    if (u.change === "restore") return sum(u.was.map(async (w) => (await prisma.asset.updateMany({ where: { id: w.id, userId, archivedAt: null }, data: { archivedAt: new Date(w.at) } })).count));
    if (u.change === "tag") {
      const own = (await ownItems(userId, "assets", u.ids)).map((a) => a.id);
      const { count } = await prisma.assetTag.deleteMany({ where: { tagId: u.tagId, assetId: { in: own } } });
      if (u.created) await prisma.tag.deleteMany({ where: { id: u.tagId, userId, assets: { none: {} } } });
      return count;
    }
    const folders = new Set((await prisma.assetFolder.findMany({ where: { userId, id: { in: u.was.flatMap((w) => w.folderId ?? []) } }, select: { id: true } })).map((f) => f.id));
    // A folder that has been deleted since can't be moved back to; the file then belongs to none.
    const count = await sum(
      u.was.map(async (w) => (await prisma.asset.updateMany({ where: { id: w.id, userId, folderId: u.folderId }, data: { folderId: w.folderId && folders.has(w.folderId) ? w.folderId : null } })).count),
    );
    if (u.created && u.folderId) await prisma.assetFolder.deleteMany({ where: { id: u.folderId, userId, assets: { none: {} } } });
    return count;
  },
};

type AssetUndo =
  | { change: "archive"; ids: string[] }
  | { change: "restore"; was: { id: string; at: string }[] }
  | { change: "tag"; ids: string[]; tagId: string; created: boolean }
  | { change: "move"; folderId: string | null; created: boolean; was: { id: string; folderId: string | null }[] };

const sum = async (counts: Promise<number>[]) => (await Promise.all(counts)).reduce((a, b) => a + b, 0);

const ASSET_PERFORM: Record<(typeof ASSET_CHANGES)[number], (userId: string, p: ActionPayload) => Promise<ActionOutcome>> = {
  archive: async (userId, p) => {
    const ids = (await prisma.asset.findMany({ where: { id: { in: p.ids }, userId, archivedAt: null }, select: { id: true } })).map((a) => a.id);
    await prisma.asset.updateMany({ where: { id: { in: ids }, userId }, data: { archivedAt: new Date() } });
    if (ids.length) await auditAssetAction(userId, "bulk_archive", undefined, { ids, by: "assistant" });
    return { items: someDone(p.ids, ids), undo: ids.length ? { change: "archive", ids } : null };
  },
  restore: async (userId, p) => {
    const rows = await prisma.asset.findMany({ where: { id: { in: p.ids }, userId, archivedAt: { not: null } }, select: { id: true, archivedAt: true } });
    const ids = rows.map((a) => a.id);
    await prisma.asset.updateMany({ where: { id: { in: ids }, userId }, data: { archivedAt: null } });
    if (ids.length) await auditAssetAction(userId, "bulk_restore", undefined, { ids, by: "assistant" });
    return { items: someDone(p.ids, ids), undo: ids.length ? { change: "restore", was: rows.map((a) => ({ id: a.id, at: a.archivedAt!.toISOString() })) } : null };
  },
  tag: async (userId, p) => {
    const name = p.name as string;
    const own = (await ownItems(userId, "assets", p.ids)).map((a) => a.id);
    const existing = await prisma.tag.findUnique({ where: { userId_name: { userId, name } }, select: { id: true } });
    const tag = existing ?? (await prisma.tag.create({ data: { userId, name }, select: { id: true } }));
    const has = new Set((await prisma.assetTag.findMany({ where: { tagId: tag.id, assetId: { in: own } }, select: { assetId: true } })).map((t) => t.assetId));
    const ids = own.filter((id) => !has.has(id));
    await prisma.assetTag.createMany({ data: ids.map((assetId) => ({ assetId, tagId: tag.id })), skipDuplicates: true });
    if (ids.length) await auditAssetAction(userId, "bulk_tag", undefined, { ids, tags: [name], by: "assistant" });
    return { items: someDone(p.ids, ids), undo: ids.length ? { change: "tag", ids, tagId: tag.id, created: !existing } : null };
  },
  move: async (userId, p) => {
    const name = p.name as string;
    const existing = name ? await prisma.assetFolder.findFirst({ where: { userId, name: { equals: name, mode: "insensitive" } }, select: { id: true } }) : null;
    const folder = name ? (existing ?? (await prisma.assetFolder.create({ data: { userId, name }, select: { id: true } }))) : null;
    const folderId = folder?.id ?? null;
    const was = (await prisma.asset.findMany({ where: { id: { in: p.ids }, userId }, select: { id: true, folderId: true } })).filter((a) => a.folderId !== folderId);
    const ids = was.map((a) => a.id);
    await prisma.asset.updateMany({ where: { id: { in: ids }, userId }, data: { folderId } });
    if (ids.length) await auditAssetAction(userId, "bulk_move", undefined, { ids, folderId, by: "assistant" });
    return { items: someDone(p.ids, ids), undo: ids.length ? { change: "move", folderId, created: !!folder && !existing, was } : null };
  },
};

const listAssets: ReadTool = {
  level: "read",
  clients: WEB,
  status: "Looking at your files…",
  declaration: {
    name: "list_assets",
    description: "The person's latest files in Assets, with their ids, folder and tags. Use it before organise_assets or delete_items when they don't name the files.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: { kind: { type: SchemaType.STRING, format: "enum", enum: ["video", "image", "audio"] }, archived: { type: SchemaType.BOOLEAN, description: "True for files in the archive." } },
    },
  },
  run: async (ctx, args) => {
    const kind = oneOf(args.kind, ["video", "image", "audio"] as const);
    const rows = await prisma.asset.findMany({
      where: { userId: ctx.userId, archivedAt: args.archived === true ? { not: null } : null, ...(kind ? { kind } : {}) },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, name: true, kind: true, isFavorite: true, createdAt: true, folder: { select: { name: true } }, tags: { select: { tag: { select: { name: true } } } } },
    });
    return {
      result: {
        assets: rows.map((a) => ({ id: a.id, name: a.name, kind: a.kind, added: a.createdAt.toISOString().slice(0, 10), ...(a.folder ? { folder: a.folder.name } : {}), ...(a.tags.length ? { tags: a.tags.map((t) => t.tag.name) } : {}), ...(a.isFavorite ? { favourite: true } : {}) })),
        ...(rows.length === 20 ? { note: "Only the latest 20." } : {}),
      },
    };
  },
};

export const ORGANISE_TOOLS = { list_assets: listAssets, rename_item: renameItem, duplicate_project: duplicate, set_favourite: favourite, change_collection: collect, organise_assets: organiseAssets };
export { NOUN, plural, type Kind };
