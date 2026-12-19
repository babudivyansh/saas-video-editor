// Clipiro AI in the video editor (PRD Sprint 9), against a REAL database: the
// version check that keeps the chat and an open editor from overwriting each
// other, and "a result lands on the timeline once", are claims about Postgres.
// The editor's AI, captions, translate and render routes are stand-ins that
// charge through the real spendCredits / spendMinutes / chargeCredits, so the
// price cap is real; they start no provider. Skips cleanly with no database.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ sent: [] as { slug: string; sent: Record<string, unknown> }[], charge: 1, tier: "pro", me: "", switches: {} as Record<string, { mode: string }>, words: [] as { word: string; start: number; end: number }[], reply: null as null | { status: number; json: object } }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async () => JSON.stringify(h.switches)), set: vi.fn(), del: vi.fn(async () => {}) } }));
vi.mock("@/lib/feature-maintenance", () => ({ isFeatureUnderMaintenance: vi.fn(async () => false), featureMaintenanceGate: vi.fn(async () => null) }));
vi.mock("@/lib/auth", () => ({ getUserTier: vi.fn(async () => h.tier), getAuthUser: vi.fn(async () => (h.me ? { userId: h.me } : null)) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (f: unknown) => f }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ allowed: true, remaining: 1 })) }));
vi.mock("@/lib/dashboard-summary-cache", () => ({ invalidateDashboardSummary: vi.fn(async () => {}) }));
vi.mock("@/lib/signed-media", () => ({ resignMediaUrl: vi.fn(async (u: string) => `${u}?signed`) }));
vi.mock("@/lib/editor/ai-jobs", () => ({
  loadOwnedAsset: vi.fn(async (_u: string, id: string) => ({ id, name: "a.mp4", s3Key: "k", mimeType: "video/mp4" })),
  probeAssetVideo: vi.fn(async () => ({ w: 720, h: 1280, fps: 30 })),
}));
// The editor's AI routes: charge, answer 202 { jobId } with the Generation id.
const aiRoute = vi.hoisted(() => (slug: string) => ({
  POST: async (req: import("next/server").NextRequest) => {
    const sent = (await req.json()) as Record<string, unknown>;
    h.sent.push({ slug, sent });
    if (h.reply) return Response.json(h.reply.json, { status: h.reply.status });
    const { chargeCredits } = await import("@/lib/credits");
    const charge = await chargeCredits({ userId: h.me, amount: h.charge, toolSlug: slug, idempotencyKey: sent.idempotencyKey as string, log: { generationType: "video" } });
    if (!charge.ok) return Response.json({ error: "insufficient_credits" }, { status: 402 });
    return Response.json({ jobId: charge.generationId }, { status: 202 });
  },
}));
vi.mock("@/app/api/editor/ai/reframe/route", () => aiRoute("reframe"));
vi.mock("@/app/api/editor/ai/upscale/route", () => aiRoute("upscale"));
vi.mock("@/app/api/editor/ai/remove-background/route", () => aiRoute("remove-background"));
vi.mock("@/app/api/editor/ai/dub/route", () => aiRoute("dub"));
vi.mock("@/app/api/editor/ai/broll/route", () => aiRoute("broll"));
vi.mock("@/app/api/editor/captions/route", () => ({
  POST: async (req: import("next/server").NextRequest) => {
    const sent = (await req.json()) as Record<string, unknown>;
    h.sent.push({ slug: "captions", sent });
    const { spendMinutes } = await import("@/lib/minutes");
    const { billableCaptionMinutes } = await import("@/lib/autoclip-pricing");
    const minutes = billableCaptionMinutes(Number(sent.toSec) - Number(sent.fromSec));
    const m = await spendMinutes({ userId: h.me, amount: minutes, reason: "spend:editor-captions" });
    if (!m.ok) return Response.json({ error: "Not enough Clip Minutes", code: "insufficient_minutes" }, { status: 402 });
    return Response.json({ words: h.words, minutesCharged: minutes });
  },
}));
vi.mock("@/app/api/editor/ai/translate-captions/route", () => ({
  POST: async (req: import("next/server").NextRequest) => {
    const sent = (await req.json()) as { targetLang: string; words: { word: string; start: number; end: number }[] };
    h.sent.push({ slug: "translate", sent });
    return Response.json({ words: sent.words.map((w) => ({ ...w, word: `${w.word.toUpperCase()}!` })) });
  },
}));
vi.mock("@/app/api/editor/render/route", () => ({
  POST: async (req: import("next/server").NextRequest) => {
    const sent = (await req.json()) as Record<string, unknown>;
    h.sent.push({ slug: "render", sent });
    if (h.reply) return Response.json(h.reply.json, { status: h.reply.status });
    const { prisma } = await import("@/lib/prisma");
    const { spendCredits } = await import("@/lib/credits");
    const c = await spendCredits({ userId: h.me, amount: h.charge, reason: "spend:editor-render" });
    if (!c.ok) return Response.json({ error: "insufficient_credits" }, { status: 402 });
    await prisma.project.update({ where: { id: String(sent.projectId) }, data: { status: "rendering", progress: 0 } });
    return Response.json({ status: "rendering" });
  },
}));

