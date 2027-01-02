// Clipiro AI changing things, against a REAL database (PRD S3-8): the claim
// that a double click runs once is a claim about Postgres, which a mocked
// prisma can't make. Skips cleanly when no database is reachable.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ sent: [] as { slug: string; sent: Record<string, unknown> }[], charge: 0, minutes: 0, routeReply: null as null | { status: number; json: object }, overrides: {} as Record<string, { creditCost?: number }>, utility: vi.fn(), addCompetitor: vi.fn(async () => ({ ok: true, id: "c" })), enqueue: vi.fn(async () => {}), start: vi.fn(), rerender: vi.fn(), importing: null as null | { afterImport?: () => Promise<string | null>; onFailed?: (w: string) => Promise<void> }, importState: null as object | null, probe: vi.fn(), tier: "pro", maintenance: false, job: null as { status: string; progress: number } | null, me: "", switches: {} as Record<string, { mode: string }>, deleted: [] as string[] }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => JSON.stringify(h.switches)), set: vi.fn(), del: vi.fn(async () => {}) } }));
vi.mock("@/lib/feature-maintenance", () => ({ isFeatureUnderMaintenance: vi.fn(async () => h.maintenance), featureMaintenanceGate: vi.fn(async () => null) }));
vi.mock("@/lib/auth", () => ({ getUserTier: vi.fn(async () => h.tier), getAuthUser: vi.fn(async () => (h.me ? { userId: h.me } : null)), requireSubscriber: vi.fn(async () => (h.me ? { userId: h.me, email: "me@test.invalid" } : null)) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (f: unknown) => f }));
vi.mock("@/lib/mobile/social", async (real) => ({ ...(await real<object>()), buildAudience: vi.fn() }));
vi.mock("@/lib/mobile/jobs", () => ({ readJob: vi.fn(async () => h.job) }));
vi.mock("@/lib/autoclip-start", () => ({ startAutoClipRun: h.start }));
vi.mock("@/lib/autoclip-rerender", () => ({ requestRerender: h.rerender }));
vi.mock("@/lib/url-import-jobs", () => ({ startUrlImport: vi.fn(async (a: typeof h.importing) => { h.importing = a; return true; }), getUrlImportState: vi.fn(async () => h.importState) }));
vi.mock("@/lib/url-import", async () => ({ isAllowedSourceUrl: (await import("@clipiro/shared/sources")).isAllowedSourceUrl, UNSUPPORTED_LINK_MESSAGE: "That link isn't supported.", probeSourceUrl: h.probe }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ allowed: true, remaining: 1 })) }));
vi.mock("@/lib/notify", () => ({ notify: vi.fn() }));
// The AI tool routes (Sprint 7): each charges through the real chargeCredits,
// as the real ones do, but starts no provider. h.charge is what it asks for.
const toolRoute = vi.hoisted(() => (slug: string) => ({
  POST: async (req: import("next/server").NextRequest) => {
    const multipart = (req.headers.get("content-type") ?? "").includes("multipart");
    const sent = multipart ? Object.fromEntries((await req.formData()).entries()) : ((await req.json()) as Record<string, unknown>);
    h.sent.push({ slug, sent });
    if (h.routeReply) return Response.json(h.routeReply.json, { status: h.routeReply.status });
    const { chargeCredits } = await import("@/lib/credits");
    const { getAuthUser } = await import("@/lib/auth");
    const who = await getAuthUser(req);
    const charge = await chargeCredits({ userId: who!.userId, amount: h.charge, toolSlug: slug, idempotencyKey: typeof sent.idempotencyKey === "string" ? sent.idempotencyKey : undefined, log: { generationType: "image", prompt: typeof sent.url === "string" ? sent.url : undefined } });
    if (!charge.ok) return Response.json({ error: `Insufficient credits (need ${h.charge})` }, { status: 402 });
    return Response.json({ jobId: "mem-1", generationId: charge.generationId }, { status: 202 });
  },
}));
vi.mock("@/app/api/tools/image-generator/route", () => toolRoute("image-generator"));
vi.mock("@/app/api/tools/photo-edit/route", () => toolRoute("photo-edit"));
vi.mock("@/app/api/tools/background-remover/route", () => toolRoute("background-remover"));
vi.mock("@/app/api/tools/face-swap/route", () => toolRoute("face-swap"));
vi.mock("@/app/api/tools/voiceover/route", () => toolRoute("voiceover"));
vi.mock("@/app/api/tools/voice-changer/route", () => toolRoute("voice-changer"));
vi.mock("@/app/api/tools/vocal-remover/route", () => toolRoute("vocal-remover"));
vi.mock("@/app/api/tools/enhance-speech/route", () => toolRoute("enhance-speech"));
vi.mock("@/app/api/tools/subtitle-remover/route", () => toolRoute("subtitle-remover"));
vi.mock("@/app/api/tools/cut-and-crop/route", () => toolRoute("cut-and-crop"));
vi.mock("@/app/api/tools/youtube-downloader/route", () => toolRoute("youtube-downloader"));
vi.mock("@/app/api/tools/instagram-downloader/route", () => toolRoute("instagram-downloader"));
vi.mock("@/lib/mobile/utilities", () => ({ startUtility: h.utility }));
vi.mock("@/lib/model-overrides", () => ({ getModelOverrides: vi.fn(async () => h.overrides) }));
vi.mock("@/lib/voices/registry", () => {
  const voices = [{ slug: "brian", label: "Brian", creditMultiplier: 1 }, { slug: "aria", label: "Aria", creditMultiplier: 2 }];
  return { getActiveVoices: vi.fn(async () => voices), resolveToolVoice: vi.fn(async (_u: string, s: string) => voices.find((v) => v.slug === s) ?? null) };
});
vi.mock("@/lib/mobile/voices", () => ({ resolveVoiceRef: vi.fn(async (_u: string, s: string) => `provider-${s}`) }));
// Sprint 8: the dub and Autopilot routes charge through the real spendCredits /
// spendMinutes (so the price cap is real), but start no provider. h.charge and
// h.minutes are what they ask for.
const spendingRoute = vi.hoisted(() => (kind: "dub" | "autopilot" | "revise") => ({
  POST: async (req: import("next/server").NextRequest, rc?: { params: Promise<Record<string, string>> }) => {
    const body = (await req.json()) as Record<string, unknown>;
    h.sent.push({ slug: kind, sent: body });
    if (h.routeReply) return Response.json(h.routeReply.json, { status: h.routeReply.status });
    const { prisma } = await import("@/lib/prisma");
    const { spendCredits } = await import("@/lib/credits");
    const { spendMinutes } = await import("@/lib/minutes");
    const { getAuthUser } = await import("@/lib/auth");
    const userId = (await getAuthUser(req))!.userId;
    if (kind === "autopilot" && h.minutes) {
      const m = await spendMinutes({ userId, amount: h.minutes, reason: "spend:auto-edit" });
      if (!m.ok) return Response.json({ error: "Not enough Clip Minutes", code: "insufficient_minutes" }, { status: 402 });
    }
    const c = await spendCredits({ userId, amount: h.charge, reason: `spend:${kind}` });
    if (!c.ok) return Response.json({ error: "insufficient_credits" }, { status: 402 });
    if (kind === "dub") {
      const { clipId } = await rc!.params;
      const dub = await prisma.clipDub.create({ data: { clipId, targetLang: String(body.targetLang), status: "dubbing", userId } });
      return Response.json({ dub }, { status: 201 });
    }
    if (kind === "revise") {
      await prisma.project.update({ where: { id: String(body.projectId) }, data: { status: "processing", progress: 0 } });
      return Response.json({ projectId: body.projectId, summary: "Calmer" }, { status: 202 });
    }
    const p = await prisma.project.create({ data: { userId, title: "Take", productType: "editor", status: "processing", subtitlesStyle: { autoEdit: { templateId: body.templateId } } } });
    return Response.json({ projectId: p.id }, { status: 202 });
  },
}));
vi.mock("@/app/api/projects/[id]/clips/[clipId]/dub/route", () => spendingRoute("dub"));
vi.mock("@/app/api/auto-edit/route", () => spendingRoute("autopilot"));
vi.mock("@/app/api/auto-edit/revise/route", () => spendingRoute("revise"));
// The Social Tracker caches its answers in Redis; here every call computes them.
vi.mock("@/lib/social/cache", async (real) => ({ ...(await real<object>()), cached: async (_k: string, _t: number, compute: () => Promise<unknown>) => compute(), userVersion: async () => "0" }));
vi.mock("@/lib/social/competitors", async (real) => ({ ...(await real<object>()), competitorTrackingConfigured: () => true, addCompetitor: h.addCompetitor }));
vi.mock("@/lib/social/reports/queue", () => ({ enqueueReport: vi.fn(async () => ({ driver: "in-process" })) }));
vi.mock("@/lib/social/publish-queue", () => ({ enqueuePost: h.enqueue }));
vi.mock("@/lib/quests", () => ({ markQuestComplete: vi.fn(async () => {}) }));
vi.mock("@/lib/dashboard-summary-cache", () => ({ invalidateDashboardSummary: vi.fn(async () => {}) }));
vi.mock("@/lib/asset-zip", () => ({ enqueueAssetZip: vi.fn() }));
vi.mock("@/utils/s3-upload", () => ({ deleteS3Object: vi.fn(async (k: string) => void h.deleted.push(k)), getAssetReadUrl: vi.fn(async () => "u"), getPresignedUrl: vi.fn(async () => "u") }));

