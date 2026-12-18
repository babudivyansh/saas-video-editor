import { randomUUID } from "crypto";
import { SchemaType } from "@google/generative-ai";
import type { NextRequest } from "next/server";
import { BALANCE_MODES, COMPRESS_QUALITIES, COMPRESS_RESOLUTIONS, imageRatioSchema, MP3_QUALITIES, type AssistantActionItem, type AssistantActionView } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { voiceFxCredits, vocalRemoverCredits, voiceoverCredits, withVoiceMultiplier } from "@/lib/audio-pricing";
import { checkModelAccess } from "@/lib/credits";
import { DEFAULT_IMAGE_MODEL_ID, IMAGE_MODELS, getImageModel } from "@/lib/models/imageModels";
import { quote } from "@/lib/photo-edit/pricing";
import { PLAN_NAME } from "@/lib/plans/tiers";
import { prisma } from "@/lib/prisma";
import { STALE_TOOL_JOB_MINUTES } from "@/lib/reconcile-tool-jobs";
import { quoteLocalRenderCredits } from "@/lib/render-pricing";
import { resignMediaUrl } from "@/lib/signed-media";
import { SUBTITLE_REMOVER_MAX_SEC, subtitleRemoverCredits } from "@/lib/subtitle-remover-pricing";
import { int, str } from "./args";
import type { ActionOutcome, ActTool, Followed, Tool, ToolContext } from "./types";

// Every tool in the Tools hub, from the chat (PRD Sprint 7). Each one:
//
//   prepare   finds the file(s) and reads the settings; nothing is charged
//   describe  the card: what will be made, and the exact price, worked out
//             with the same function the tool's own route charges with
//   perform   runs the tool's own web route (lib/assistant/call-route.ts), so
//             its plan limits, safety checks, charge and refund all apply.
//             The route runs under a cap of the card's price
//             (lib/credit-cap.ts): it can't take a credit more than was shown.
//   follow    reads the job's Generation row, so a reload or restart loses nothing
//   files     the result, once it's done: it is in Assets too
//
// The route modules are imported only when a tool runs: several start
// background sweeps or queues when they load.

type Kind = "image" | "audio" | "video";
type Ready = Awaited<ReturnType<ActTool["prepare"]>>;
type Fact = NonNullable<AssistantActionItem["facts"]>[number];

const ROW = "new";
const failed = (id: string, why?: string): ActionOutcome => ({ items: { [id]: { state: "failed", note: "error", ...(why ? { why } : {}) } } });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const short = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneOf = <T extends string>(v: unknown, all: readonly T[], otherwise: T): T => (all.includes(v as T) ? (v as T) : otherwise);

// ── Files ────────────────────────────────────────────────────────────────────

const ASSET = { id: true, name: true, kind: true, duration: true, s3Key: true, mimeType: true, size: true } as const;
type Asset = { id: string; name: string; kind: string; duration: number | null; s3Key: string; mimeType: string; size: bigint };
const NOUN: Record<string, string> = { image: "an image", audio: "an audio file", video: "a video", "audio,video": "an audio or video file" };

/**
 * One of their files: by id, by the words they used for it, or else the
 * newest of the right kind (with a note so the model checks it's the one).
 */
