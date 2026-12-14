// Clipiro AI changing things, against a REAL database (PRD S3-8): the claim
// that a double click runs once is a claim about Postgres, which a mocked
// prisma can't make. Skips cleanly when no database is reachable.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ maintenance: false, job: null as { status: string; progress: number } | null, me: "", switches: {} as Record<string, { mode: string }>, deleted: [] as string[] }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => JSON.stringify(h.switches)), set: vi.fn(), del: vi.fn(async () => {}) } }));
vi.mock("@/lib/feature-maintenance", () => ({ isFeatureUnderMaintenance: vi.fn(async () => h.maintenance), featureMaintenanceGate: vi.fn(async () => null) }));
vi.mock("@/lib/auth", () => ({ getUserTier: vi.fn(async () => "pro"), getAuthUser: vi.fn(async () => (h.me ? { userId: h.me } : null)) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (f: unknown) => f }));
vi.mock("@/lib/social/queries", () => ({ loadAccounts: vi.fn() }));
vi.mock("@/lib/mobile/social", () => ({ buildAudience: vi.fn() }));
vi.mock("@/lib/mobile/jobs", () => ({ readJob: vi.fn(async () => h.job) }));
vi.mock("@/lib/asset-zip", () => ({ enqueueAssetZip: vi.fn() }));
vi.mock("@/utils/s3-upload", () => ({ deleteS3Object: vi.fn(async (k: string) => void h.deleted.push(k)), getAssetReadUrl: vi.fn(async () => "u"), getPresignedUrl: vi.fn(async () => "u") }));

const { prisma } = await import("@/lib/prisma");
const { cancelAction, confirmAction, proposeAction, readAction, readActions, undoAction } = await import("./actions");
const { TOOLS } = await import("./tools");
const { isActTool } = await import("./tools/types");
type ActTool = import("./tools/types").ActTool;
type ToolContext = import("./tools/types").ToolContext;

const RUN = randomUUID().slice(0, 8);
let up = true;
let me = "";
let them = "";
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  userId: me, tz: "UTC", now: new Date(), client: "web", isAdmin: false, canAct: true,
  req: new NextRequest("http://localhost/api/assistant/actions/x/confirm", { method: "POST", headers: { cookie: "session=t" } }),
  ...over,
});
const act = (name: string) => {
  const tool = TOOLS[name]!;
  if (!isActTool(tool)) throw new Error(name);
  return tool;
};
/** What the model's tool call leads to, as the person sees it. */
async function ask(name: string, args: Record<string, unknown>, c = ctx()) {
  const out = await proposeAction(c, name, act(name), args);
  return { result: out.result, card: out.card?.type === "action" ? out.card.action : undefined };
}
const got = (a: Awaited<ReturnType<typeof confirmAction>>) => {
  if (!a.ok) throw new Error(`${a.status} ${a.code}`);
  return a.action;
};
const project = (title: string, over: object = {}, userId = me) => prisma.project.create({ data: { userId, title, status: "completed", ...over } });
const clip = (projectId: string, title: string, over: object = {}) => prisma.clip.create({ data: { projectId, index: 0, title, startSec: 0, endSec: 5, durationSec: 5, status: "ready", ...over } });
const asset = (name: string, over: object = {}, userId = me) => prisma.asset.create({ data: { userId, name, s3Key: `t/${RUN}/${name}`, url: "u", mimeType: "video/mp4", kind: "video", size: 1, ...over } });
const here = (fn: () => Promise<void>) => async () => {
  if (up) await fn();
};

beforeAll(async () => {
  try {
    me = (await prisma.user.create({ data: { email: `act-me-${RUN}@test.invalid`, passwordHash: "x" } })).id;
    them = (await prisma.user.create({ data: { email: `act-them-${RUN}@test.invalid`, passwordHash: "x" } })).id;
  } catch (e) {
    up = false;
    // eslint-disable-next-line no-console
    console.warn("assistant actions db suite skipped, no database:", String(e).split("\n")[0]);
  }
}, 60_000);
afterAll(async () => {
  if (up) await prisma.user.deleteMany({ where: { id: { in: [me, them] } } });
});
beforeEach(() => {
  h.maintenance = false;
  h.job = null;
  h.me = me;
  h.deleted = [];
  h.switches = { assistant: { mode: "on" }, web: { mode: "on" }, actions: { mode: "on" } };
});