const { prisma } = await import("@/lib/prisma");
const { cancelAction, confirmAction, proposeAction, readAction, readActions, undoAction } = await import("./actions");
const { runTool, TOOLS } = await import("./tools");
const { isActTool } = await import("./tools/types");
const { MEDIA_PRICES } = await import("./tools/media");
const { voiceFxCredits, vocalRemoverCredits, voiceoverCredits } = await import("@/lib/audio-pricing");
const { refundCredits, markGenerationStatus } = await import("@/lib/credits");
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
const asset = (name: string, over: object = {}, userId = me) => prisma.asset.create({ data: { userId, name, s3Key: `t/${RUN}/${name}`, url: `https://clipiro-test.s3.amazonaws.com/t/${RUN}/${name}`, mimeType: "video/mp4", kind: "video", size: 1, ...over } });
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
  h.tier = "pro";
  h.importing = h.importState = null;
  // The real one claims the project before it answers.
  h.start.mockReset().mockImplementation(async (_who: string, b: { projectId: string }) => {
    await prisma.project.update({ where: { id: b.projectId }, data: { status: "analyzing" } });
    return { status: 200, body: {} };
  });
  h.rerender.mockReset().mockResolvedValue({ ok: true });
  h.probe.mockReset().mockResolvedValue({ title: "A talk", durationSec: 600, isLive: false });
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
    const done = got(await confirmAction(ctx(), card!.id, { keep: [a.id, b.id] }));
    expect(done.status).toBe("done");
    expect(done.items.map((i) => [i.label, i.state, i.note])).toEqual([["a", "done", undefined], ["b", "skipped", "busy"]]);
    expect((await prisma.clip.findMany({ where: { projectId: p.id }, orderBy: { title: "asc" } })).map((x) => x.title)).toEqual(["b", "c"]);
    // A press can't add rows the card never showed.
    const { card: second } = await ask("delete_items", { kind: "clips", ids: [c.id] });
    expect(await confirmAction(ctx(), second!.id, { keep: [b.id] })).toMatchObject({ ok: false, code: "empty" });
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
    const p = await project("Theirs", { productType: "auto-clip" }, them);
    const c = await clip(p.id, "Their clip");
    const a = await asset("theirs.mp4", { duration: 600 }, them);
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
      ["make_clips", { assetId: a.id }],
      ["change_clips", { clipIds: [c.id], layout: "fit" }],
      ["schedule_posts", { posts: [{ clipId: c.id, platform: "youtube", when: "now" }] }],
      ["change_posts", { postIds: ["nope"], change: "cancel" }],
      ["change_competitors", { change: "remove", competitorIds: ["nope"] }],
      ["share_report", { kind: "link", accountIds: ["nope"] }],
      ["make_image", { prompt: "", model: "nope" }],
      ["edit_image", { action: "remove_background", fileId: a.id }],
      ["swap_face", { faceId: a.id, photoId: a.id }],
      ["make_voiceover", { script: "Hi", voice: "their own voice" }],
      ["edit_audio", { action: "enhance_speech", fileId: a.id }],
      ["remove_subtitles", { fileId: a.id }],
      ["cut_video", { fileId: a.id, to: "0:10" }],
      ["free_tool", { action: "compress_video", fileId: a.id }],
      ["dub_clip", { clipId: c.id, language: "Spanish" }],
      ["change_brand_kit", { logoId: a.id }],
      ["change_preferences", {}],
      ["start_caption_project", { fileId: a.id }],
      ["start_autopilot", { fileId: a.id }],
      ["revise_autopilot", { editId: p.id, change: "calmer" }],
      ["edit_project", { projectId: p.id, changes: [{ action: "setFps", fps: 60 }] }],
      ["translate_captions", { projectId: p.id, language: "Hindi" }],
      ["edit_clip_with_ai", { tool: "reframe", projectId: p.id, clipNumber: 1 }],
      ["export_project", { projectId: p.id }],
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
    expect(got(await confirmAction(ctx(), card.id, {}, tools))).toMatchObject({ status: "pending", notice: "changed", items: [{ cost: { minutes: 20 } }] });
    expect(perform).not.toHaveBeenCalled();
  }));

  it("not enough for it: says so, and doesn't run", here(async () => {
    await give(5);
    const { tool, tools, perform } = paid(() => 10);
    const card = await start(tool);
    expect(card.short).toEqual({ unit: "minutes", need: 10, have: 5 });
    expect(got(await confirmAction(ctx(), card.id, {}, tools))).toMatchObject({ status: "pending", short: { need: 10 } });
    expect(perform).not.toHaveBeenCalled();
  }));

  it("is followed from the database until its job ends", here(async () => {
    await give(100);
    const { tool, tools } = paid(() => 10);
    const card = await start(tool);
    h.job = { status: "running", progress: 40 };
    expect(got(await confirmAction(ctx(), card.id, {}, tools))).toMatchObject({ status: "running" });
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
    expect(got(await confirmAction(ctx(), card.id, {}, tools))).toMatchObject({ status: "failed", items: [{ state: "failed", note: "error" }] });
    await confirmAction(ctx(), card.id, {}, tools);
    expect(perform).toHaveBeenCalledTimes(1);
  }));

  it("is held to the feature's maintenance switch at the press too", here(async () => {
    const { tool, tools, perform } = paid(() => 0, { feature: "auto-clip" });
    const card = await start(tool);
    h.maintenance = true;
    expect(await confirmAction(ctx(), card.id, {}, tools)).toMatchObject({ ok: false, status: 403 });
    expect(perform).not.toHaveBeenCalled();
  }));
});