async function findFile(ctx: ToolContext, args: Record<string, unknown>, kinds: Kind[], key = "file"): Promise<{ asset: Asset; note?: string } | { error: string }> {
  const id = str(args[`${key}Id`], 64);
  const words = str(args[key], 80);
  const rows = await prisma.asset.findMany({
    where: { userId: ctx.userId, archivedAt: null, status: "ready", kind: { in: kinds }, ...(id ? { id } : words ? { name: { contains: words, mode: "insensitive" } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: ASSET,
  });
  const asset = rows[0];
  const noun = NOUN[kinds.join(",")] ?? "a file";
  if (!asset) {
    return { error: id || words ? `No ${kinds.join(" or ")} in their Assets matches that. Look with list_assets, or ask which one.` : `There's no ${kinds.join(" or ")} in their Assets yet. This needs ${noun}: they can add one with the paperclip button next to the message box.` };
  }
  return { asset, ...(id || words ? {} : { note: `This is their newest ${asset.kind}. If they named or described a different one, call again with its name in ${key}.` }) };
}

const loadFile = (userId: string, id: string, kinds: Kind[]) =>
  prisma.asset.findFirst({ where: { id, userId, archivedAt: null, status: "ready", kind: { in: kinds } }, select: ASSET });

/** Far above the tools' own limits, which their routes enforce; this only stops a huge file being read into memory first. */
const MAX_INPUT_BYTES = 200 * 1024 * 1024;

/** A file from their Assets, for a tool route that takes an upload. */
async function asUpload(a: Asset): Promise<File | string> {
  if (Number(a.size) > MAX_INPUT_BYTES) return "That file is too big for this tool. Open the tool's page and use a shorter one.";
  const { getPresignedUrl } = await import("@/utils/s3-upload");
  const { FETCH_TIMEOUT } = await import("@/lib/fetch-timeout");
  const res = await fetch(await getPresignedUrl(a.s3Key), { signal: AbortSignal.timeout(FETCH_TIMEOUT.transfer) });
  if (!res.ok) return "Couldn't read that file. Try again.";
  return new File([await res.arrayBuffer()], a.name, { type: a.mimeType });
}

// ── Running a tool's route ───────────────────────────────────────────────────

type Handler = (req: NextRequest) => Promise<Response>;

/**
 * Runs the route with the person's own session, capped at what they agreed
 * to pay. A started job is followed by its Generation row; `extra` is kept
 * beside its id for what the result needs later (a download's own job id).
 */
async function start(ctx: ToolContext, row: string, approved: number, route: () => Promise<{ handler: Handler; path: string }>, send: { body?: unknown; form?: FormData }, extra?: string): Promise<ActionOutcome> {
  if (!ctx.req) return failed(row);
  const { callRoute } = await import("../call-route");
  const { handler, path } = await route();
  const r = await callRoute(handler, ctx.req, { path, ...send, maxCredits: approved });
  if (r.overCap) return failed(row, "The price changed since this card was made, so nothing was charged. Ask again for a new card.");
  if (r.status >= 400) {
    const said = typeof r.json.error === "string" ? r.json.error : typeof r.json.message === "string" ? r.json.message : undefined;
    return failed(row, r.status === 402 ? "There aren't enough AI credits for this any more. Nothing was charged." : said);
  }
  const gen = typeof r.json.generationId === "string" ? r.json.generationId : typeof r.json.jobId === "string" && !extra ? r.json.jobId : null;
  if (!gen) return failed(row, "It started but can't be followed here. Look for the result in Assets.");
  const job = extra === "download" ? `${gen}|${String(r.json.jobId ?? "")}|${path}` : gen;
  return { items: { [row]: { state: "done" } }, jobId: job };
}

/** The longest a tool job may sit unfinished: lib/editor/ai-jobs.ts EDITOR_AI_JOB_STALE_MS (the free tools), kept here because importing that module starts the moderation queue. */
const EDITOR_JOB_STALE_MS = 60 * 60 * 1000;
const STALE_MS = Math.max(STALE_TOOL_JOB_MINUTES * 60_000, EDITOR_JOB_STALE_MS);
const generationOf = (jobId: string) => jobId.split("|")[0]!;

/** Where a tool job is, from its Generation row (the routes keep it up to date, and refund on failure). */
async function followTool(userId: string, jobId: string, items: AssistantActionItem[]): Promise<Followed> {
  const g = await prisma.generation.findFirst({ where: { id: generationOf(jobId), userId }, select: { status: true, progress: true, errorMessage: true, createdAt: true, cancelledAt: true, creditsCost: true } });
  const fail = (why: string): Followed => ({ status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why })) });
  if (!g) return fail("This job can't be found any more.");
  if (g.status === "completed") return { status: "done" };
  const refunded = g.creditsCost > 0 ? " Your credits were refunded." : "";
  if (g.status === "failed" || g.status === "refunded" || g.status === "cancelled" || g.cancelledAt) {
    const said = g.errorMessage && g.errorMessage.length < 160 && !/error|exception|\bat \w|https?:/i.test(g.errorMessage) ? g.errorMessage.replace(/\.?$/, ".") : "This didn't work.";
    return fail(`${said}${said.includes("refund") ? "" : refunded}`);
  }
  if (Date.now() - g.createdAt.getTime() > STALE_MS) return fail(`This stopped before it finished.${refunded}`);
  return { status: "running", progress: Math.max(3, Math.min(99, g.progress)) };
}

const KIND_OF = (mime: string, kind: string): "image" | "audio" | "video" | "file" =>
  kind === "image" || kind === "audio" || kind === "video" ? kind : mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : "file";

/** What a job made: the files it saved to Assets, each with a way to see it and to download it. */
async function filesOf(userId: string, jobId: string): Promise<AssistantActionView["files"]> {
  const [gen, routeJob, path] = jobId.split("|");
  if (routeJob && path) {
    // A download isn't kept in Assets: the browser fetches it from the route, as on the downloader's own page.
    const g = await prisma.generation.findFirst({ where: { id: gen, userId }, select: { prompt: true } });
    return [{ assetId: null, name: g?.prompt ? short(g.prompt, 80) : "Download", kind: "video", url: null, download: `${path}?jobId=${encodeURIComponent(routeJob)}&download=1` }];
  }
  const g = await prisma.generation.findFirst({ where: { id: gen, userId }, select: { resultAssetId: true, result: true } });
  if (!g) return null;
  const more = ((g.result ?? {}) as { moreImages?: { assetId?: string | null }[] }).moreImages ?? [];
  const ids = [g.resultAssetId, ...more.map((m) => m.assetId)].filter((x): x is string => !!x);
  if (!ids.length) return null;
  const rows = await prisma.asset.findMany({ where: { id: { in: ids }, userId }, select: { id: true, name: true, kind: true, mimeType: true, url: true } });
  const files = await Promise.all(
    ids.flatMap((id) => rows.filter((r) => r.id === id)).map(async (a) => {
      const url = await resignMediaUrl(a.url).catch(() => null);
      return { assetId: a.id, name: a.name, kind: KIND_OF(a.mimeType, a.kind), url, download: url ? `/api/media/download?${new URLSearchParams({ src: url, name: a.name })}` : null };
    }),
  );
  return files;
}

/** Everything the AI and free tools share. */
const base = { level: "approve" as const, clients: ["web"] as const, follow: followTool, files: filesOf };

const plan = (kind: string, title: string, href: string, item: { id: string; label: string; detail?: string; credits: number; facts: Fact[] } | null) => ({
  kind,
  title,
  href,
  items: item ? [{ id: item.id, label: item.label, ...(item.detail ? { detail: item.detail } : {}), cost: { credits: item.credits }, facts: [...item.facts, ...(item.credits === 0 ? [{ key: "freeTool" as const, value: "" }] : [])] }] : [],
});

