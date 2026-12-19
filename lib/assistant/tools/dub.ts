import { SchemaType } from "@google/generative-ai";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { computeDubCost } from "@/lib/autoclip-pricing";
import { getAutoClipPricing } from "@/lib/autoclip-pricing-config";
import { DUB_LANGUAGES } from "@/lib/languages";
import { prisma } from "@/lib/prisma";
import { resignMediaUrl } from "@/lib/signed-media";
import { str } from "./args";
import type { ActTool, Followed, Tool } from "./types";

// Translate and dub a clip (PRD S8-1): the clip's voice in another language,
// through the clip page's own dub route, so its Pro gate, per-minute price,
// one-dub-per-language rule, charge and refund all apply. The card shows the
// price the route charges (per started minute, at the admin-set rate), and the
// route runs under that cap (lib/credit-cap.ts).

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** A language by code or by name, in English or as they wrote it ("spanish", "Español", "es"). */
function pickLanguage(words: string): { code: string; label: string } | null {
  const w = words.trim().toLowerCase();
  if (!w) return null;
  const native = (code: string) => {
    try {
      return new Intl.DisplayNames([code], { type: "language" }).of(code)?.toLowerCase() ?? "";
    } catch {
      return "";
    }
  };
  return DUB_LANGUAGES.find((l) => l.code === w || l.label.toLowerCase() === w || native(l.code) === w) ?? DUB_LANGUAGES.find((l) => l.label.toLowerCase().startsWith(w.slice(0, 4))) ?? null;
}

const CLIP = { id: true, title: true, index: true, durationSec: true, status: true, videoUrl: true, projectId: true } as const;
const ownedClip = (userId: string, id: string) => prisma.clip.findFirst({ where: { id, project: { userId } }, select: CLIP });
const clipName = (c: { title: string | null; index: number }) => c.title || `Clip ${c.index + 1}`;

async function followDub(userId: string, jobId: string, items: AssistantActionItem[]): Promise<Followed> {
  const dub = await prisma.clipDub.findFirst({ where: { id: jobId, clip: { project: { userId } } }, select: { status: true, createdAt: true } });
  const fail = (why: string): Followed => ({ status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why })) });
  if (!dub) return fail("This dub can't be found any more.");
  if (dub.status === "ready") return { status: "done" };
  if (dub.status === "failed") return fail("This dub didn't work. Your credits were refunded.");
  return { status: "running", progress: dub.status === "processing" ? 70 : 25 };
}

async function dubFiles(userId: string, jobId: string): Promise<AssistantActionView["files"]> {
  const dub = await prisma.clipDub.findFirst({ where: { id: jobId, clip: { project: { userId } } }, select: { videoUrl: true, targetLang: true, clip: { select: { title: true, index: true } } } });
  const url = dub?.videoUrl ? await resignMediaUrl(dub.videoUrl).catch(() => null) : null;
  if (!dub || !url) return null;
  const name = `${clipName(dub.clip)} (${DUB_LANGUAGES.find((l) => l.code === dub.targetLang)?.label ?? dub.targetLang}).mp4`;
  return [{ assetId: null, name, kind: "video", url, download: `/api/media/download?${new URLSearchParams({ src: url, name })}` }];
}

const dubClip: ActTool = {
  level: "approve",
  clients: ["web"],
  minTier: "pro",
  status: "Finding the clip…",
  declaration: {
    name: "dub_clip",
    description: `Translate a finished clip and dub it: the same voice, speaking another language. Languages: ${DUB_LANGUAGES.map((l) => l.label).join(", ")}. Priced by the clip's length; shows a card with the price, and runs only when they press it.`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        clipId: { type: SchemaType.STRING, description: "The clip's id, from another tool." },
        language: { type: SchemaType.STRING, description: "The language to dub into, by name." },
      },
      required: ["clipId", "language"],
    },
  },
  prepare: async (ctx, args) => {
    const id = str(args.clipId, 64);
    const clip = id ? await ownedClip(ctx.userId, id) : null;
    if (!clip) return { error: "No such clip on their account. Find it with list_projects or search_library first." };
    if (clip.status !== "ready" || !clip.videoUrl) return { error: "That clip hasn't finished rendering yet. It can be dubbed once it's ready." };
    const lang = pickLanguage(str(args.language, 40));
    if (!lang) return { error: `Dubbing doesn't have that language. It has: ${DUB_LANGUAGES.map((l) => l.label).join(", ")}.` };
    const busy = await prisma.clipDub.count({ where: { clipId: clip.id, targetLang: lang.code, status: { in: ["dubbing", "processing"] } } });
    if (busy) return { error: `A ${lang.label} dub of that clip is already being made.` };
    return { payload: { ids: [clip.id], language: lang.code } };
  },
  describe: async (ctx, p) => {
    const clip = await ownedClip(ctx.userId, p.ids[0]!);
    const lang = DUB_LANGUAGES.find((l) => l.code === p.language);
    const { dubPerMinute } = await getAutoClipPricing();
    return {
      kind: "dubClip",
      title: "Dub a clip",
      name: lang?.label ?? String(p.language),
      href: clip ? `/dashboard/projects/${encodeURIComponent(clip.projectId)}?preview=${encodeURIComponent(clip.id)}` : undefined,
      items: clip && clip.status === "ready" ? [{ id: clip.id, label: clipName(clip), cost: { credits: computeDubCost(clip.durationSec, dubPerMinute) }, facts: [{ key: "language", value: lang?.label ?? String(p.language) }, { key: "seconds", value: clock(clip.durationSec) }] }] : [],
    };
  },
  perform: async (ctx, p, approved) => {
    const id = p.ids[0]!;
    const clip = await ownedClip(ctx.userId, id);
    if (!clip || !ctx.req) return { items: { [id]: { state: "failed", note: "gone" } } };
    const { callRoute } = await import("../call-route");
    const { POST } = await import("@/app/api/projects/[id]/clips/[clipId]/dub/route");
    const r = await callRoute(POST, ctx.req, { path: `/api/projects/${clip.projectId}/clips/${clip.id}/dub`, params: { id: clip.projectId, clipId: clip.id }, body: { targetLang: p.language }, maxCredits: approved.credits });
    const why = r.overCap
      ? "The price changed since this card was made, so nothing was charged. Ask again for a new card."
      : r.status === 402 ? "There aren't enough AI credits for this any more. Nothing was charged."
      : typeof r.json.error === "string" ? r.json.error : undefined;
    const dub = r.json.dub as { id?: string } | undefined;
    if (r.status >= 400 || !dub?.id) return { items: { [id]: { state: "failed", note: "error", ...(why ? { why } : {}) } } };
    return { items: { [id]: { state: "done" } }, jobId: dub.id, href: `/dashboard/projects/${encodeURIComponent(clip.projectId)}?preview=${encodeURIComponent(clip.id)}` };
  },
  follow: followDub,
  files: dubFiles,
};

export const DUB_TOOLS: Record<string, Tool> = { dub_clip: dubClip };
export const DUB_LANGUAGE_PICK = pickLanguage;