describe("making clips (Sprint 4)", () => {
  const give = (minutes: number, credits = 0) => prisma.user.update({ where: { id: me }, data: { bonusMinutes: 0, subscriptionMinutes: 0, purchasedMinutes: minutes, bonusCredits: 0, subscriptionCredits: 0, purchasedCredits: credits } });
  const press = async (id: string, o?: Parameters<typeof confirmAction>[2]) => got(await confirmAction(ctx(), id, o));
  const runOf = (a: { href: string | null }) => a.href!.split("/").at(-1)!;

  it("shows the video, the settings and the exact price, and starts nothing", here(async () => {
    await give(100);
    const v = await asset("ep42.mp4", { duration: 3520 });
    const { card } = await ask("make_clips", { assetId: v.id, count: 3, length: "short", layout: "split", captions: "Boardroom", focus: "the funny parts" });
    expect(card).toMatchObject({ kind: "makeClips", status: "pending", danger: false, short: null, items: [{ label: "ep42.mp4", cost: { minutes: 59 } }] });
    expect(card!.items[0]!.facts).toEqual([
      { key: "clips", value: "3" }, { key: "length", value: "<30s" }, { key: "shape", value: "9:16" }, { key: "layout", value: "Split screen" }, { key: "captions", value: "Boardroom" }, { key: "focus", value: "the funny parts" },
    ]);
    expect(h.start).not.toHaveBeenCalled();
    expect(await prisma.project.count({ where: { userId: me, sourceAssetId: v.id } })).toBe(0);
  }));

  it("starts the run that was shown, once, held to that price, and ends with its clips", here(async () => {
    await give(100);
    const v = await asset("ep43.mp4", { duration: 600 });
    const { card } = await ask("make_clips", { assetId: v.id, count: 3 });
    const [first] = await Promise.all([press(card!.id), press(card!.id)]);
    expect(h.start).toHaveBeenCalledTimes(1);
    const [who, body, opts] = h.start.mock.calls[0]!;
    expect(who).toBe(me);
    expect(body).toMatchObject({ clipCount: 3, minDuration: 15, maxDuration: 60, allowCreditOverflow: false });
    expect(opts).toEqual({ quote: { minutes: 10, credits: 0 } });
    const now = got(await readAction(me, card!.id));
    const id = runOf(now);
    expect(id).toBe(body.projectId);
    expect(first).toBeTruthy();

    await prisma.project.update({ where: { id }, data: { status: "analyzing", progress: 50 } });
    const early = got(await readAction(me, card!.id));
    expect(early).toMatchObject({ status: "running", stage: "analyzing" });
    expect(early.items[0]!.state).toBeUndefined();
    await prisma.project.update({ where: { id }, data: { status: "rendering" } });
    const a = await clip(id, "good", { score: 70, status: "rendering", progress: 50 });
    const later = got(await readAction(me, card!.id));
    expect(later.stage).toBe("rendering");
    expect(later.progress!).toBeGreaterThan(early.progress!);
    await clip(id, "best", { score: 95 });
    await prisma.clip.update({ where: { id: a.id }, data: { status: "ready" } });
    await prisma.project.update({ where: { id }, data: { status: "completed" } });
    const end = got(await readAction(me, card!.id));
    expect(end).toMatchObject({ status: "done", items: [{ state: "done" }] });
    expect(end.result!.clips.map((c) => c.title)).toEqual(["best", "good"]);
    // And after a reload.
    expect((await readActions(me, [card!.id])).get(card!.id)!.result!.clips).toHaveLength(2);
  }));

  it("a failed run says why, in its own words", here(async () => {
    await give(100);
    const v = await asset("silent.mp4", { duration: 600 });
    const { card } = await ask("make_clips", { assetId: v.id });
    const id = runOf(await press(card!.id));
    await prisma.project.update({ where: { id }, data: { status: "failed", failureReason: "No speech found." } });
    expect(got(await readAction(me, card!.id))).toMatchObject({ status: "failed", items: [{ state: "failed", why: "No speech found." }] });
  }));

  it("a run that couldn't start leaves no project behind", here(async () => {
    await give(100);
    h.start.mockResolvedValue({ status: 503, body: { error: "Auto Clips are temporarily disabled." } });
    const v = await asset("nostart.mp4", { duration: 600 });
    const { card } = await ask("make_clips", { assetId: v.id });
    expect(await press(card!.id)).toMatchObject({ status: "failed", items: [{ why: "Auto Clips are temporarily disabled." }] });
    expect(await prisma.project.count({ where: { userId: me, title: "nostart.mp4" } })).toBe(0);
  }));

  it("short of minutes: nothing runs until they choose to pay the gap, and never more than it said", here(async () => {
    await give(4, 10);
    const v = await asset("gap.mp4", { duration: 600 });
    const { card } = await ask("make_clips", { assetId: v.id });
    expect(card!.short).toEqual({ unit: "minutes", need: 10, have: 4, gapCredits: 2 });
    expect(got(await readAction(me, card!.id)).short).toEqual(card!.short); // the page was reloaded
    expect(await press(card!.id)).toMatchObject({ status: "pending" });
    // They used some minutes elsewhere since: the gap is bigger than the button said.
    await give(1, 10);
    expect(await press(card!.id, { gapCredits: 2 })).toMatchObject({ status: "pending", short: { gapCredits: 3 } });
    expect(h.start).not.toHaveBeenCalled();
    expect(await press(card!.id, { gapCredits: 3 })).toMatchObject({ status: "running", items: [{ cost: { minutes: 1, credits: 3 } }] });
    expect(h.start.mock.calls[0]![1]).toMatchObject({ allowCreditOverflow: true });
    expect(h.start.mock.calls[0]![2]).toEqual({ quote: { minutes: 10, credits: 3 } });
    // Without the credits for it, only Top up is offered.
    await give(1, 1);
    expect((await ask("make_clips", { assetId: v.id })).card!.short).toEqual({ unit: "minutes", need: 10, have: 1 });
  }));

  it("a link is priced from its length, brought in after the press, then run", here(async () => {
    await give(100);
    const { card } = await ask("make_clips", { link: "https://www.youtube.com/watch?v=abc" });
    expect(card).toMatchObject({ items: [{ label: "A talk", detail: "youtube.com", cost: { minutes: 10 } }] });
    expect(h.importing).toBeNull();
    h.importState = { state: "running", userId: me, startedAt: Date.now() };
    const going = await press(card!.id);
    expect(going).toMatchObject({ status: "running", stage: "importing" });
    expect(h.start).not.toHaveBeenCalled();
    expect(await h.importing!.afterImport!()).toBeNull();
    expect(h.start.mock.calls[0]![2]).toEqual({ quote: { minutes: 10, credits: 0 } });
  }));

  it("a link that can't be brought in fails with the reason, and leaves nothing", here(async () => {
    await give(100);
    const { card } = await ask("make_clips", { link: "https://vimeo.com/1" });
    h.importState = { state: "running", userId: me, startedAt: Date.now() };
    const id = runOf(await press(card!.id));
    h.importState = { state: "failed", userId: me, error: "That video is private." };
    await h.importing!.onFailed!("That video is private.");
    expect(await prisma.project.count({ where: { id } })).toBe(0);
    expect(got(await readAction(me, card!.id))).toMatchObject({ status: "failed", items: [{ why: "That video is private." }] });
  }));

  it("says no before making a card: someone else's video, too long, a bad link, a locked style", here(async () => {
    h.tier = "free";
    const theirs = await asset("theirs2.mp4", { duration: 600 }, them);
    const long = await asset("long.mp4", { duration: 7200 });
    const ok = await asset("fine.mp4", { duration: 600 });
    for (const args of [{ assetId: theirs.id }, { assetId: long.id }, { link: "http://169.254.169.254/latest" }, { link: "https://evil.example/v" }, { assetId: ok.id, captions: "Hype Stack" }]) {
      const { card, result } = await ask("make_clips", args);
      expect(card, JSON.stringify(args)).toBeUndefined();
      expect(result.error).toBeTruthy();
    }
    expect(h.probe).not.toHaveBeenCalled();
  }));
});