const needsLength = (a: Asset) => (a.duration && a.duration > 0 ? null : "Clipiro doesn't know how long that file is, so the price can't be shown here. Call open_page for the tool so they can use it there.");

// ── Images ───────────────────────────────────────────────────────────────────

/** A model by id or by the name they used ("nano banana", "flux"); the default otherwise. */
function pickImageModel(words: string) {
  const w = words.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
  if (!w) return getImageModel(DEFAULT_IMAGE_MODEL_ID);
  return IMAGE_MODELS.find((m) => m.id === words) ?? IMAGE_MODELS.find((m) => m.displayName.toLowerCase().replace(/[^a-z0-9.]+/g, " ").includes(w)) ?? null;
}

async function imagePrice(modelId: string, count: number): Promise<number> {
  const model = getImageModel(modelId);
  const { getModelOverrides } = await import("@/lib/model-overrides");
  const override = (await getModelOverrides())[model.id];
  return (override?.creditCost ?? model.creditCost) * count;
}

const makeImage: ActTool = {
  ...base,
  feature: "ai-image-generator",
  status: "Getting the image ready…",
  declaration: {
    name: "make_image",
    description: "Make an image from a description (Image Studio): a picture, a thumbnail, a poster, art. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        prompt: { type: SchemaType.STRING, description: "What the image should show, in their words, with any detail they gave." },
        model: { type: SchemaType.STRING, description: `Only if they named one: ${IMAGE_MODELS.map((m) => m.displayName).join(", ")}.` },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...imageRatioSchema.options], description: "1:1 unless they ask; 16:9 for a YouTube thumbnail, 9:16 for a Short or Story." },
        count: { type: SchemaType.INTEGER, description: "How many versions, 1 to 4. Each is charged." },
      },
      required: ["prompt"],
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const prompt = str(args.prompt, 2000);
    if (prompt.length < 3) return { error: "Ask them what the image should show." };
    const model = pickImageModel(str(args.model, 60));
    if (!model) return { error: `There's no model by that name. The models are: ${IMAGE_MODELS.map((m) => m.displayName).join(", ")}.` };
    const access = await checkModelAccess(ctx.userId, model);
    if (!access.allowed) return { error: `${model.displayName} needs the ${PLAN_NAME[access.requiredTier ?? "pro"]} plan or higher. Offer the default model instead, or call open_page billing-plans.` };
    const shape = oneOf(args.shape, model.aspectRatios ?? imageRatioSchema.options, String(model.defaultValues.aspectRatio ?? "1:1"));
    return { payload: { ids: [ROW], prompt, model: model.id, shape, count: int(args.count, 1, 4, 1), key: randomUUID() } };
  },
  describe: async (_ctx, p) => {
    const model = getImageModel(p.model as string);
    const count = p.count as number;
    return plan("makeImage", "Make an image", "/dashboard/tools/image-generator", {
      id: ROW,
      label: short(p.prompt as string),
      credits: await imagePrice(model.id, count),
      facts: [{ key: "model", value: model.displayName }, { key: "shape", value: p.shape as string }, { key: "images", value: String(count) }],
    });
  },
  perform: (ctx, p, approved) =>
    start(ctx, ROW, approved.credits, async () => ({ handler: (await import("@/app/api/tools/image-generator/route")).POST, path: "/api/tools/image-generator" }), {
      body: { prompt: p.prompt, model: p.model, ratio: p.shape, variations: p.count, idempotencyKey: p.key },
    }),
};

const EDITS = ["edit", "expand", "upscale", "remove_background"] as const;
type Edit = (typeof EDITS)[number];
const EXPAND_SHAPES = ["1:1", "16:9", "9:16", "4:3", "3:4", "4:5"] as const;
const EDIT_KIND: Record<Edit, string> = { edit: "editImage", expand: "expandImage", upscale: "upscaleImage", remove_background: "removeBackground" };
const EDIT_TITLE: Record<Edit, string> = { edit: "Edit a photo", expand: "Expand a photo", upscale: "Sharpen a photo", remove_background: "Remove the background" };

/** What an edit costs: Photo Edit's own quote, or the Background Remover's flat price. */
function editPrice(action: Edit, factor: 2 | 4): number {
  if (action === "remove_background") return 1; // app/api/tools/background-remover CREDIT_COST
  return quote({ action, model: action === "edit" ? "auto" : undefined, variations: 1, upscaleFactor: factor })!.credits;
}