const { prisma } = await import("@/lib/prisma");
const { confirmAction, proposeAction, readAction, undoAction } = await import("./actions");
const { TOOLS, runTool } = await import("./tools");
const { isActTool } = await import("./tools/types");
const { REFRAME_CREDITS, upscaleCredits } = await import("@/lib/editor/ai-video-pricing");
type ToolContext = import("./tools/types").ToolContext;
type TimelineDoc = import("@/lib/editor/types").TimelineDoc;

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
async function ask(name: string, args: Record<string, unknown>, c = ctx()) {
  const out = await proposeAction(c, name, act(name), args);
  return { result: out.result, card: out.card?.type === "action" ? out.card.action : undefined };
}
const got = (a: Awaited<ReturnType<typeof confirmAction>>) => {
  if (!a.ok) throw new Error(`${a.status} ${a.code}`);
  return a.action;
};
const here = (fn: () => Promise<void>) => async () => {
  if (up) await fn();
};

const video = (id: string, assetId: string, timelineStart: number, duration: number, over: object = {}) => ({ type: "video", id, assetId, srcIn: 2, timelineStart, duration, volume: 1, muted: false, ...over });
const docOf = (assetId: string, over: Partial<TimelineDoc> = {}): TimelineDoc => ({
  version: 1, aspect: "9:16", fps: 30,
  tracks: { video: [video("v1", assetId, 0, 6), video("v2", assetId, 6, 4)], text: [], audio: [], image: [], caption: [], overlay: [] },
  ...over,
} as TimelineDoc);
async function editorProject(title: string, over: Partial<TimelineDoc> = {}, userId = me) {
  const a = await prisma.asset.create({ data: { userId, name: `${title}.mp4`, s3Key: `t/${RUN}/${title}`, url: `https://clipiro-test.s3.amazonaws.com/t/${RUN}/${title}.mp4`, mimeType: "video/mp4", kind: "video", size: 1, duration: 30 } });
  const p = await prisma.project.create({ data: { userId, title, productType: "editor", status: "draft", editorDoc: docOf(a.id, over) as object } });
  return { project: p, asset: a };
}
const docNow = async (id: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id }, select: { editorDoc: true, editorVersion: true } });
  return { doc: p.editorDoc as unknown as TimelineDoc, version: p.editorVersion };
};
const credits = (n: number, minutes = 0) => prisma.user.update({ where: { id: me }, data: { bonusCredits: 0, subscriptionCredits: 0, purchasedCredits: n, bonusMinutes: 0, subscriptionMinutes: 0, purchasedMinutes: minutes } });
const balance = async () => prisma.user.findUniqueOrThrow({ where: { id: me }, select: { purchasedCredits: true, purchasedMinutes: true } });