describe("changing clips (Sprint 4)", () => {
  const made = async (over: object = {}) => {
    const p = await project("Pod", { productType: "auto-clip" });
    return { p, c: await clip(p.id, "One", { startSec: 100, endSec: 140, durationSec: 40, hasCaptions: true, ...over }) };
  };

  it("renders again only after the press, with exactly what was shown, and follows it", here(async () => {
    const { p, c } = await made();
    const { card } = await ask("change_clips", { clipIds: [c.id], captions: "boardroom", colour: "yellow", layout: "split", cutFromStart: 5 });
    expect(card!.items[0]!.facts).toEqual([{ key: "captions", value: "Boardroom" }, { key: "colour", value: "#FFD60A" }, { key: "layout", value: "Split screen" }, { key: "length", value: "0:40 → 0:35" }]);
    expect(h.rerender).not.toHaveBeenCalled();
    h.rerender.mockImplementation(async () => { await prisma.clip.update({ where: { id: c.id }, data: { status: "queued" } }); return { ok: true }; });
    const going = got(await confirmAction(ctx(), card!.id));
    expect(going).toMatchObject({ status: "running", stage: "rendering" });
    expect(h.rerender).toHaveBeenCalledWith(expect.objectContaining({ userId: me, projectId: p.id, clipId: c.id, patch: expect.objectContaining({ startSec: 105, endSec: 140, subtitleStyleOverride: { templateId: "boardroom", accent: "#FFD60A" }, silenceSettings: { speakerMode: "split" } }) }));
    await prisma.clip.update({ where: { id: c.id }, data: { status: "ready" } });
    expect(got(await readAction(me, card!.id))).toMatchObject({ status: "done", result: { clips: [{ id: c.id }] } });
  }));

  it("says which ones couldn't be, and why", here(async () => {
    const { p, c } = await made();
    const busy = await clip(p.id, "Busy", { status: "rendering" });
    const worn = await clip(p.id, "Worn");
    h.rerender.mockImplementation(async ({ clipId }: { clipId: string }) => (clipId === worn.id ? { ok: false, status: 429, error: "x" } : { ok: true }));
    const { card } = await ask("change_clips", { clipIds: [c.id, busy.id, worn.id], captions: "off" });
    const done = got(await confirmAction(ctx(), card!.id));
    expect(done.items.map((i) => [i.state, i.note])).toEqual([["done", undefined], ["skipped", "busy"], ["skipped", "limit"]]);
    expect(h.rerender.mock.calls[0]![0].patch).toEqual({ captionStyleIndex: -1 });
  }));

  it("a render that failed is not called done", here(async () => {
    const { c } = await made();
    const { card } = await ask("change_clips", { clipIds: [c.id], layout: "fit" });
    h.rerender.mockImplementation(async () => { await prisma.clip.update({ where: { id: c.id }, data: { status: "failed", failureReason: "The source is gone." } }); return { ok: true }; });
    expect(got(await confirmAction(ctx(), card!.id))).toMatchObject({ status: "failed", items: [{ state: "failed", why: "The source is gone." }] });
  }));

  it("won't cut a clip to nothing, and won't touch someone else's", here(async () => {
    const { c } = await made();
    expect((await ask("change_clips", { clipIds: [c.id], cutFromEnd: 38 })).result.error).toMatch(/between 5 and 300/);
    const q = await project("Theirs", { productType: "auto-clip" }, them);
    const t = await clip(q.id, "Theirs");
    expect((await ask("change_clips", { clipIds: [t.id], layout: "fit" })).card).toBeUndefined();
  }));
});