const editImage: ActTool = {
  ...base,
  feature: "ai-photo-editor",
  status: "Finding the photo…",
  declaration: {
    name: "edit_image",
    description:
      "Change one of their images: edit it by describing the change (\"make the sky purple\", \"remove the person on the left\"), expand it to a new shape, upscale (sharpen) it, or remove its background. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        action: { type: SchemaType.STRING, format: "enum", enum: [...EDITS] },
        fileId: { type: SchemaType.STRING, description: "The image's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the image by, if they said which." },
        prompt: { type: SchemaType.STRING, description: "For edit: the change, in their words." },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...EXPAND_SHAPES], description: "For expand: the new shape." },
        factor: { type: SchemaType.INTEGER, description: "For upscale: 2 or 4. 2 unless they ask." },
      },
      required: ["action"],
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const action = oneOf(args.action, EDITS, "edit");
    const prompt = str(args.prompt, 2000);
    if (action === "edit" && prompt.length < 2) return { error: "Ask them what to change in the photo." };
    const found = await findFile(ctx, args, ["image"]);
    if ("error" in found) return found;
    if (action !== "edit" && action !== "remove_background") {
      const q = quote({ action, upscaleFactor: 2 })!;
      const tier = await getUserTier(ctx.userId);
      const { lowestTier, tierAtLeast } = await import("@/lib/plans/tiers");
      if (!tierAtLeast(tier, lowestTier(q.allowedTiers))) return { error: `That needs the ${PLAN_NAME[lowestTier(q.allowedTiers)]} plan or higher. Call open_page billing-plans if they want to see plans.` };
    }
    return {
      payload: { ids: [found.asset.id], action, prompt, shape: oneOf(args.shape, EXPAND_SHAPES, "1:1"), factor: args.factor === 4 ? 4 : 2, key: randomUUID() },
      ...(found.note ? { note: found.note } : {}),
    };
  },
  describe: async (ctx, p) => {
    const action = p.action as Edit;
    const a = await loadFile(ctx.userId, p.ids[0]!, ["image"]);
    const facts: Fact[] =
      action === "edit" ? [{ key: "prompt", value: short(p.prompt as string) }]
      : action === "expand" ? [{ key: "shape", value: p.shape as string }]
      : action === "upscale" ? [{ key: "quality", value: `${p.factor}x` }]
      : [];
    return plan(EDIT_KIND[action], EDIT_TITLE[action], action === "remove_background" ? "/dashboard/tools/background-remover" : `/dashboard/tools/photo-edit?asset=${encodeURIComponent(p.ids[0]!)}`, a && { id: a.id, label: a.name, credits: editPrice(action, p.factor as 2 | 4), facts });
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const action = p.action as Edit;
    if (action === "remove_background") {
      const a = await loadFile(ctx.userId, id, ["image"]);
      const file = a ? await asUpload(a) : "That image is no longer in Assets.";
      if (typeof file === "string") return failed(id, file);
      const form = new FormData();
      form.append("file", file);
      form.append("idempotencyKey", p.key as string);
      return start(ctx, id, approved.credits, async () => ({ handler: (await import("@/app/api/tools/background-remover/route")).POST, path: "/api/tools/background-remover" }), { form });
    }
    return start(ctx, id, approved.credits, async () => ({ handler: (await import("@/app/api/tools/photo-edit/route")).POST, path: "/api/tools/photo-edit" }), {
      body: {
        action,
        assetId: id,
        ...(action === "edit" ? { prompt: p.prompt, model: "auto" } : {}),
        ...(action === "expand" ? { ratio: p.shape } : {}),
        ...(action === "upscale" ? { upscaleFactor: p.factor } : {}),
        variations: 1,
        idempotencyKey: p.key,
      },
    });
  },
};

const FACE_SWAP_CREDITS = 2; // app/api/tools/face-swap CREDIT_COST

const swapFace: ActTool = {
  ...base,
  feature: "ai-face-swap",
  minTier: "pro",
  consent: true,
  status: "Finding the photos…",
  declaration: {
    name: "swap_face",
    description: "Put the face from one of their images onto the person in another (Face Swap). The card asks them to confirm they have the right to use both faces; it runs only when they tick that and press the button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        faceId: { type: SchemaType.STRING, description: "The image with the face to use, by id." },
        face: { type: SchemaType.STRING, description: "The words they called the face image by." },
        photoId: { type: SchemaType.STRING, description: "The image to put the face onto, by id." },
        photo: { type: SchemaType.STRING, description: "The words they called that image by." },
      },
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    if (!str(args.faceId, 64) && !str(args.face, 80)) return { error: "Ask which image has the face to use." };
    if (!str(args.photoId, 64) && !str(args.photo, 80)) return { error: "Ask which image to put the face onto." };
    const face = await findFile(ctx, args, ["image"], "face");
    if ("error" in face) return face;
    const photo = await findFile(ctx, args, ["image"], "photo");
    if ("error" in photo) return photo;
    if (face.asset.id === photo.asset.id) return { error: "That's the same image twice. Ask which image has the face, and which to put it onto." };
    return { payload: { ids: [photo.asset.id], face: face.asset.id, key: randomUUID() } };
  },
  describe: async (ctx, p) => {
    const [photo, face] = await Promise.all([loadFile(ctx.userId, p.ids[0]!, ["image"]), loadFile(ctx.userId, p.face as string, ["image"])]);
    return plan("swapFace", "Swap a face", "/dashboard/tools/face-swap", photo && face ? { id: photo.id, label: photo.name, credits: FACE_SWAP_CREDITS, facts: [{ key: "face", value: face.name }] } : null);
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const [photo, face] = await Promise.all([loadFile(ctx.userId, id, ["image"]), loadFile(ctx.userId, p.face as string, ["image"])]);
    if (!photo || !face) return failed(id, "One of the images is no longer in Assets.");
    const [faceFile, photoFile] = await Promise.all([asUpload(face), asUpload(photo)]);
    if (typeof faceFile === "string") return failed(id, faceFile);
    if (typeof photoFile === "string") return failed(id, photoFile);
    const form = new FormData();
    form.append("characterImage", faceFile);
    form.append("targetImage", photoFile);
    // They ticked the box on the card: confirmAction refuses the press without it.
    form.append("consent", "1");
    form.append("idempotencyKey", p.key as string);
    return start(ctx, id, approved.credits, async () => ({ handler: (await import("@/app/api/tools/face-swap/route")).POST, path: "/api/tools/face-swap" }), { form });
  },
};

// ── Audio ────────────────────────────────────────────────────────────────────

