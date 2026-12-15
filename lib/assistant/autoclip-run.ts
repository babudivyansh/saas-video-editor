import { CLIP_LENGTHS, type AssistantActionItem } from "@clipiro/shared";
import { PATCH as patchProject } from "@/app/api/projects/[id]/route";
import { POST as createProject } from "@/app/api/projects/route";
import { getUserTier } from "@/lib/auth";
import type { RunQuote } from "@/lib/autoclip-minutes";
import { startAutoClipRun } from "@/lib/autoclip-start";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { markQuestComplete } from "@/lib/quests";
import { rateLimit } from "@/lib/rate-limit";
import { runProgress } from "@/lib/run-progress";
import { getUrlImportState, startUrlImport } from "@/lib/url-import-jobs";
import { callRoute } from "./call-route";
import type { RunChoices } from "./tools/make-clips";
import type { Followed, ToolContext } from "./tools/types";

// Starts the AutoClip run someone approved in the chat, and says how it's
// going. Loaded only then (tools/make-clips.ts): importing this starts the
// render queue's worker.
//
// The run goes through the same start, charge and refund as the AutoClip page.
// What differs is the quote: the run may never take more than the card said.

type Started = { projectId: string } | { error: string };
const GENERIC = "It couldn't be started. Nothing was charged.";

/** The start's refusals, in words for the card. */
function refusal(body: Record<string, unknown>): string {
  if (body.error === "insufficient_minutes") return `This needs ${body.required} Clip Minutes and you have ${body.balance}. Nothing was charged.`;
  if (body.error === "template_locked") return "That caption style is on a higher plan. Nothing was charged.";
  return typeof body.error === "string" && body.error.includes(" ") ? body.error : GENERIC;
}

async function run(userId: string, projectId: string, c: RunChoices, quote: RunQuote): Promise<string | null> {
  const length = CLIP_LENGTHS.find((l) => l.id === c.length)!;
  const r = await startAutoClipRun(
    userId,
    {
      projectId,
      minDuration: length.min,
      maxDuration: length.max,
      clipCount: c.count,
      aspectRatio: c.shape,
      instructions: c.focus,
      captionTemplateId: c.captions,
      speakerMode: c.layout,
      animatedCaptions: true, // as the AutoClip page always sends
      allowCreditOverflow: quote.credits > 0,
    },
    { quote },
  );
  if (r.status !== 200) return refusal(r.body);
  void markQuestComplete(userId, "first-clip");
  return null;
}

/** A project for a run that never started holds nothing of theirs: the video itself is in Assets. */
const dropShell = (userId: string, projectId: string) => prisma.project.deleteMany({ where: { id: projectId, userId, status: "draft" } }).catch((e: unknown) => logger.warn("assistant", "could not remove an unstarted project", { projectId, reason: String(e) }));

async function newProject(ctx: ToolContext, title: string): Promise<Started> {
  if (!ctx.req) return { error: GENERIC };
  const r = await callRoute(createProject, ctx.req, { path: "/api/projects", body: { title: title.slice(0, 200) || "New AutoClip", productType: "auto-clip" } });
  const id = (r.json.project as { id?: string } | undefined)?.id;
  return r.status < 400 && id ? { projectId: id } : { error: typeof r.json.error === "string" ? r.json.error : GENERIC };
}

export async function startFromAsset(ctx: ToolContext, a: { assetId: string; choices: RunChoices; quote: RunQuote }): Promise<Started> {
  const asset = await prisma.asset.findFirst({ where: { id: a.assetId, userId: ctx.userId, kind: "video", archivedAt: null }, select: { name: true, url: true } });
  if (!asset) return { error: "That video is no longer in your Assets." };
  const made = await newProject(ctx, asset.name);
  if ("error" in made) return made;
  const { projectId } = made;
  // The same step the pages take: it also ties the project to the file.
  const attached = await callRoute(patchProject, ctx.req!, { path: `/api/projects/${projectId}`, method: "PATCH", body: { uploadedVideoUrl: asset.url }, params: { id: projectId } });
  const problem = attached.status < 400 ? await run(ctx.userId, projectId, a.choices, a.quote) : GENERIC;
  if (!problem) return made;
  await dropShell(ctx.userId, projectId);
  return { error: problem };
}

/** Brings the video in, then starts the run. Returns at once: both go on after the press. */
export async function startFromLink(ctx: ToolContext, a: { link: string; title: string; choices: RunChoices; quote: RunQuote }): Promise<Started> {
  // As tight as the page's own import: each one can pull gigabytes through the server.
  if (!(await rateLimit(`assistant:import:${ctx.userId}`, 5, 300)).allowed) return { error: "That's a lot of links at once. Try again in a few minutes." };
  const made = await newProject(ctx, a.title);
  if ("error" in made) return made;
  const { projectId } = made;
  const { userId } = ctx;
  await startUrlImport({
    url: a.link,
    userId,
    projectId,
    tier: await getUserTier(userId),
    afterImport: () => run(userId, projectId, a.choices, a.quote),
    onFailed: async (why) => {
      await dropShell(userId, projectId);
      // They may have left the chat long ago.
      await notify({ userId, type: "autoclip_render_failed", title: "Your clips couldn't be started", body: why, href: "/dashboard/assistant" });
    },
  });
  return made;
}

/** Nothing is ticked off until it has finished. */
const waiting = (items: AssistantActionItem[]) => items.map(({ state: _state, ...i }): AssistantActionItem => i);

/** How the run is going. Each stage takes its own part of the bar, so it only moves forward. */
export async function followRun(userId: string, projectId: string, items: AssistantActionItem[]): Promise<Followed> {
  const failed = (why: string): Followed => ({ status: "failed", items: items.map((i) => ({ ...i, state: "failed", note: "error", why })) });
  const p = await prisma.project.findFirst({ where: { id: projectId, userId }, select: { status: true, progress: true, failureReason: true, uploadedVideoUrl: true, clips: { select: { status: true, progress: true } } } });

  if (!p || p.status === "draft") {
    // Still bringing the video in, or it never got further than that.
    const state = await getUrlImportState(projectId);
    if (state?.userId === userId) {
      if (state.state === "failed") {
        if (p) await dropShell(userId, projectId);
        return failed(state.error);
      }
      if (p && state.state === "running") return { status: "running", progress: 3, stage: "importing", items: waiting(items) };
    }
    return failed(p ? "It was cut off before it started. Nothing was charged." : "The project was deleted.");
  }
  switch (p.status) {
    case "completed":
      return { status: "done", items };
    case "failed":
      return failed(p.failureReason ?? "It didn't work. Anything it used has been returned.");
    case "rendering":
      return { status: "running", progress: 40 + Math.round(runProgress(p.clips) * 0.59), stage: "rendering", items: waiting(items) };
    default:
      return { status: "running", progress: 5 + Math.round(Math.max(0, Math.min(100, p.progress)) * 0.35), stage: "analyzing", items: waiting(items) };
  }
}