describe("deleting needs a press", () => {
  it("asking deletes nothing, and the model is told so", here(async () => {
    const p = await project("Keep me");
    const { result, card } = await ask("delete_items", { kind: "projects", ids: [p.id] });
    expect(card).toMatchObject({ status: "pending", danger: true, undoable: false, items: [{ label: "Keep me" }] });
    expect(result.note).toMatch(/NOT done/);
    expect(JSON.stringify(result)).not.toContain(card!.id); // nothing it could repeat back as an approval
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
  }));

  it("ten presses at once run it once", here(async () => {
    const perform = vi.spyOn(act("delete_items"), "perform");
    const p = await project("Once");
    const { card } = await ask("delete_items", { kind: "projects", ids: [p.id] });
    const answers = await Promise.all(Array.from({ length: 10 }, () => confirmAction(ctx(), card!.id)));
    expect(perform).toHaveBeenCalledTimes(1);
    expect(answers.every((a) => a.ok)).toBe(true);
    // And again later: it just shows how it went.
    expect(got(await confirmAction(ctx(), card!.id))).toMatchObject({ status: "done", items: [{ state: "done" }] });
    expect(perform).toHaveBeenCalledTimes(1);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(0);
    perform.mockRestore();
  }));

  it("only the rows left on the card go, and one that can't doesn't stop the rest", here(async () => {
    const p = await project("P");
    const [a, b, c] = [await clip(p.id, "a"), await clip(p.id, "b", { status: "rendering" }), await clip(p.id, "c")];
    const { card } = await ask("delete_items", { kind: "clips", ids: [a.id, b.id, c.id] });
    const done = got(await confirmAction(ctx(), card!.id, [a.id, b.id]));
    expect(done.status).toBe("done");
    expect(done.items.map((i) => [i.label, i.state, i.note])).toEqual([["a", "done", undefined], ["b", "skipped", "busy"]]);
    expect((await prisma.clip.findMany({ where: { projectId: p.id }, orderBy: { title: "asc" } })).map((x) => x.title)).toEqual(["b", "c"]);
    // A press can't add rows the card never showed.
    const { card: second } = await ask("delete_items", { kind: "clips", ids: [c.id] });
    expect(await confirmAction(ctx(), second!.id, [b.id])).toMatchObject({ ok: false, code: "empty" });
  }));

  it("files go the way the Assets page deletes them", here(async () => {
    const a = await asset("gone.mp4");
    const { card } = await ask("delete_items", { kind: "assets", ids: [a.id] });
    expect(got(await confirmAction(ctx(), card!.id)).status).toBe("done");
    expect(await prisma.asset.count({ where: { id: a.id } })).toBe(0);
    expect(h.deleted).toEqual([a.s3Key]);
  }));

  it("not after 15 minutes, not after Cancel, not when something changed since", here(async () => {
    const p = await project("Old name");
    const ids = [p.id];
    const late = (await ask("delete_items", { kind: "projects", ids })).card!;
    await prisma.assistantAction.update({ where: { id: late.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(got(await confirmAction(ctx(), late.id)).status).toBe("expired");

    const dropped = (await ask("delete_items", { kind: "projects", ids })).card!;
    expect(got(await cancelAction(me, dropped.id)).status).toBe("cancelled");
    expect(got(await confirmAction(ctx(), dropped.id)).status).toBe("cancelled");

    const stale = (await ask("delete_items", { kind: "projects", ids })).card!;
    await prisma.project.update({ where: { id: p.id }, data: { title: "New name" } });
    expect(got(await confirmAction(ctx(), stale.id))).toMatchObject({ status: "pending", notice: "changed", items: [{ label: "New name" }] });
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
    // Seen again and pressed again: now it goes.
    expect(got(await confirmAction(ctx(), stale.id)).status).toBe("done");
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(0);
  }));

  it("not once it's already gone, or while actions are switched off", here(async () => {
    const p = await project("Vanishing");
    const card = (await ask("delete_items", { kind: "projects", ids: [p.id] })).card!;
    expect(await confirmAction(ctx({ canAct: false }), card.id)).toMatchObject({ ok: false });
    await prisma.project.delete({ where: { id: p.id } });
    expect(got(await confirmAction(ctx(), card.id))).toMatchObject({ status: "failed", items: [{ note: "gone" }] });
  }));
});

describe("somebody else's", () => {
  it("things can't be touched, by any tool", here(async () => {
    const p = await project("Theirs", { productType: "editor" }, them);
    const c = await clip(p.id, "Their clip");
    const a = await asset("theirs.mp4", {}, them);
    const tries: [string, Record<string, unknown>][] = [
      ["delete_items", { kind: "projects", ids: [p.id] }],
      ["delete_items", { kind: "clips", ids: [c.id] }],
      ["delete_items", { kind: "assets", ids: [a.id] }],
      ["rename_item", { kind: "project", id: p.id, name: "x" }],
      ["rename_item", { kind: "clip", id: c.id, name: "x" }],
      ["duplicate_project", { projectId: p.id }],
      ["set_favourite", { kind: "clips", ids: [c.id] }],
      ["set_favourite", { kind: "assets", ids: [a.id] }],
      ["change_collection", { change: "add", collection: "Mine", clipIds: [c.id] }],
      ...(["move", "tag", "archive", "restore"] as const).map((change): [string, Record<string, unknown>] => ["organise_assets", { change, name: "n", assetIds: [a.id] }]),
    ];
    const before = await prisma.assistantAction.count({ where: { userId: me } });
    for (const [name, args] of tries) {
      const { card, result } = await ask(name, args);
      expect(card, name).toBeUndefined();
      expect(result, name).toHaveProperty("error");
    }
    // Every tool that changes something is in the list above.
    expect(new Set(tries.map(([n]) => n))).toEqual(new Set(Object.entries(TOOLS).filter(([, t]) => isActTool(t)).map(([n]) => n)));
    expect(await prisma.assistantAction.count({ where: { userId: me } })).toBe(before);
    expect(await prisma.project.findUnique({ where: { id: p.id } })).toMatchObject({ title: "Theirs" });
    expect(await prisma.clip.findUnique({ where: { id: c.id } })).toMatchObject({ title: "Their clip", isFavorite: false });
    expect(await prisma.asset.findUnique({ where: { id: a.id } })).toMatchObject({ archivedAt: null, isFavorite: false, folderId: null });
    expect(await prisma.clipCollection.count({ where: { userId: me, name: "Mine" } })).toBe(0);
  }));

  it("card can't be pressed, cancelled, undone or read", here(async () => {
    const p = await project("Mine");
    const pending = (await ask("delete_items", { kind: "projects", ids: [p.id] })).card!;
    const done = (await ask("rename_item", { kind: "project", id: p.id, name: "Mine 2" })).card!;
    const other = ctx({ userId: them });
    for (const a of [await confirmAction(other, pending.id), await cancelAction(them, pending.id), await undoAction(other, done.id), await readAction(them, done.id)]) expect(a).toMatchObject({ ok: false, status: 404 });
    expect((await readActions(them, [pending.id])).size).toBe(0);
    expect(got(await readAction(me, pending.id)).status).toBe("pending");
    expect(await prisma.project.findUnique({ where: { id: p.id } })).toMatchObject({ title: "Mine 2" });
  }));
});

describe("small changes happen at once and can be put back", () => {
  it("a rename, unless they've renamed it again since", here(async () => {
    const p = await project("Before");
    const { card, result } = await ask("rename_item", { kind: "project", id: p.id, name: "After" });
    expect(card).toMatchObject({ status: "done", undoable: true, kind: "renameProject", name: "After" });
    expect(result).toHaveProperty("done");
    const name = async () => (await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).title;
    expect(await name()).toBe("After");
    const undone = await Promise.all([undoAction(ctx(), card!.id), undoAction(ctx(), card!.id)]);
    expect(undone.map((u) => got(u).status)).toEqual(["undone", "undone"]);
    expect(await name()).toBe("Before");

    const again = (await ask("rename_item", { kind: "project", id: p.id, name: "After" })).card!;
    await prisma.project.update({ where: { id: p.id }, data: { title: "My own name" } });
    expect(got(await undoAction(ctx(), again.id))).toMatchObject({ status: "done", undoable: false, notice: "undo_changed" });
    expect(await name()).toBe("My own name");

    const c = await clip(p.id, "Clip", { title: null });
    const clipCard = (await ask("rename_item", { kind: "clip", id: c.id, name: "Named" })).card!;
    expect(got(await undoAction(ctx(), clipCard.id)).status).toBe("undone");
    expect((await prisma.clip.findUniqueOrThrow({ where: { id: c.id } })).title).toBeNull();
  }));

  it("a copy, unless they've worked on it", here(async () => {
    const p = await project("Edit", { productType: "editor" });
    const copies = () => prisma.project.findMany({ where: { userId: me, title: "Edit (copy)" } });
    const first = (await ask("duplicate_project", { projectId: p.id })).card!;
    expect(await copies()).toHaveLength(1);
    expect(first.href).toContain((await copies())[0]!.id);
    expect(got(await undoAction(ctx(), first.id)).status).toBe("undone");
    expect(await copies()).toHaveLength(0);
    const second = (await ask("duplicate_project", { projectId: p.id })).card!;
    await prisma.project.updateMany({ where: { title: "Edit (copy)", userId: me }, data: { editorVersion: 2 } });
    expect(got(await undoAction(ctx(), second.id)).notice).toBe("undo_changed");
    expect(await copies()).toHaveLength(1);
    expect((await ask("duplicate_project", { projectId: (await project("Run")).id })).result.error).toMatch(/Only edits/);
  }));

  it("favourites: only the ones it changed, and a thumbs-down comes back", here(async () => {
    const p = await project("Favs");
    const [a, b] = [await clip(p.id, "already", { isFavorite: true }), await clip(p.id, "disliked", { isDisliked: true })];
    const { card } = await ask("set_favourite", { kind: "clips", ids: [a.id, b.id] });
    expect(card!.items.map((i) => [i.label, i.state, i.note])).toEqual([["already", "skipped", "same"], ["disliked", "done", undefined]]);
    await undoAction(ctx(), card!.id);
    const now = await prisma.clip.findMany({ where: { projectId: p.id }, orderBy: { title: "asc" }, select: { title: true, isFavorite: true, isDisliked: true } });
    expect(now).toEqual([{ title: "already", isFavorite: true, isDisliked: false }, { title: "disliked", isFavorite: false, isDisliked: true }]);
  }));

  it("a collection it made goes again; one they've added to stays", here(async () => {
    const p = await project("Coll");
    const [a, b] = [await clip(p.id, "a"), await clip(p.id, "b")];
    const add = (ids: string[], collection: string) => ask("change_collection", { change: "add", collection, clipIds: ids });
    const first = (await add([a.id], "Best")).card!;
    await undoAction(ctx(), first.id);
    expect(await prisma.clipCollection.count({ where: { userId: me, name: "Best" } })).toBe(0);

    const second = (await add([a.id], "Best")).card!;
    expect((await add([a.id, b.id], "BEST")).card!.items.map((i) => i.state)).toEqual(["skipped", "done"]); // the same collection
    await undoAction(ctx(), second.id);
    const left = await prisma.clipCollection.findFirstOrThrow({ where: { userId: me, name: "Best" }, include: { items: true } });
    expect(left.items.map((i) => i.clipId)).toEqual([b.id]);

    const removed = (await ask("change_collection", { change: "remove", collection: "best", clipIds: [b.id] })).card!;
    expect(await prisma.clipCollectionItem.count({ where: { collectionId: left.id } })).toBe(0);
    await undoAction(ctx(), removed.id);
    expect(await prisma.clipCollectionItem.count({ where: { collectionId: left.id } })).toBe(1);
  }));

  it("folders, tags and the archive", here(async () => {
    const home = await prisma.assetFolder.create({ data: { userId: me, name: "Home" } });
    const [a, b] = [await asset("a.mp4", { folderId: home.id }), await asset("b.mp4")];
    const assetIds = [a.id, b.id];
    const row = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id }, include: { folder: true, tags: { include: { tag: true } } } });

    const moved = (await ask("organise_assets", { change: "move", name: "Guests", assetIds })).card!;
    expect([(await row(a.id)).folder?.name, (await row(b.id)).folder?.name]).toEqual(["Guests", "Guests"]);
    await undoAction(ctx(), moved.id);
    expect([(await row(a.id)).folder?.name, (await row(b.id)).folder]).toEqual(["Home", null]);
    expect(await prisma.assetFolder.count({ where: { userId: me, name: "Guests" } })).toBe(0);

    const tagged = (await ask("organise_assets", { change: "tag", name: "RAW", assetIds })).card!;
    expect((await row(a.id)).tags.map((t) => t.tag.name)).toEqual(["raw"]);
    await undoAction(ctx(), tagged.id);
    expect((await row(a.id)).tags).toEqual([]);
    expect(await prisma.tag.count({ where: { userId: me, name: "raw" } })).toBe(0);

    const archived = (await ask("organise_assets", { change: "archive", assetIds: [b.id] })).card!;
    expect((await row(b.id)).archivedAt).not.toBeNull();
    await undoAction(ctx(), archived.id);
    expect((await row(b.id)).archivedAt).toBeNull();

    // Undoing a restore keeps the old date, so the file isn't kept longer than it would have been.
    const old = new Date("2026-12-01T00:00:00Z");
    await prisma.asset.update({ where: { id: b.id }, data: { archivedAt: old } });
    const restored = (await ask("organise_assets", { change: "restore", assetIds: [b.id] })).card!;
    expect((await row(b.id)).archivedAt).toBeNull();
    await undoAction(ctx(), restored.id);
    expect((await row(b.id)).archivedAt).toEqual(old);
  }));

  it("not after a day, and still when actions have been switched off", here(async () => {
    const p = await project("One");
    const a = (await ask("rename_item", { kind: "project", id: p.id, name: "Two" })).card!;
    await prisma.assistantAction.update({ where: { id: a.id }, data: { finishedAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect(got(await undoAction(ctx(), a.id))).toMatchObject({ status: "done", undoable: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).title).toBe("Two");
    await prisma.assistantAction.update({ where: { id: a.id }, data: { finishedAt: new Date() } });
    expect(got(await undoAction(ctx({ canAct: false }), a.id)).status).toBe("undone");
  }));

  it("refuses more than ten at once", here(async () => {
    const p = await project("Many");
    const ids = await Promise.all(Array.from({ length: 11 }, async (_, i) => (await clip(p.id, `c${i}`)).id));
    expect((await ask("set_favourite", { kind: "clips", ids })).result.error).toMatch(/At most 10/);
    expect(await prisma.clip.count({ where: { projectId: p.id, isFavorite: true } })).toBe(0);
  }));
});

describe("things that cost and things that take a while (from Sprint 4)", () => {
  const paid = (price: () => number, over: Partial<ActTool> = {}) => {
    const perform = vi.fn(async () => ({ items: { x: { state: "done" as const } }, jobId: "run_1" }));
    const tool: ActTool = {
      level: "approve", status: "…", declaration: { name: "start_thing" },
      prepare: async () => ({ payload: { ids: ["x"] } }),
      describe: async () => ({ kind: "startThing", title: "Start", items: [{ id: "x", label: "Video", cost: { minutes: price() } }] }),
      perform, ...over,
    };
    return { tool, perform, tools: { start_thing: tool } };
  };
  const start = async (tool: ActTool) => {
    const out = await proposeAction(ctx(), "start_thing", tool, {});
    if (out.card?.type !== "action") throw new Error("no card");
    return out.card.action;
  };
  const give = async (minutes: number) => prisma.user.update({ where: { id: me }, data: { purchasedMinutes: minutes } });

  it("a price that moved is shown again, not charged", here(async () => {
    await give(100);
    let price = 10;
    const { tool, tools, perform } = paid(() => price);
    const card = await start(tool);
    price = 20;
    expect(got(await confirmAction(ctx(), card.id, undefined, tools))).toMatchObject({ status: "pending", notice: "changed", items: [{ cost: { minutes: 20 } }] });
    expect(perform).not.toHaveBeenCalled();
  }));

  it("not enough for it: says so, and doesn't run", here(async () => {
    await give(5);
    const { tool, tools, perform } = paid(() => 10);
    const card = await start(tool);
    expect(card.short).toEqual({ unit: "minutes", need: 10, have: 5 });
    expect(got(await confirmAction(ctx(), card.id, undefined, tools))).toMatchObject({ status: "pending", short: { need: 10 } });
    expect(perform).not.toHaveBeenCalled();
  }));

  it("is followed from the database until its job ends", here(async () => {
    await give(100);
    const { tool, tools } = paid(() => 10);
    const card = await start(tool);
    h.job = { status: "running", progress: 40 };
    expect(got(await confirmAction(ctx(), card.id, undefined, tools))).toMatchObject({ status: "running" });
    expect(got(await readAction(me, card.id))).toMatchObject({ status: "running", progress: 40 });
    h.job = { status: "done", progress: 100 };
    expect((await readActions(me, [card.id])).get(card.id)).toMatchObject({ status: "done" });
    h.job = null; // and it stays that way
    expect(got(await readAction(me, card.id)).status).toBe("done");
  }));

  it("one cut off by a restart ends, instead of running for ever", here(async () => {
    const { tool } = paid(() => 0);
    const card = await start(tool);
    await prisma.assistantAction.update({ where: { id: card.id }, data: { status: "running", startedAt: new Date(Date.now() - 6 * 60_000) } });
    expect(got(await readAction(me, card.id))).toMatchObject({ status: "failed", items: [{ state: "failed", note: "interrupted" }] });
  }));

  it("a failure is a failure, and can't be pressed again", here(async () => {
    await give(100);
    const perform = vi.fn(async () => { throw new Error("boom"); });
    const { tool, tools } = paid(() => 1, { perform });
    const card = await start(tool);
    expect(got(await confirmAction(ctx(), card.id, undefined, tools))).toMatchObject({ status: "failed", items: [{ state: "failed", note: "error" }] });
    await confirmAction(ctx(), card.id, undefined, tools);
    expect(perform).toHaveBeenCalledTimes(1);
  }));

  it("is held to the feature's maintenance switch at the press too", here(async () => {
    const { tool, tools, perform } = paid(() => 0, { feature: "auto-clip" });
    const card = await start(tool);
    h.maintenance = true;
    expect(await confirmAction(ctx(), card.id, undefined, tools)).toMatchObject({ ok: false, status: 403 });
    expect(perform).not.toHaveBeenCalled();
  }));
});

describe("the endpoints", () => {
  const call = async (route: string, id: string, body?: unknown) => {
    const { POST } = (await import(`@/app/api/assistant/actions/[id]/${route}/route`)) as { POST: (r: NextRequest, c: { params: Promise<{ id: string }> }) => Promise<Response> };
    return POST(new NextRequest(`http://localhost/api/assistant/actions/${id}/${route}`, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id }) });
  };

  it("need a session, and take the person from it alone", here(async () => {
    const p = await project("Endpoint");
    const card = (await ask("delete_items", { kind: "projects", ids: [p.id] })).card!;
    h.me = "";
    expect((await call("confirm", card.id)).status).toBe(401);
    h.me = them;
    expect((await call("confirm", card.id)).status).toBe(404);
    expect((await call("confirm", card.id, { userId: me })).status).toBe(400);
    h.me = me;
    h.switches.actions = { mode: "off" };
    expect((await call("confirm", card.id)).status).toBe(409);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
    h.switches.actions = { mode: "on" };
    const res = await call("confirm", card.id, { items: [p.id] });
    expect([res.status, (await res.json()).action.status]).toEqual([200, "done"]);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(0);
  }));
});