/** A voice by slug or by the name they used; the default voice otherwise. */
async function pickVoice(userId: string, words: string): Promise<{ slug: string; label: string; multiplier: number } | null> {
  const { getActiveVoices } = await import("@/lib/voices/registry");
  const { DEFAULT_VOICE_SLUG } = await import("@/lib/voices/catalog");
  const voices = (await getActiveVoices()).filter((v) => !v.aliasOf);
  const w = words.toLowerCase().trim();
  const hit = !w
    ? voices.find((v) => v.slug === DEFAULT_VOICE_SLUG)
    : voices.find((v) => v.slug === w) ?? voices.find((v) => v.label.toLowerCase() === w) ?? voices.find((v) => v.label.toLowerCase().split(/[\s-]+/)[0] === w.split(/\s+/)[0]);
  if (hit) return { slug: hit.slug, label: hit.label, multiplier: hit.creditMultiplier };
  if (!w) return null;
  // Their own cloned voices, by name.
  const clone = await prisma.clonedVoice.findFirst({ where: { userId, name: { equals: w, mode: "insensitive" } }, select: { id: true, name: true } });
  return clone ? { slug: `clone:${clone.id}`, label: clone.name, multiplier: 1 } : null;
}

/** The provider id a voice ref stands for, as the tool routes take it (lib/mobile/voices.ts). */
async function voiceForRoute(userId: string, slug: string): Promise<string | null> {
  const { resolveVoiceRef } = await import("@/lib/mobile/voices");
  return resolveVoiceRef(userId, slug);
}

const voiceMultiplier = async (userId: string, slug: string) => {
  if (slug.startsWith("clone:")) return 1;
  const { resolveToolVoice } = await import("@/lib/voices/registry");
  return (await resolveToolVoice(userId, slug))?.creditMultiplier ?? 1;
};

const makeVoiceover: ActTool = {
  ...base,
  feature: "ai-voiceover",
  status: "Getting the voiceover ready…",
  declaration: {
    name: "make_voiceover",
    description: "Turn a script into speech (AI Voiceover). Use their exact words as the script; write one only if they ask you to. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        script: { type: SchemaType.STRING, description: "The words to speak, exactly." },
        voice: { type: SchemaType.STRING, description: "A voice by name, if they named one." },
        quality: { type: SchemaType.STRING, format: "enum", enum: ["standard", "studio"], description: "studio costs twice as much; only if they ask for the best quality." },
        title: { type: SchemaType.STRING, description: "A short name for the file." },
      },
      required: ["script"],
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const { VOICEOVER_MAX_CHARS } = await import("@clipiro/shared");
    const script = typeof args.script === "string" ? args.script.trim() : "";
    if (!script) return { error: "Ask them for the words to speak." };
    if (script.length > VOICEOVER_MAX_CHARS) return { error: `The script is ${script.length} characters; the most is ${VOICEOVER_MAX_CHARS}. Offer to split it.` };
    const voice = await pickVoice(ctx.userId, str(args.voice, 60));
    if (!voice) return { error: "There's no voice by that name. Call open_page voiceover so they can listen to the voices, or use the default." };
    return { payload: { ids: [ROW], script, voice: voice.slug, voiceName: voice.label, quality: args.quality === "studio" ? "studio" : "standard", title: str(args.title, 100) || short(script, 40), key: randomUUID() } };
  },
  describe: async (ctx, p) => {
    const script = p.script as string;
    const quality = p.quality as "standard" | "studio";
    return plan("makeVoiceover", "Make a voiceover", "/dashboard/tools/voiceover", {
      id: ROW,
      label: p.title as string,
      credits: voiceoverCredits(script.length, quality, await voiceMultiplier(ctx.userId, p.voice as string)),
      facts: [{ key: "script", value: short(script, 200) }, { key: "voice", value: p.voiceName as string }, { key: "quality", value: quality }],
    });
  },
  perform: async (ctx, p, approved) => {
    const voice = await voiceForRoute(ctx.userId, p.voice as string);
    if (!voice) return failed(ROW, "That voice isn't available any more.");
    return start(ctx, ROW, approved.credits, async () => ({ handler: (await import("@/app/api/tools/voiceover/route")).POST, path: "/api/tools/voiceover" }), {
      body: { text: p.script, voiceId: voice, title: p.title, quality: p.quality, idempotencyKey: p.key },
    });
  },
};

const AUDIO_EDITS = ["enhance_speech", "remove_vocals", "change_voice"] as const;
type AudioEdit = (typeof AUDIO_EDITS)[number];
/** maxSec: each route's own MAX_DURATION_SEC, checked here too so the card isn't offered for a file the route will turn away. */
const AUDIO: Record<AudioEdit, { kind: string; title: string; slug: string; kinds: Kind[]; feature: string; maxSec: number }> = {
  enhance_speech: { kind: "enhanceSpeech", title: "Clean up speech", slug: "enhance-speech", kinds: ["audio", "video"], feature: "ai-speech-enhancer", maxSec: 90 },
  remove_vocals: { kind: "removeVocals", title: "Remove vocals", slug: "vocal-remover", kinds: ["audio", "video"], feature: "ai-vocal-remover", maxSec: 300 },
  change_voice: { kind: "changeVoice", title: "Change a voice", slug: "voice-changer", kinds: ["audio"], feature: "ai-voice-changer", maxSec: 90 },
};