beforeAll(async () => {
  try {
    me = (await prisma.user.create({ data: { email: `ed-me-${RUN}@test.invalid`, passwordHash: "x" } })).id;
    them = (await prisma.user.create({ data: { email: `ed-them-${RUN}@test.invalid`, passwordHash: "x" } })).id;
  } catch (e) {
    up = false;
    // eslint-disable-next-line no-console
    console.warn("assistant editor db suite skipped, no database:", String(e).split("\n")[0]);
  }
}, 60_000);
afterAll(async () => {
  if (up) await prisma.user.deleteMany({ where: { id: { in: [me, them] } } });
});
beforeEach(() => {
  h.tier = "pro";
  h.me = me;
  h.sent = [];
  h.reply = null;
  h.charge = 1;
  h.switches = { assistant: { mode: "on" }, web: { mode: "on" }, actions: { mode: "on" } };
});

describe("changing the edit (S9-1)", () => {
  it("makes the command bar's changes at once, as one step that Undo takes back", here(async () => {
    const { project } = await editorProject(`Look ${RUN}`);
    const { result, card } = await ask("edit_project", { projectId: project.id, changes: [{ action: "setFilterAll", filter: "cinematic" }, { action: "addTitle", text: "Day one" }, { action: "setAspect", aspect: "1:1" }, { action: "openPanel", panel: "music" }, { action: "nonsense" }] });
    expect(result.note).toMatch(/Undo/);
    expect(card).toMatchObject({ kind: "editProject", status: "done", undoable: true, href: `/dashboard/editor?projectId=${project.id}&panel=music`, items: [{ label: `Look ${RUN}`, facts: [{ key: "filter" }, { key: "title", value: "Day one" }, { key: "shape", value: "1:1" }] }] });
    const after = await docNow(project.id);
    expect(after.version).toBe(2);
    expect(after.doc.aspect).toBe("1:1");
    expect(after.doc.tracks.video.every((c) => c.filter === "cinematic")).toBe(true);
    expect(after.doc.tracks.text.map((t) => t.text)).toEqual(["Day one"]);
    // The doc it replaced is in Version history too.
    expect(await prisma.projectVersion.count({ where: { projectId: project.id } })).toBe(1);

    expect(got(await undoAction(ctx(), card!.id)).status).toBe("undone");
    const back = await docNow(project.id);
    expect(back.doc.aspect).toBe("9:16");
    expect(back.doc.tracks.text).toEqual([]);
    expect(back.doc.tracks.video.some((c) => c.filter)).toBe(false);
  }));

  it("Undo leaves alone an edit saved over it since", here(async () => {
    const { project } = await editorProject(`Since ${RUN}`);
    const { card } = await ask("edit_project", { projectId: project.id, changes: [{ action: "setSpeedAll", speed: 2 }] });
    // The editor saves on top of it.
    const now = await docNow(project.id);
    await prisma.project.update({ where: { id: project.id }, data: { editorVersion: now.version + 1 } });
    const undone = await undoAction(ctx(), card!.id);
    expect(undone.ok ? undone.action.status : undone.code).not.toBe("undone");
    expect((await docNow(project.id)).doc.tracks.video[0]!.speed).toBe(2);
  }));

  it("an editor open on the project can't save over the change unseen", here(async () => {
    const { project } = await editorProject(`Open ${RUN}`);
    await ask("edit_project", { projectId: project.id, changes: [{ action: "fadeInOut", seconds: 1 }] });
    // The editor still holds version 1, and saves.
    const { PATCH } = await import("@/app/api/projects/[id]/route");
    const res = await PATCH(new NextRequest(`http://localhost/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ editorDoc: docOf("x"), expectedVersion: 1 }) }), { params: Promise.resolve({ id: project.id }) });
    expect(res.status).toBe(409);
    expect((await docNow(project.id)).doc.tracks.video[0]!.fadeIn).toBe(1);
  }));

  it("only their own projects, and only changes the editor knows", here(async () => {
    const { project } = await editorProject(`Theirs ${RUN}`, {}, them);
    expect((await ask("edit_project", { projectId: project.id, changes: [{ action: "setFps", fps: 60 }] })).result.error).toMatch(/None of their projects/);
    expect((await ask("edit_project", { changes: [{ action: "openPanel", panel: "captions" }] })).result.error).toMatch(/edit_clip_with_ai/);
    // Work that needs them is a link to the editor, open on that panel.
    const mine = await editorProject(`Panel ${RUN}`);
    expect((await ask("edit_project", { projectId: mine.project.id, changes: [{ action: "openPanel", panel: "silences" }] })).result.error).toMatch(new RegExp(`projectId=${mine.project.id}&panel=silences`));
    const both = await ask("edit_project", { projectId: mine.project.id, changes: [{ action: "fadeInOut", seconds: 1 }, { action: "openPanel", panel: "music" }] });
    expect(both.card).toMatchObject({ status: "done", href: `/dashboard/editor?projectId=${mine.project.id}&panel=music` });
  }));

  it("says what is on the timeline, clip by clip", here(async () => {
    const { project } = await editorProject(`Read ${RUN}`);
    const tool = TOOLS.get_editor_project!;
    if (isActTool(tool)) throw new Error("read tool");
    const out = await runTool(ctx(), tool, { projectId: project.id });
    expect(out.result).toMatchObject({ projectId: project.id, shape: "9:16", length: "0:10", clips: [{ clipNumber: 1, clipId: "v1", seconds: 6 }, { clipNumber: 2, clipId: "v2", from: "0:06" }] });
  }));
});

describe("captions and their translation (S9-2)", () => {
  it("captions the edit for Clip Minutes after the press, then translates them for free with Undo", here(async () => {
    await credits(0, 5);
    const { project } = await editorProject(`Caps ${RUN}`);
    h.words = [{ word: "hello", start: 2100, end: 2500 }, { word: "there", start: 2600, end: 3000 }];
    expect((await ask("translate_captions", { projectId: project.id, language: "Hindi" })).result.error).toMatch(/no captions yet/);
    const { card } = await ask("edit_clip_with_ai", { tool: "captions", projectId: project.id });
    // One source file, used from 2 s to 8 s, padded: 1.5 s to 8.5 s, one minute.
    expect(card).toMatchObject({ kind: "editorCaptions", status: "pending", items: [{ cost: { minutes: 1 } }] });
    expect(h.sent).toEqual([]);
    expect(got(await confirmAction(ctx(), card!.id)).status).toBe("done");
    expect((await balance()).purchasedMinutes).toBe(4);
    expect(h.sent[0]).toMatchObject({ slug: "captions", sent: { fromSec: 1.5, toSec: 8.5 } });
    const captioned = await docNow(project.id);
    // Both clips play that stretch of the file, so each says it, as in the editor.
    expect(captioned.doc.tracks.caption.map((c) => [c.text, c.timelineStart])).toEqual([["hello there", 0.1], ["hello there", 6.1]]);

    const tr = await ask("translate_captions", { projectId: project.id, language: "hindi" });
    expect(tr.card).toMatchObject({ kind: "translateCaptions", status: "done", name: "Hindi", undoable: true });
    expect((await docNow(project.id)).doc.tracks.caption[0]!.text).toBe("HELLO! THERE!");
    expect(got(await undoAction(ctx(), tr.card!.id)).status).toBe("undone");
    expect((await docNow(project.id)).doc.tracks.caption[0]!.text).toBe("hello there");
  }));
});

describe("the editor's AI tools on a clip (S9-2)", () => {
  it("reframes a clip at its price after the press, and puts the camera path on the timeline once", here(async () => {
    await credits(10);
    const { project } = await editorProject(`Reframe ${RUN}`);
    const { card } = await ask("edit_clip_with_ai", { tool: "reframe", projectId: project.id, clipNumber: 2 });
    expect(card).toMatchObject({ kind: "reframeClip", status: "pending", items: [{ label: `Clip 2 · Reframe ${RUN}`, cost: { credits: REFRAME_CREDITS }, facts: [{ key: "shape", value: "9:16" }, { key: "seconds", value: "0:04" }] }] });
    h.charge = REFRAME_CREDITS;
    const started = got(await confirmAction(ctx(), card!.id));
    expect(started.status).toBe("running");
    expect(h.sent[0]).toMatchObject({ slug: "reframe", sent: { assetId: expect.any(String), srcIn: 2, duration: 4, speed: 1, aspect: "9:16" } });
    expect((await balance()).purchasedCredits).toBe(10 - REFRAME_CREDITS);

    const row = await prisma.assistantAction.findUniqueOrThrow({ where: { id: card!.id } });
    expect(got(await readAction(me, card!.id)).status).toBe("running");
    const path = [{ t: 0, x: 0.3, y: 0.5 }, { t: 2, x: 0.6, y: 0.5 }];
    await prisma.generation.update({ where: { id: row.jobId! }, data: { status: "completed", progress: 100, result: { focusKeyframes: path } } });
    // Ten looks at once place it once.
    const looks = await Promise.all(Array.from({ length: 10 }, () => readAction(me, card!.id)));
    expect(looks.some((l) => l.ok && l.action.status === "done")).toBe(true);
    const after = await docNow(project.id);
    expect(after.version).toBe(2);
    expect(after.doc.tracks.video[1]!.focusKeyframes).toEqual(path);
    expect(got(await readAction(me, card!.id)).status).toBe("done");
  }));

  it("upscaling is Pro: it says so on a lower plan, and swaps the clip onto the sharper file", here(async () => {
    await credits(200);
    const { project } = await editorProject(`Sharp ${RUN}`);
    h.tier = "creator";
    expect((await ask("edit_clip_with_ai", { tool: "upscale", projectId: project.id, clipId: "v1" })).result.error).toMatch(/Pro plan/);
    h.tier = "pro";
    const price = upscaleCredits(720, 1280, 6, 30, "1080p");
    const { card } = await ask("edit_clip_with_ai", { tool: "upscale", projectId: project.id, clipId: "v1" });
    expect(card).toMatchObject({ kind: "upscaleClip", items: [{ cost: { credits: price }, facts: [{ key: "quality", value: "1080p" }, { key: "seconds", value: "0:06" }] }] });
    h.charge = price + 5;
    expect(got(await confirmAction(ctx(), card!.id))).toMatchObject({ status: "failed", items: [{ why: expect.stringMatching(/price changed/) }] });
    expect((await balance()).purchasedCredits).toBe(200);

    h.charge = price;
    const again = (await ask("edit_clip_with_ai", { tool: "upscale", projectId: project.id, clipId: "v1" })).card!;
    got(await confirmAction(ctx(), again.id));
    const row = await prisma.assistantAction.findUniqueOrThrow({ where: { id: again.id } });
    const sharp = await prisma.asset.create({ data: { userId: me, name: "sharp.mp4", s3Key: `t/${RUN}/sharp`, url: `https://clipiro-test.s3.amazonaws.com/t/${RUN}/sharp.mp4`, mimeType: "video/mp4", kind: "video", size: 1 } });
    await prisma.generation.update({ where: { id: row.jobId! }, data: { status: "completed", progress: 100, resultAssetId: sharp.id, result: { srcInOffset: 2 } } });
    expect(got(await readAction(me, again.id))).toMatchObject({ status: "done", files: [{ assetId: sharp.id, name: "sharp.mp4", kind: "video" }] });
    expect((await docNow(project.id)).doc.tracks.video[0]).toMatchObject({ assetId: sharp.id, srcIn: 0 });
  }));

  it("a dub goes under the clip with the clip's own sound off; a result for a removed clip stays in Assets", here(async () => {
    await credits(200);
    const { project } = await editorProject(`Dub ${RUN}`);
    const { card } = await ask("edit_clip_with_ai", { tool: "dub", projectId: project.id, clipNumber: 1, language: "Spanish" });
    expect(card).toMatchObject({ kind: "dubEditorClip", name: "Spanish" });
    h.charge = card!.items[0]!.cost!.credits!;
    got(await confirmAction(ctx(), card!.id));
    const row = await prisma.assistantAction.findUniqueOrThrow({ where: { id: card!.id } });
    const voice = await prisma.asset.create({ data: { userId: me, name: "dub.mp3", s3Key: `t/${RUN}/dub`, url: `https://clipiro-test.s3.amazonaws.com/t/${RUN}/dub.mp3`, mimeType: "audio/mpeg", kind: "audio", size: 1 } });
    await prisma.generation.update({ where: { id: row.jobId! }, data: { status: "completed", progress: 100, resultAssetId: voice.id, result: { label: "Spanish" } } });
    expect(got(await readAction(me, card!.id)).status).toBe("done");
    const after = (await docNow(project.id)).doc;
    expect(after.tracks.video[0]!.muted).toBe(true);
    expect(after.tracks.audio).toMatchObject([{ assetId: voice.id, timelineStart: 0, duration: 6, name: "Dub · Spanish" }]);

    // B-roll on a timeline whose clip was cut meanwhile still lands; a swap onto a removed clip doesn't.
    const bg = (await ask("edit_clip_with_ai", { tool: "remove_background", projectId: project.id, clipId: "v2" })).card!;
    h.charge = bg.items[0]!.cost!.credits!;
    got(await confirmAction(ctx(), bg.id));
    const bgRow = await prisma.assistantAction.findUniqueOrThrow({ where: { id: bg.id } });
    const now = await docNow(project.id);
    await prisma.project.update({ where: { id: project.id }, data: { editorDoc: { ...now.doc, tracks: { ...now.doc.tracks, video: now.doc.tracks.video.slice(0, 1) } } as object, editorVersion: now.version + 1 } });
    await prisma.generation.update({ where: { id: bgRow.jobId! }, data: { status: "completed", progress: 100, resultAssetId: voice.id } });
    expect(got(await readAction(me, bg.id))).toMatchObject({ status: "failed", items: [{ why: expect.stringMatching(/in your Assets/) }] });
  }));
});

describe("exporting from the chat (S9-3)", () => {
  it("keeps the 4K plan and length rules, and shows the video when it's ready", here(async () => {
    await credits(10);
    const { project } = await editorProject(`Export ${RUN}`);
    h.tier = "creator";
    expect((await ask("export_project", { projectId: project.id, quality: "4k" })).result.error).toMatch(/Pro and Agency plans.*Offer 1080p/);
    h.tier = "pro";
    const long = await editorProject(`Long ${RUN}`, { tracks: { video: [video("l1", "x", 0, 400)], text: [], audio: [], image: [], caption: [], overlay: [] } as never });
    expect((await ask("export_project", { projectId: long.project.id, quality: "4K" })).result.error).toMatch(/up to 5 minutes/);

    const free = (await ask("export_project", { projectId: project.id })).card!;
    expect(free).toMatchObject({ kind: "exportProject", status: "pending", items: [{ facts: [{ key: "quality", value: "1080p" }, { key: "length", value: "0:10" }, { key: "free", value: "" }] }] });
    const uhd = (await ask("export_project", { projectId: project.id, quality: "4k" })).card!;
    expect(uhd.items[0]!.cost).toEqual({ credits: 3 });
    h.charge = 3;
    expect(got(await confirmAction(ctx(), uhd.id)).status).toBe("running");
    expect(h.sent.at(-1)).toMatchObject({ slug: "render", sent: { projectId: project.id, quality: "4k" } });
    expect((await balance()).purchasedCredits).toBe(7);
    expect((await ask("export_project", { projectId: project.id })).result.error).toMatch(/already exporting/);
    await prisma.project.update({ where: { id: project.id }, data: { status: "completed", progress: 100, videoUrl: "https://clipiro-test.s3.amazonaws.com/renders/x.mp4" } });
    expect(got(await readAction(me, uhd.id))).toMatchObject({ status: "done", files: [{ name: `Export ${RUN}.mp4`, kind: "video" }] });
  }));
});