describe("posting (Sprint 5)", () => {
  const paid = (on = true) => prisma.user.update({ where: { id: me }, data: { subscriptionEndsAt: on ? new Date(Date.now() + 30 * 86_400_000) : null } });
  const account = (provider: string, userId = me, over: object = {}) =>
    prisma.socialAccount.create({ data: { userId, provider, providerAccountId: `${provider}-${randomUUID()}`, displayName: `My ${provider}`, accessTokenEnc: "x", ...over } });
  const readyClip = async (userId = me) => clip((await project("Pod", { productType: "auto-clip" }, userId)).id, "Funding truth", { videoUrl: "https://clipiro-test.s3.amazonaws.com/c.mp4", aspectRatio: "9:16", durationSec: 40 });
  const rows = () => prisma.clipPublish.findMany({ where: { userId: me }, orderBy: { scheduledFor: "asc" }, include: { socialAccount: true } });
  beforeEach(async () => {
    if (!up) return;
    h.enqueue.mockClear();
    await prisma.clipPublish.deleteMany({ where: { userId: me } });
    await prisma.socialAccount.deleteMany({ where: { userId: me } });
    await paid();
  });
  afterEach(() => void vi.useRealTimers());

  it("is for paid plans, like the Social Tracker", here(async () => {
    await paid(false);
    await account("youtube");
    const c = await readyClip();
    const { card, result } = await ask("schedule_posts", { posts: [{ clipId: c.id, platform: "youtube", when: "now" }] });
    expect(card).toBeUndefined();
    expect(result.error).toMatch(/paid plans/);
  }));

  it("shows every post and posts nothing until the press; then exactly what was shown", here(async () => {
    // The press checks the card's expiry and the chosen time against the real
    // clock, so the whole test runs at one moment. Only Date: Postgres needs timers.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T06:00:00Z") });
    await account("youtube");
    await account("instagram");
    const c = await readyClip();
    const tz = "Asia/Kolkata";
    const { card } = await ask("schedule_posts", { posts: [
      { clipId: c.id, platform: "youtube", when: "2027-01-08T18:30", title: "Funding", caption: "The money changes who you answer to", hashtags: ["founders", "#startup"], privacy: "unlisted" },
      { clipId: c.id, platform: "instagram", when: "now", caption: "Watch this" },
    ] }, ctx({ tz }));
    expect(card).toMatchObject({ kind: "schedulePosts", status: "pending", items: [{ label: "Funding truth", detail: "YouTube · My youtube" }, { detail: "Instagram · My instagram" }] });
    expect(card!.items[0]!.facts).toEqual([
      { key: "when", value: "2027-01-08T13:00:00.000Z" }, // 6:30 pm in India
      { key: "title", value: "Funding" }, { key: "caption", value: "The money changes who you answer to" }, { key: "hashtags", value: "#founders #startup" }, { key: "privacy", value: "unlisted" },
    ]);
    expect(card!.items[1]!.facts).toContainEqual({ key: "manual", value: "" }); // Meta isn't approved: theirs to post
    expect(await rows()).toHaveLength(0);

    const done = got(await confirmAction(ctx(), card!.id));
    expect(done.status).toBe("done");
    const made = await rows();
    expect(made.map((r) => [r.socialAccount.provider, r.status, r.caption, r.privacy, r.title])).toEqual([
      ["instagram", "awaiting_manual", "Watch this", "public", null],
      ["youtube", "pending", "The money changes who you answer to", "unlisted", "Funding"],
    ]);
    expect(made[1]!.scheduledFor!.toISOString()).toBe("2027-01-08T13:00:00.000Z");
    expect(made[1]!.hashtags).toEqual(["#founders", "#startup"]);
    expect(h.enqueue).not.toHaveBeenCalled(); // nothing for YouTube to send yet
    expect(done.items.map((i) => i.facts?.find((f) => f.key === "status")?.value)).toEqual(["scheduled", "your_turn"]);
    // Pressing again posts nothing more.
    await confirmAction(ctx(), card!.id);
    expect(await rows()).toHaveLength(2);
  }));

  it("posting now to YouTube goes out, and the card follows it", here(async () => {
    await account("youtube");
    const c = await readyClip();
    const { card } = await ask("schedule_posts", { posts: [{ clipId: c.id, platform: "youtube", when: "now" }] });
    expect(got(await confirmAction(ctx(), card!.id))).toMatchObject({ status: "running" });
    expect(h.enqueue).toHaveBeenCalledTimes(1);
    await prisma.clipPublish.updateMany({ where: { userId: me }, data: { status: "linked", permalink: "https://youtu.be/x", publishedAt: new Date() } });
    expect(got(await readAction(me, card!.id))).toMatchObject({ status: "done", items: [{ state: "done", facts: expect.arrayContaining([{ key: "status", value: "posted" }]) }] });
  }));

  it("several at good times land on different days, in their time zone", here(async () => {
    await account("youtube");
    const clips = [await readyClip(), await readyClip(), await readyClip()];
    const { card } = await ask("schedule_posts", { posts: clips.map((c) => ({ clipId: c.id, platform: "youtube", when: "best" })) }, ctx({ tz: "Asia/Kolkata", now: new Date("2027-01-01T06:00:00Z") }));
    expect(card!.items.map((i) => i.facts![0]!.value)).toEqual(["2027-01-02T12:30:00.000Z", "2027-01-03T12:30:00.000Z", "2027-01-04T12:30:00.000Z"]);
  }));

  it("says no before making a card: their accounts and clips only, connected, the daily limit, a real time", here(async () => {
    const mine = await account("youtube");
    const c = await readyClip();
    const theirs = await account("youtube", them);
    const theirClip = await readyClip(them);
    const cases: Record<string, unknown>[] = [
      { clipId: c.id, accountId: theirs.id, when: "now" },
      { clipId: theirClip.id, accountId: mine.id, when: "now" },
      { clipId: c.id, platform: "facebook", when: "now" },
      { clipId: c.id, platform: "youtube", when: "yesterday" },
      { clipId: c.id, platform: "youtube", when: "2020-01-01T10:00" },
    ];
    for (const post of cases) {
      const { card, result } = await ask("schedule_posts", { posts: [post] });
      expect(card?.items ?? [], JSON.stringify(post)).toHaveLength(0);
      if (!card) expect(result.error).toBeTruthy();
    }
    await prisma.socialAccount.update({ where: { id: mine.id }, data: { status: "needs_reauth" } });
    expect((await ask("schedule_posts", { posts: [{ clipId: c.id, platform: "youtube", when: "now" }] })).result.error).toMatch(/reconnect/i);
    await prisma.socialAccount.update({ where: { id: mine.id }, data: { status: "active" } });
    expect((await ask("schedule_posts", { posts: Array.from({ length: 11 }, () => ({ clipId: c.id, platform: "youtube", when: "best" })) })).result.error).toMatch(/at a time|a day/);
  }));

  it("edits, retries and cancels, only what fits, and never a post that has gone out", here(async () => {
    const yt = await account("youtube");
    const c = await readyClip();
    const later = new Date(Date.now() + 3 * 86_400_000);
    const [sched, failed, posted] = await Promise.all([
      prisma.clipPublish.create({ data: { userId: me, clipId: c.id, socialAccountId: yt.id, scheduledFor: later, caption: "old" } }),
      prisma.clipPublish.create({ data: { userId: me, clipId: c.id, socialAccountId: yt.id, scheduledFor: new Date(Date.now() - 86_400_000), status: "failed", failureReason: "x" } }),
      prisma.clipPublish.create({ data: { userId: me, clipId: c.id, socialAccountId: yt.id, scheduledFor: new Date(Date.now() - 86_400_000), status: "linked" } }),
    ]);
    const edit = (await ask("change_posts", { postIds: [sched.id, posted.id], change: "edit", caption: "new words" })).card!;
    expect(edit.items.map((i) => i.id)).toEqual([sched.id]);
    expect((await prisma.clipPublish.findUniqueOrThrow({ where: { id: sched.id } })).caption).toBe("old");
    got(await confirmAction(ctx(), edit.id));
    expect((await prisma.clipPublish.findUniqueOrThrow({ where: { id: sched.id } })).caption).toBe("new words");

    const retry = (await ask("change_posts", { postIds: [failed.id], change: "retry" })).card!;
    got(await confirmAction(ctx(), retry.id));
    expect((await prisma.clipPublish.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe("pending");
    expect(h.enqueue).toHaveBeenCalledWith(failed.id);

    const cancel = (await ask("change_posts", { postIds: [sched.id, posted.id], change: "cancel" })).card!;
    expect(cancel.items.map((i) => i.id)).toEqual([sched.id]);
    got(await confirmAction(ctx(), cancel.id));
    expect(await prisma.clipPublish.count({ where: { id: { in: [sched.id, posted.id] } } })).toBe(1);
  }));
});

describe("analytics (Sprint 6)", () => {
  const DAY = 86_400_000;
  const paid = (on = true) => prisma.user.update({ where: { id: me }, data: { subscriptionEndsAt: on ? new Date(Date.now() + 30 * DAY) : null } });
  const tz = "Asia/Kolkata";
  let yt = "";
  let ig = "";
  beforeAll(async () => {
    if (!up) return;
    await prisma.socialAccount.deleteMany({ where: { userId: me } });
    const make = (provider: string, followers: number, timezone: string | null) =>
      prisma.socialAccount.create({ data: { userId: me, provider, providerAccountId: `${provider}-stats-${RUN}`, displayName: `Stats ${provider}`, accessTokenEnc: "x", followers, timezone, lastSyncedAt: new Date() } });
    yt = (await make("youtube", 12_000, "America/New_York")).id;
    ig = (await make("instagram", 3_000, null)).id;
    // 70 days of numbers, rising: the second 30 days beat the first.
    const today = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
    for (const [accountId, scale] of [[yt, 3], [ig, 1]] as const) {
      await prisma.socialDailyMetric.createMany({
        data: Array.from({ length: 70 }, (_, i) => ({ accountId, date: new Date(today.getTime() - i * DAY), views: (100 + (70 - i) * 5) * scale, likes: 10 * scale + (i % 7), comments: 2 * scale, shares: scale, reach: (90 + (70 - i) * 4) * scale, followersGained: 3 * scale, followers: 1000 * scale + (70 - i) * 3 * scale })),
      });
      await prisma.socialPost.createMany({
        data: Array.from({ length: 8 }, (_, i) => ({ accountId, providerPostId: `${accountId}-${i}`, caption: `Post ${i} on ${accountId === yt ? "yt" : "ig"}`, publishedAt: new Date(Date.now() - (i * 6 + 1) * DAY), views: (i + 1) * 100 * scale, likes: (8 - i) * 10, reach: (i + 1) * 90 * scale })),
      });
    }
  }, 60_000);
  beforeEach(async () => {
    if (up) await paid();
  });

  it("is for paid plans, like the Social Tracker", here(async () => {
    await paid(false);
    expect((await runTool(ctx(), TOOLS.get_stats! as never, {})).result.error).toMatch(/paid plans/);
  }));

  it("gives exactly the Social Tracker page's numbers", here(async () => {
    const { GET } = await import("@/app/api/social/overview/route");
    for (const days of [7, 30, 90]) {
      const page = (await (await GET(new NextRequest(`http://localhost/api/social/overview?range=${days}&tz=${tz}`), { params: Promise.resolve({}) })).json()).data;
      const chat = await runTool(ctx({ tz }), TOOLS.get_stats! as never, { days });
      const all = chat.result.allAccounts as Record<string, { now: number | null; before: number | null; changePct: number | null }>;
      for (const m of ["views", "followers", "followersGained", "engagementRate", "reach", "likes", "comments", "shares"]) {
        const p = page.totals[m];
        const round = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
        expect(all[m], `${m} over ${days} days`).toEqual({ now: round(p.current), before: round(p.previous), changePct: round(p.deltaPct) });
      }
      // The card's tiles are the page's numbers too, unrounded.
      if (chat.card?.type !== "stats") throw new Error("no card");
      for (const tile of chat.card.tiles) expect([tile.value, tile.deltaPct]).toEqual([page.totals[tile.metric].current, page.totals[tile.metric].deltaPct]);
      // Each account on its own, for comparing them.
      expect((chat.result.eachAccount as { account: string }[]).map((a) => a.account).sort()).toEqual(["Instagram · Stats instagram", "YouTube · Stats youtube"]);
    }
  }));

  it("explains a change only from real posts, and says when there's too little data", here(async () => {
    const chat = await runTool(ctx({ tz }), TOOLS.get_stats! as never, { days: 30, platform: "youtube" });
    expect((chat.result.topPostsThisPeriod as { views: number }[]).map((p) => p.views)).toEqual([1500, 1200, 900]);
    expect(chat.result.posts).toEqual({ thisPeriod: 5, periodBefore: 3 });
    // The test data has only some of what YouTube reports, and the tool says so.
    expect(chat.result.notEnoughData).toMatch(/gaps/);
    await prisma.socialAccount.update({ where: { id: ig }, data: { lastSyncedAt: null } });
    expect((await runTool(ctx({ tz }), TOOLS.get_stats! as never, {})).result.notEnoughData).toMatch(/first sync/);
    await prisma.socialAccount.update({ where: { id: ig }, data: { lastSyncedAt: new Date() } });
  }));

  it("ranks posts the way the Social Tracker does, from their accounts only", here(async () => {
    const out = await runTool(ctx({ tz }), TOOLS.top_posts! as never, { days: 30, count: 3 });
    expect((out.result.posts as { views: number }[]).map((p) => p.views)).toEqual([1500, 1200, 900]);
    const byRate = await runTool(ctx({ tz }), TOOLS.top_posts! as never, { days: 30, by: "engagement", count: 1, platform: "instagram" });
    expect((byRate.result.posts as { title: string }[])[0]!.title).toBe("Post 0 on ig");
    const theirs = await runTool(ctx({ tz }), TOOLS.get_stats! as never, { accountIds: [yt] }, );
    expect(theirs.result.error).toBeUndefined();
    expect((await runTool(ctx({ userId: them, tz }), TOOLS.get_stats! as never, { accountIds: [yt] })).result.error).toBeTruthy();
  }));

  it("tracks a competitor, and makes a share link, only after the press", here(async () => {
    h.addCompetitor.mockClear();
    const add = (await ask("change_competitors", { change: "add", platform: "youtube", handle: "@rival" })).card!;
    expect(add).toMatchObject({ kind: "trackCompetitor", items: [{ label: "@rival" }] });
    expect(h.addCompetitor).not.toHaveBeenCalled();
    got(await confirmAction(ctx(), add.id));
    expect(h.addCompetitor).toHaveBeenCalledWith(me, "youtube", "rival");

    const link = (await ask("share_report", { kind: "link", expiresInDays: 3 })).card!;
    expect(await prisma.socialReportLink.count({ where: { userId: me } })).toBe(0);
    const done = got(await confirmAction(ctx(), link.id));
    expect(done).toMatchObject({ status: "done", kind: "shareLink" });
    expect(done.href).toMatch(/^\/report\/social\/[\w-]+\.[\w-]+\.[\w-]+$/);
    const row = await prisma.socialReportLink.findFirstOrThrow({ where: { userId: me } });
    expect(row.accountIds.sort()).toEqual([ig, yt].sort());
    expect(Math.round((row.expiresAt.getTime() - Date.now()) / DAY)).toBe(3);

    const pdf = (await ask("share_report", { kind: "pdf", period: "weekly", platform: "youtube" })).card!;
    expect(got(await confirmAction(ctx(), pdf.id))).toMatchObject({ status: "running" });
    const run = await prisma.socialReportRun.findFirstOrThrow({ where: { userId: me } });
    expect(run.format).toBe("pdf");
    await prisma.socialReportRun.update({ where: { id: run.id }, data: { status: "done" } });
    expect(got(await readAction(me, pdf.id)).status).toBe("done");
  }));
});

describe("the AI and free tools (Sprint 7)", () => {
  const credits = (n: number) => prisma.user.update({ where: { id: me }, data: { bonusCredits: 0, subscriptionCredits: 0, purchasedCredits: n } });
  const balance = async () => (await prisma.user.findUniqueOrThrow({ where: { id: me }, select: { purchasedCredits: true } })).purchasedCredits;
  const image = (name: string, over: object = {}, userId = me) => asset(name, { kind: "image", mimeType: "image/png", status: "ready", ...over }, userId);
  const audio = (name: string, duration: number) => asset(name, { kind: "audio", mimeType: "audio/mpeg", status: "ready", duration });
  const genOf = async (cardId: string) => (await prisma.assistantAction.findUniqueOrThrow({ where: { id: cardId } })).jobId!.split("|")[0]!;

  beforeEach(() => {
    h.sent = [];
    h.routeReply = null;
    h.overrides = {};
    h.utility.mockReset();
    // A file read from Assets for a route that takes an upload.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
  });
  afterAll(() => vi.unstubAllGlobals());

  it("shows what the tool will charge, and runs nothing before the press", here(async () => {
    await credits(50);
    const { card, result } = await ask("make_image", { prompt: "A tiger on a cricket pitch", shape: "16:9", count: 2 });
    const price = await MEDIA_PRICES.imagePrice("gemini-flash-2.0", 2);
    expect(price).toBe(4);
    expect(card).toMatchObject({ kind: "makeImage", status: "pending", items: [{ label: "A tiger on a cricket pitch", cost: { credits: price }, facts: [{ key: "model", value: "Gemini 2.5 Flash Image" }, { key: "shape", value: "16:9" }, { key: "images", value: "2" }] }] });
    expect(result.note).toMatch(/NOT done/);
    expect(h.sent).toEqual([]);
    expect(await balance()).toBe(50);
    // An admin's new price for the model is the price on the card.
    h.overrides = { "gemini-flash-2.0": { creditCost: 3 } };
    expect((await ask("make_image", { prompt: "Again" })).card!.items[0]!.cost).toEqual({ credits: 3 });
  }));

  it("runs the tool's own route once, with what was shown, at that price, and ends with the file", here(async () => {
    await credits(50);
    const card = (await ask("make_image", { prompt: "A tiger", count: 2 })).card!;
    h.charge = 4;
    const presses = await Promise.all([1, 2, 3].map(() => confirmAction(ctx(), card.id)));
    expect(presses.every((p) => p.ok)).toBe(true);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ slug: "image-generator", sent: { prompt: "A tiger", model: "gemini-flash-2.0", ratio: "1:1", variations: 2 } });
    expect(await balance()).toBe(46);
    const gen = await genOf(card.id);
    expect(got(await readAction(me, card.id))).toMatchObject({ status: "running" });
    await prisma.generation.update({ where: { id: gen }, data: { progress: 60 } });
    expect(got(await readAction(me, card.id))).toMatchObject({ status: "running", progress: 60 });
    const made = await image(`tiger-${RUN}.png`);
    await prisma.generation.update({ where: { id: gen }, data: { status: "completed", resultAssetId: made.id } });
    const done = got(await readAction(me, card.id));
    expect(done).toMatchObject({ status: "done", files: [{ assetId: made.id, name: made.name, kind: "image" }] });
    const file = done.files![0]!;
    if (file.url) expect(file.download).toMatch(/^\/api\/media\/download\?src=/);
  }));

  it("can never charge more than the card: a route asking for more is stopped before it takes anything", here(async () => {
    await credits(50);
    const card = (await ask("make_image", { prompt: "A tiger" })).card!;
    h.charge = 3; // the card said 2
    const out = got(await confirmAction(ctx(), card.id));
    expect(out).toMatchObject({ status: "failed", items: [{ state: "failed", why: expect.stringMatching(/price changed.*nothing was charged/i) }] });
    expect(await balance()).toBe(50);
  }));

  it("a job that fails says so in plain words, and the credits come back", here(async () => {
    await credits(50);
    const photo = await image(`me-${RUN}.png`);
    const card = (await ask("edit_image", { action: "remove_background", fileId: photo.id })).card!;
    expect(card).toMatchObject({ kind: "removeBackground", items: [{ id: photo.id, cost: { credits: 1 } }] });
    h.charge = 1;
    expect(got(await confirmAction(ctx(), card.id)).status).toBe("running");
    expect(h.sent[0]).toMatchObject({ slug: "background-remover", sent: { file: expect.any(File) } });
    expect(await balance()).toBe(49);
    const gen = await genOf(card.id);
    await refundCredits({ userId: me, amount: 1, generationId: gen });
    await markGenerationStatus(gen, "failed", "No person found in the photo");
    expect(got(await readAction(me, card.id))).toMatchObject({ status: "failed", items: [{ state: "failed", why: "No person found in the photo. Your credits were refunded." }] });
    expect(await balance()).toBe(50);
    // A provider's raw error isn't shown.
    const again = (await ask("edit_image", { action: "remove_background", fileId: photo.id })).card!;
    await confirmAction(ctx(), again.id);
    await markGenerationStatus(await genOf(again.id), "failed", "TypeError: fetch failed at https://fal.run/x");
    expect(got(await readAction(me, again.id)).items[0]!.why).toBe("This didn't work. Your credits were refunded.");
  }));

  it("not enough credits: says so, and runs nothing", here(async () => {
    await credits(1);
    const card = (await ask("make_image", { prompt: "A tiger", count: 3 })).card!;
    expect(card.short).toEqual({ unit: "credits", need: 6, have: 1 });
    expect(got(await confirmAction(ctx(), card.id))).toMatchObject({ status: "pending", short: { need: 6 } });
    expect(h.sent).toEqual([]);
  }));

  it("the route's own refusal is passed on: plan, safety, limits", here(async () => {
    await credits(50);
    const card = (await ask("make_image", { prompt: "Something it won't make" })).card!;
    h.routeReply = { status: 422, json: { error: "We can't make sexual or nude images. Try a different prompt.", code: "policy_blocked" } };
    expect(got(await confirmAction(ctx(), card.id))).toMatchObject({ status: "failed", items: [{ why: "We can't make sexual or nude images. Try a different prompt." }] });
    expect(await balance()).toBe(50);
  }));

  it("Face Swap and Subtitle Remover are on Pro and up, as on their pages", here(async () => {
    h.tier = "creator";
    const face = await image(`face-${RUN}.png`);
    const photo = await image(`photo-${RUN}.png`);
    const video = await asset(`subs-${RUN}.mp4`, { status: "ready", duration: 30 });
    expect((await ask("swap_face", { faceId: face.id, photoId: photo.id })).result.error).toMatch(/Pro plan/);
    expect((await ask("remove_subtitles", { fileId: video.id })).result.error).toMatch(/Pro plan/);
  }));

  it("Face Swap runs only with the consent box ticked, and tells the route so", here(async () => {
    await credits(50);
    const face = await image(`face2-${RUN}.png`);
    const photo = await image(`photo2-${RUN}.png`);
    const card = (await ask("swap_face", { faceId: face.id, photoId: photo.id })).card!;
    expect(card).toMatchObject({ kind: "swapFace", consent: true, items: [{ id: photo.id, cost: { credits: MEDIA_PRICES.FACE_SWAP_CREDITS }, facts: [{ key: "face", value: face.name }] }] });
    expect(await confirmAction(ctx(), card.id)).toMatchObject({ ok: false, status: 400, code: "consent" });
    expect(h.sent).toEqual([]);
    h.charge = 2;
    expect(got(await confirmAction(ctx(), card.id, { consent: true })).status).toBe("running");
    expect(h.sent[0]).toMatchObject({ slug: "face-swap", sent: { consent: "1", characterImage: expect.any(File), targetImage: expect.any(File) } });
  }));

  it("sound is priced by its length and the voice's rate, like the routes; too long is refused first", here(async () => {
    const minute = await audio(`talk-${RUN}.mp3`, 61);
    const enhance = (await ask("edit_audio", { action: "enhance_speech", fileId: minute.id })).card!;
    expect(enhance).toMatchObject({ kind: "enhanceSpeech", items: [{ cost: { credits: voiceFxCredits(61) }, facts: [{ key: "seconds", value: "1:01" }] }] });
    expect(voiceFxCredits(61)).toBe(9);
    expect((await ask("edit_audio", { action: "remove_vocals", fileId: minute.id })).card!.items[0]!.cost).toEqual({ credits: vocalRemoverCredits(61) });
    expect((await ask("edit_audio", { action: "change_voice", fileId: minute.id, voice: "Aria" })).card!.items[0]).toMatchObject({ cost: { credits: 18 }, facts: [{ key: "seconds" }, { key: "voice", value: "Aria" }] });
    const long = await audio(`long-${RUN}.mp3`, 200);
    expect((await ask("edit_audio", { action: "enhance_speech", fileId: long.id })).result.error).toMatch(/up to 1:30/);
    const script = "x".repeat(600);
    expect((await ask("make_voiceover", { script, quality: "studio" })).card!.items[0]).toMatchObject({ cost: { credits: voiceoverCredits(600, "studio") }, facts: [{ key: "script" }, { key: "voice", value: "Brian" }, { key: "quality", value: "studio" }] });
    expect((await ask("make_voiceover", { script: "Hello", voice: "Nobody" })).result.error).toMatch(/no voice by that name/);
  }));

  it("the free tools cost nothing, and a download comes back as a file to save", here(async () => {
    const video = await asset(`big-${RUN}.mp4`, { status: "ready", duration: 90 });
    const card = (await ask("free_tool", { action: "compress_video", fileId: video.id, quality: "low" })).card!;
    expect(card).toMatchObject({ kind: "compressVideo", items: [{ cost: { credits: 0 }, facts: [{ key: "quality", value: "low" }, { key: "freeTool" }] }] });
    expect(card.short).toBeNull();
    const gen = await prisma.generation.create({ data: { userId: me, toolSlug: "video-compressor", generationType: "utility", creditsCost: 0, status: "pending" } });
    h.utility.mockResolvedValue(Response.json({ jobId: gen.id }, { status: 202 }));
    expect(got(await confirmAction(ctx(), card.id)).status).toBe("running");
    expect(h.utility).toHaveBeenCalledWith(expect.anything(), me, expect.objectContaining({ tool: "video-compressor", assetId: video.id, quality: "low" }));

    const dl = (await ask("free_tool", { action: "download_video", link: "https://youtu.be/dQw4w9WgXcQ", quality: "audio" })).card!;
    expect(dl).toMatchObject({ kind: "downloadVideo", items: [{ detail: "youtube.com", facts: [{ key: "format", value: "MP3" }, { key: "freeTool" }] }] });
    h.charge = 0;
    expect(got(await confirmAction(ctx(), dl.id)).status).toBe("running");
    expect(h.sent[0]).toMatchObject({ slug: "youtube-downloader", sent: { quality: "audio" } });
    await prisma.generation.update({ where: { id: await genOf(dl.id) }, data: { status: "completed" } });
    expect(got(await readAction(me, dl.id)).files).toEqual([expect.objectContaining({ assetId: null, download: "/api/tools/youtube-downloader?jobId=mem-1&download=1" })]);
    expect((await ask("free_tool", { action: "download_video", link: "https://example.com/v" })).result.error).toMatch(/YouTube or Instagram/);
  }));

  it("cuts only a part that exists, and won't make a card that changes nothing", here(async () => {
    const video = await asset(`cut-${RUN}.mp4`, { status: "ready", duration: 90 });
    expect((await ask("cut_video", { fileId: video.id, from: "0:10", to: "0:40", shape: "9:16" })).card!.items[0]!.facts).toEqual([{ key: "seconds", value: "0:10–0:40" }, { key: "shape", value: "9:16" }, { key: "freeTool", value: "" }]); // a paid plan's free renders
    expect((await ask("cut_video", { fileId: video.id, from: "2:00" })).result.error).toMatch(/only 1:30 long/);
    expect((await ask("cut_video", { fileId: video.id })).result.error).toMatch(/wouldn't change anything/);
  }));
});

describe("languages, brand and settings (Sprint 8)", () => {
  const credits = (n: number, minutes = 0) => prisma.user.update({ where: { id: me }, data: { bonusCredits: 0, subscriptionCredits: 0, purchasedCredits: n, bonusMinutes: 0, subscriptionMinutes: 0, purchasedMinutes: minutes } });
  const balance = async () => prisma.user.findUniqueOrThrow({ where: { id: me }, select: { purchasedCredits: true, purchasedMinutes: true } });

  beforeEach(async () => {
    h.sent = [];
    h.routeReply = null;
    h.minutes = 0;
    if (up) {
      await prisma.brandKit.deleteMany({ where: { userId: me } });
      await prisma.notificationPreference.deleteMany({ where: { userId: me } });
      await prisma.user.update({ where: { id: me }, data: { preferredLanguage: "en" } });
    }
  });

  it("dubs a clip on Pro, at its per-minute price, only after the press, never for more", here(async () => {
    await credits(100);
    const p = await project(`Dub ${RUN}`, { productType: "auto-clip" });
    const c = await clip(p.id, "Funding truth", { durationSec: 75, videoUrl: "https://clipiro-test.s3.amazonaws.com/c.mp4" });
    h.tier = "creator";
    expect((await ask("dub_clip", { clipId: c.id, language: "Spanish" })).result.error).toMatch(/Pro plan/);
    h.tier = "pro";
    const { computeDubCost } = await import("@/lib/autoclip-pricing");
    const { getAutoClipPricing } = await import("@/lib/autoclip-pricing-config");
    const price = computeDubCost(75, (await getAutoClipPricing()).dubPerMinute);
    const card = (await ask("dub_clip", { clipId: c.id, language: "español" })).card!;
    expect(card).toMatchObject({ kind: "dubClip", name: "Spanish", items: [{ id: c.id, cost: { credits: price }, facts: [{ key: "language", value: "Spanish" }, { key: "seconds", value: "1:15" }] }] });
    expect(h.sent).toEqual([]);
    h.charge = price + 1;
    expect(got(await confirmAction(ctx(), card.id))).toMatchObject({ status: "failed", items: [{ why: expect.stringMatching(/price changed/) }] });
    expect((await balance()).purchasedCredits).toBe(100);
    const again = (await ask("dub_clip", { clipId: c.id, language: "Spanish" })).card!;
    h.charge = price;
    expect(got(await confirmAction(ctx(), again.id)).status).toBe("running");
    expect((await balance()).purchasedCredits).toBe(100 - price);
    expect((await ask("dub_clip", { clipId: c.id, language: "Spanish" })).result.error).toMatch(/already being made/);
    const dub = await prisma.clipDub.findFirstOrThrow({ where: { clipId: c.id } });
    await prisma.clipDub.update({ where: { id: dub.id }, data: { status: "ready", videoUrl: "https://clipiro-test.s3.amazonaws.com/dub.mp4" } });
    expect(got(await readAction(me, again.id))).toMatchObject({ status: "done", files: [{ assetId: null, kind: "video", name: "Funding truth (Spanish).mp4" }] });
    expect((await ask("dub_clip", { clipId: c.id, language: "Klingon" })).result.error).toMatch(/doesn't have that language/);
  }));

  it("changes the brand kit at once; Undo puts back what it changed, not what changed since", here(async () => {
    const made = (await ask("change_brand_kit", { textColour: "yellow", font: "anton" })).card!;
    expect(made).toMatchObject({ kind: "changeBrandKit", status: "done", undoable: true, items: [{ facts: [{ key: "font", value: "Anton" }, { key: "textColour", value: "#ffd60a" }] }] });
    const kit = await prisma.brandKit.findFirstOrThrow({ where: { userId: me } });
    expect(kit.fontName).toBe("Anton");
    // A kit it made goes again.
    expect(got(await undoAction(ctx(), made.id)).status).toBe("undone");
    expect(await prisma.brandKit.count({ where: { userId: me } })).toBe(0);

    await ask("change_brand_kit", { name: "Mine", font: "Poppins", highlight: "#20d68a" });
    const change = (await ask("change_brand_kit", { highlight: "red", fontSize: 80 })).card!;
    expect((await prisma.brandKit.findFirstOrThrow({ where: { userId: me } })).fontSize).toBe(80);
    // They change the size again themselves; Undo leaves that, and puts the colour back.
    await prisma.brandKit.updateMany({ where: { userId: me }, data: { fontSize: 96 } });
    expect(got(await undoAction(ctx(), change.id)).status).toBe("undone");
    const back = await prisma.brandKit.findFirstOrThrow({ where: { userId: me } });
    expect([back.fontSize, (await import("@/lib/ass-color")).assToHex(back.highlightColor!).toLowerCase()]).toEqual([96, "#20d68a"]);
    expect((await ask("change_brand_kit", { textColour: "sort of bluish" })).result.error).toMatch(/#RRGGBB/);
  }));

  it("changes the language and emails at once, with Undo", here(async () => {
    const card = (await ask("change_preferences", { language: "Hindi", emailsOff: ["newsletter", "weeklySummary"] })).card!;
    expect(card).toMatchObject({ kind: "changeLanguage", status: "done", items: [{ facts: [{ key: "language", value: "हिन्दी" }, { key: "emailOff", value: "newsletter" }, { key: "emailOff", value: "weeklySummary" }] }] });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: me } })).preferredLanguage).toBe("hi");
    expect(await prisma.notificationPreference.findUniqueOrThrow({ where: { userId: me } })).toMatchObject({ newsletter: false, weeklySummary: false, productUpdates: true });
    // They set Tamil themselves since: Undo leaves the language, and turns the emails back on.
    await prisma.user.update({ where: { id: me }, data: { preferredLanguage: "ta" } });
    expect(got(await undoAction(ctx(), card.id)).status).toBe("undone");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: me } })).preferredLanguage).toBe("ta");
    expect(await prisma.notificationPreference.findUniqueOrThrow({ where: { userId: me } })).toMatchObject({ newsletter: true, weeklySummary: true });
    expect((await ask("change_preferences", { language: "Klingon" })).result.error).toMatch(/isn't in that language/);
  }));

  it("starts a Caption Studio project from their video, free; Undo removes it unless they've worked on it", here(async () => {
    const v = await asset(`talk-${RUN}.mp4`, { status: "ready", duration: 45, width: 1080, height: 1920 });
    const card = (await ask("start_caption_project", { fileId: v.id, shape: "1:1" })).card!;
    expect(card).toMatchObject({ kind: "startCaptionProject", status: "done", undoable: true, href: expect.stringMatching(/^\/dashboard\/captions\/.+\?step=edit$/), items: [{ facts: [{ key: "shape", value: "1:1" }, { key: "freeTool" }] }] });
    const id = card.href!.split("/")[3]!.split("?")[0]!;
    expect(await prisma.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ userId: me, productType: "captions", sourceAssetId: v.id });
    expect(got(await undoAction(ctx(), card.id)).status).toBe("undone");
    expect(await prisma.project.findUnique({ where: { id } })).toBeNull();
    const kept = (await ask("start_caption_project", { fileId: v.id })).card!;
    const keptId = kept.href!.split("/")[3]!.split("?")[0]!;
    await prisma.project.update({ where: { id: keptId }, data: { title: "Worked on" } });
    expect(got(await undoAction(ctx(), kept.id))).toMatchObject({ status: "done", notice: "undo_changed" });
  }));

  it("Autopilot: admins only until launch, priced in minutes and credits, held to both", here(async () => {
    const { findTool } = await import("./tools");
    expect(findTool({ client: "web", canAct: true, isAdmin: false }, "start_autopilot")).toBeUndefined();
    expect(findTool({ client: "web", canAct: true, isAdmin: true }, "start_autopilot")).toBeDefined();
    await credits(50, 20);
    const take = await asset(`take-${RUN}.mp4`, { status: "ready", duration: 95 });
    const card = (await ask("start_autopilot", { fileId: take.id, style: "velocity", notes: "keep it punchy" }, ctx({ isAdmin: true }))).card!;
    const { AUTOPILOT_PRICE } = await import("./tools/studio");
    const price = await AUTOPILOT_PRICE(me, 95, "velocity");
    expect(price.minutes).toBe(2);
    expect(card).toMatchObject({ kind: "startAutopilot", items: [{ cost: price, facts: [{ key: "style" }, { key: "seconds", value: "1:35" }, { key: "focus", value: "keep it punchy" }] }] });
    h.minutes = price.minutes + 1;
    h.charge = price.credits;
    expect(got(await confirmAction(ctx({ isAdmin: true }), card.id))).toMatchObject({ status: "failed", items: [{ why: expect.stringMatching(/price changed/) }] });
    expect(await balance()).toEqual({ purchasedCredits: 50, purchasedMinutes: 20 });
    const again = (await ask("start_autopilot", { fileId: take.id, style: "velocity" }, ctx({ isAdmin: true }))).card!;
    h.minutes = price.minutes;
    expect(got(await confirmAction(ctx({ isAdmin: true }), again.id)).status).toBe("running");
    expect(await balance()).toEqual({ purchasedCredits: 50 - price.credits, purchasedMinutes: 20 - price.minutes });
    const editId = (await prisma.assistantAction.findUniqueOrThrow({ where: { id: again.id } })).jobId!;
    await prisma.project.update({ where: { id: editId }, data: { status: "completed", progress: 100, videoUrl: "https://clipiro-test.s3.amazonaws.com/edit.mp4" } });
    expect(got(await readAction(me, again.id))).toMatchObject({ status: "done", files: [{ kind: "video" }] });

    const revise = (await ask("revise_autopilot", { change: "calmer pace" }, ctx({ isAdmin: true }))).card!;
    expect(revise).toMatchObject({ kind: "reviseAutopilot", items: [{ id: editId, cost: { credits: 2 } }] });
    h.charge = 2;
    expect(got(await confirmAction(ctx({ isAdmin: true }), revise.id)).status).toBe("running");
    expect(h.sent.at(-1)).toMatchObject({ slug: "revise", sent: { projectId: editId, message: "calmer pace" } });
    const long = await asset(`long-${RUN}.mp4`, { status: "ready", duration: 600 });
    expect((await ask("start_autopilot", { fileId: long.id }, ctx({ isAdmin: true }))).result.error).toMatch(/up to 3 minutes/);
  }));
});

describe("what an empty chat offers", () => {
  it("follows the account", here(async () => {
    const { suggestionsFor } = await import("./suggestions");
    const fresh = await prisma.user.create({ data: { email: `act-new-${RUN}@test.invalid`, passwordHash: "x" } });
    try {
      expect(await suggestionsFor(fresh.id, true)).toEqual(["upload", "link", "how", "time"]);
      expect(await suggestionsFor(fresh.id, false)).toEqual(["how", "time", "balance"]);
      await asset("first.mp4", {}, fresh.id);
      expect((await suggestionsFor(fresh.id, true))[0]).toBe("shorts");
      const p = await project("Run", { productType: "auto-clip", status: "failed" }, fresh.id);
      expect(await suggestionsFor(fresh.id, true)).toContain("failed");
      await clip(p.id, "ready one");
      expect(await suggestionsFor(fresh.id, true)).toEqual(["failed", "hooks", "caption", "time"]);
    } finally {
      await prisma.user.delete({ where: { id: fresh.id } });
    }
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