const editAudio: ActTool = {
  ...base,
  status: "Finding the file…",
  declaration: {
    name: "edit_audio",
    description:
      "Change the sound of one of their files: enhance_speech cleans up a voice recording (removes noise and echo), remove_vocals splits the voice from the music, change_voice re-speaks a recording in another voice. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        action: { type: SchemaType.STRING, format: "enum", enum: [...AUDIO_EDITS] },
        fileId: { type: SchemaType.STRING, description: "The file's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the file by, if they said which." },
        voice: { type: SchemaType.STRING, description: "For change_voice: the voice to use, by name." },
      },
      required: ["action"],
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const action = oneOf(args.action, AUDIO_EDITS, "enhance_speech");
    const spec = AUDIO[action];
    const { isFeatureUnderMaintenance } = await import("@/lib/feature-maintenance");
    const { FEATURE_MAINTENANCE_MESSAGE } = await import("@/lib/feature-maintenance-registry");
    if (!ctx.isAdmin && (await isFeatureUnderMaintenance(spec.feature))) return { error: FEATURE_MAINTENANCE_MESSAGE };
    const found = await findFile(ctx, args, spec.kinds);
    if ("error" in found) return found;
    const problem = needsLength(found.asset);
    if (problem) return { error: problem };
    const max = spec.maxSec;
    if (found.asset.duration! > max) return { error: `That file is ${clock(found.asset.duration!)} long; this tool takes up to ${clock(max)}. Offer to cut it first with cut_video.` };
    let voice: Awaited<ReturnType<typeof pickVoice>> = null;
    if (action === "change_voice") {
      voice = await pickVoice(ctx.userId, str(args.voice, 60));
      if (!voice) return { error: "There's no voice by that name. Ask which voice, or call open_page voice-changer so they can listen to them." };
    }
    return {
      payload: { ids: [found.asset.id], action, ...(voice ? { voice: voice.slug, voiceName: voice.label } : {}), key: randomUUID() },
      ...(found.note ? { note: found.note } : {}),
    };
  },
  describe: async (ctx, p) => {
    const action = p.action as AudioEdit;
    const spec = AUDIO[action];
    const a = await loadFile(ctx.userId, p.ids[0]!, spec.kinds);
    const seconds = a?.duration ?? 0;
    const credits =
      action === "remove_vocals" ? vocalRemoverCredits(seconds)
      : action === "change_voice" ? withVoiceMultiplier(voiceFxCredits(seconds), await voiceMultiplier(ctx.userId, p.voice as string))
      : voiceFxCredits(seconds);
    const facts: Fact[] = [{ key: "seconds", value: clock(seconds) }, ...(action === "change_voice" ? [{ key: "voice" as const, value: p.voiceName as string }] : [])];
    return plan(spec.kind, spec.title, `/dashboard/tools/${spec.slug}`, a && { id: a.id, label: a.name, credits, facts });
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const action = p.action as AudioEdit;
    const spec = AUDIO[action];
    const a = await loadFile(ctx.userId, id, spec.kinds);
    const file = a ? await asUpload(a) : "That file is no longer in Assets.";
    if (typeof file === "string") return failed(id, file);
    const form = new FormData();
    form.append(action === "change_voice" ? "audio" : "file", file);
    if (action === "change_voice") {
      const voice = await voiceForRoute(ctx.userId, p.voice as string);
      if (!voice) return failed(id, "That voice isn't available any more.");
      form.append("voiceSlug", voice);
    }
    form.append("idempotencyKey", p.key as string);
    const route = async () => {
      const m = action === "remove_vocals" ? await import("@/app/api/tools/vocal-remover/route") : action === "change_voice" ? await import("@/app/api/tools/voice-changer/route") : await import("@/app/api/tools/enhance-speech/route");
      return { handler: m.POST as Handler, path: `/api/tools/${spec.slug}` };
    };
    return start(ctx, id, approved.credits, route, { form });
  },
};

// ── Video ────────────────────────────────────────────────────────────────────

const SUB_MODES = ["bottom", "auto"] as const;

const removeSubtitles: ActTool = {
  ...base,
  feature: "subtitle-remover",
  minTier: "pro",
  status: "Finding the video…",
  declaration: {
    name: "remove_subtitles",
    description: "Remove burned-in subtitles or captions from one of their videos (Subtitle Remover). bottom: captions along the bottom, cheaper. auto: text anywhere in the frame, priced by length. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        fileId: { type: SchemaType.STRING, description: "The video's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the video by, if they said which." },
        mode: { type: SchemaType.STRING, format: "enum", enum: [...SUB_MODES], description: "bottom unless they say the text is elsewhere." },
      },
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const found = await findFile(ctx, args, ["video"]);
    if ("error" in found) return found;
    const problem = needsLength(found.asset);
    if (problem) return { error: problem };
    if (found.asset.duration! > SUBTITLE_REMOVER_MAX_SEC) return { error: `That video is ${clock(found.asset.duration!)} long; Subtitle Remover takes up to ${clock(SUBTITLE_REMOVER_MAX_SEC)}. Offer to cut it first with cut_video.` };
    return { payload: { ids: [found.asset.id], mode: oneOf(args.mode, SUB_MODES, "bottom"), key: randomUUID() }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const a = await loadFile(ctx.userId, p.ids[0]!, ["video"]);
    const mode = p.mode as (typeof SUB_MODES)[number];
    return plan("removeSubtitles", "Remove subtitles", "/dashboard/tools/subtitle-remover", a && { id: a.id, label: a.name, credits: subtitleRemoverCredits(a.duration ?? 0, mode), facts: [{ key: "mode", value: mode }, { key: "seconds", value: clock(a.duration ?? 0) }] });
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const a = await loadFile(ctx.userId, id, ["video"]);
    const file = a ? await asUpload(a) : "That video is no longer in Assets.";
    if (typeof file === "string") return failed(id, file);
    const form = new FormData();
    form.append("video", file);
    form.append("area", p.mode as string);
    form.append("idempotencyKey", p.key as string);
    return start(ctx, id, approved.credits, async () => ({ handler: (await import("@/app/api/tools/subtitle-remover/route")).POST, path: "/api/tools/subtitle-remover" }), { form });
  },
};

const CROPS = ["original", "9:16", "1:1", "16:9"] as const;

/** "1:05", "65", "1m5s" → seconds. */
function seconds(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
  if (typeof v !== "string") return null;
  const s = v.trim();
  const parts = s.split(":").map(Number);
  if (parts.length >= 2 && parts.every(Number.isFinite)) return parts.reduce((t, n) => t * 60 + n, 0);
  const m = /^(?:(\d+)\s*m)?\s*(?:(\d+(?:\.\d+)?)\s*s?)?$/i.exec(s);
  return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null;
}

const cutVideo: ActTool = {
  ...base,
  feature: "cut-and-crop",
  status: "Finding the video…",
  declaration: {
    name: "cut_video",
    description: "Cut a part out of one of their videos and/or crop it to a new shape (Cut & Crop). Makes a new video; the original stays as it is. Shows a card with the price; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        fileId: { type: SchemaType.STRING, description: "The video's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the video by, if they said which." },
        from: { type: SchemaType.STRING, description: "Where to start, as m:ss. The beginning if they didn't say." },
        to: { type: SchemaType.STRING, description: "Where to end, as m:ss. The end if they didn't say." },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...CROPS], description: "original unless they ask for a shape." },
      },
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const found = await findFile(ctx, args, ["video"]);
    if ("error" in found) return found;
    const problem = needsLength(found.asset);
    if (problem) return { error: problem };
    const length = found.asset.duration!;
    const from = seconds(args.from) ?? 0;
    const to = Math.min(length, seconds(args.to) ?? length);
    if (from >= length) return { error: `The video is only ${clock(length)} long.` };
    if (to - from < 0.5) return { error: "That leaves almost nothing. Ask where the part they want starts and ends." };
    const shape = oneOf(args.shape, CROPS, "original");
    if (from === 0 && to === length && shape === "original") return { error: "That wouldn't change anything. Ask which part to keep or what shape they want." };
    return { payload: { ids: [found.asset.id], from, to, shape, key: randomUUID() }, ...(found.note ? { note: found.note } : {}) };
  },
  describe: async (ctx, p) => {
    const a = await loadFile(ctx.userId, p.ids[0]!, ["video"]);
    // Read-only: localRenderCredits would use up one of today's free renders just to show the price.
    const credits = await quoteLocalRenderCredits(ctx.userId, await getUserTier(ctx.userId));
    return plan("cutVideo", "Cut and crop a video", "/dashboard/cut-and-crop", a && { id: a.id, label: a.name, credits, facts: [{ key: "seconds", value: `${clock(p.from as number)}–${clock(p.to as number)}` }, { key: "shape", value: p.shape as string }] });
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const a = await loadFile(ctx.userId, id, ["video"]);
    const file = a ? await asUpload(a) : "That video is no longer in Assets.";
    if (typeof file === "string") return failed(id, file);
    const form = new FormData();
    form.append("file_0", file);
    form.append("trims", JSON.stringify([{ start: p.from, end: p.to }]));
    form.append("crop", p.shape as string);
    form.append("idempotencyKey", p.key as string);
    return start(ctx, id, approved.credits, async () => ({ handler: (await import("@/app/api/tools/cut-and-crop/route")).POST, path: "/api/tools/cut-and-crop" }), { form });
  },
};

// ── Free tools ───────────────────────────────────────────────────────────────

const FREE = ["compress_video", "convert_to_mp3", "balance_audio", "download_video"] as const;
type Free = (typeof FREE)[number];
const UTILITY: Record<Exclude<Free, "download_video">, { slug: "video-compressor" | "mp3-converter" | "audio-balancer"; kind: string; title: string; kinds: Kind[] }> = {
  compress_video: { slug: "video-compressor", kind: "compressVideo", title: "Compress a video", kinds: ["video"] },
  convert_to_mp3: { slug: "mp3-converter", kind: "convertMp3", title: "Convert to MP3", kinds: ["video", "audio"] },
  balance_audio: { slug: "audio-balancer", kind: "balanceAudio", title: "Balance the audio", kinds: ["video", "audio"] },
};

/** Which downloader a link belongs to, and the link as it takes it. */
async function downloaderFor(link: string): Promise<{ slug: "youtube-downloader" | "instagram-downloader"; url: string } | null> {
  const { instagramUrl, youtubeUrl } = await import("@/lib/downloader-urls");
  const yt = youtubeUrl(link);
  if (yt) return { slug: "youtube-downloader", url: yt };
  const ig = instagramUrl(link);
  return ig ? { slug: "instagram-downloader", url: ig } : null;
}

const freeTool: ActTool = {
  ...base,
  status: "Getting it ready…",
  declaration: {
    name: "free_tool",
    description:
      "The free tools: compress_video makes a video file smaller, convert_to_mp3 turns a video or audio file into an MP3, balance_audio fixes sound that's only in one ear, download_video saves a YouTube or Instagram video (or its sound, as MP3) from a link they gave. Free, within a daily limit. Shows a card; it runs only when they press it.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        action: { type: SchemaType.STRING, format: "enum", enum: [...FREE] },
        fileId: { type: SchemaType.STRING, description: "The file's id, if you have it." },
        file: { type: SchemaType.STRING, description: "The words they called the file by, if they said which." },
        link: { type: SchemaType.STRING, description: "For download_video: the link exactly as they typed it in their own message." },
        quality: { type: SchemaType.STRING, description: `compress_video: ${COMPRESS_QUALITIES.join(", ")} (smaller file = lower quality; medium if unsaid). convert_to_mp3: ${MP3_QUALITIES.join(", ")}. download_video: a height such as 1080, or audio for the sound only.` },
        resolution: { type: SchemaType.STRING, format: "enum", enum: [...COMPRESS_RESOLUTIONS], description: "compress_video: shrink the picture too." },
        mode: { type: SchemaType.STRING, format: "enum", enum: [...BALANCE_MODES], description: "balance_audio: balance-center unless they want one side only." },
      },
      required: ["action"],
    },
  },
  prepare: async (ctx, args): Promise<Ready> => {
    const action = oneOf(args.action, FREE, "compress_video");
    if (action === "download_video") {
      const link = str(args.link, 2000);
      const d = link ? await downloaderFor(link) : null;
      if (!d) return { error: "That isn't a YouTube or Instagram video link. Ask for the link." };
      const q = str(args.quality, 10).toLowerCase();
      const quality = q === "audio" || q === "mp3" ? "audio" : /^\d{3,4}p?$/.test(q) ? q.replace(/p$/, "") : "1080";
      return { payload: { ids: [ROW], action, slug: d.slug, url: d.url, quality, key: randomUUID() } };
    }
    const spec = UTILITY[action];
    const found = await findFile(ctx, args, spec.kinds);
    if ("error" in found) return found;
    const quality = action === "compress_video" ? oneOf(args.quality, COMPRESS_QUALITIES, "medium") : action === "convert_to_mp3" ? oneOf(args.quality, MP3_QUALITIES, "high") : "";
    return {
      payload: { ids: [found.asset.id], action, quality, resolution: action === "compress_video" ? oneOf(args.resolution, COMPRESS_RESOLUTIONS, "original") : "", mode: action === "balance_audio" ? oneOf(args.mode, BALANCE_MODES, "balance-center") : "", key: randomUUID() },
      ...(found.note ? { note: found.note } : {}),
    };
  },
  describe: async (ctx, p) => {
    const action = p.action as Free;
    if (action === "download_video") {
      const host = new URL(p.url as string).hostname.replace(/^(www|m)\./, "");
      return plan("downloadVideo", "Download a video", `/dashboard/tools/${p.slug as string}`, { id: ROW, label: p.url as string, detail: host, credits: 0, facts: [{ key: "format", value: p.quality === "audio" ? "MP3" : `${p.quality}p` }] });
    }
    const spec = UTILITY[action];
    const a = await loadFile(ctx.userId, p.ids[0]!, spec.kinds);
    const facts: Fact[] = [
      ...(p.quality ? [{ key: "quality" as const, value: p.quality as string }] : []),
      ...(p.resolution && p.resolution !== "original" ? [{ key: "shape" as const, value: p.resolution as string }] : []),
      ...(p.mode ? [{ key: "mode" as const, value: p.mode as string }] : []),
    ];
    return plan(spec.kind, spec.title, "/dashboard/tools/free", a && { id: a.id, label: a.name, credits: 0, facts });
  },
  perform: async (ctx, p) => {
    const action = p.action as Free;
    if (!ctx.req) return failed(p.ids[0]!);
    if (action === "download_video") {
      const slug = p.slug as string;
      return start(ctx, ROW, 0, async () => {
        const m = slug === "instagram-downloader" ? await import("@/app/api/tools/instagram-downloader/route") : await import("@/app/api/tools/youtube-downloader/route");
        return { handler: m.POST as Handler, path: `/api/tools/${slug}` };
      }, { body: { url: p.url, quality: p.quality, idempotencyKey: p.key } }, "download");
    }
    const id = p.ids[0]!;
    const spec = UTILITY[action];
    // A free tool's own switch and daily cap, as on its page (lib/mobile/utilities.ts).
    const { featureMaintenanceGate } = await import("@/lib/feature-maintenance");
    const refused = await featureMaintenanceGate(ctx.req, spec.slug);
    if (refused) return failed(id, String(((await refused.json().catch(() => ({}))) as { error?: unknown }).error ?? "This tool is paused for maintenance."));
    const { startUtility } = await import("@/lib/mobile/utilities");
    const { withCreditCap } = await import("@/lib/credit-cap");
    const { value: res } = await withCreditCap(0, () =>
      startUtility(ctx.req!, ctx.userId, { tool: spec.slug, assetId: id, quality: (p.quality as string) || undefined, resolution: (p.resolution as string) || undefined, mode: (p.mode as string) || undefined, idempotencyKey: p.key as string }),
    );
    const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status >= 400) return failed(id, typeof j.error === "string" ? j.error : undefined);
    return typeof j.jobId === "string" ? { items: { [id]: { state: "done" } }, jobId: j.jobId } : failed(id, "It started but can't be followed here. Look for the result in Assets.");
  },
};

/** What each one's facts and price are made of, for the tests. */
export const MEDIA_PRICES = { imagePrice, editPrice, FACE_SWAP_CREDITS };

export const MEDIA_TOOLS: Record<string, Tool> = {
  make_image: makeImage,
  edit_image: editImage,
  swap_face: swapFace,
  make_voiceover: makeVoiceover,
  edit_audio: editAudio,
  remove_subtitles: removeSubtitles,
  cut_video: cutVideo,
  free_tool: freeTool,
};
