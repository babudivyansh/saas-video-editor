import { Prisma, type AssistantAction } from "@prisma/client";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { getBalances } from "@/lib/credits";
import { logger } from "@/lib/logger";
import { getMinuteBalances } from "@/lib/minutes";
import { prisma } from "@/lib/prisma";
import { overflowCreditsFor } from "@/lib/plans/tiers";
import { blocked, findTool, TOOLS } from "./tools";
import { isActTool, type ActionOutcome, type ActionPayload, type ActionPlan, type ActTool, type Approved, type Followed, type Tool, type ToolContext, type ToolOutcome } from "./tools/types";

// Everything Clipiro AI changes goes through here (PRD section 6).
//
//   undo level      propose → runs at once → Undo for 24 hours
//   approve level   propose → a card, and nothing else → the person clicks →
//                   checked again → runs once
//
// The model can reach `proposeAction` and nothing else in this file. The click
// arrives on its own endpoint with the person's session; there is no tool for
// it, so no wording, in a message or hidden in a transcript, can stand in for it.

export const MAX_ITEMS = 10;
export const APPROVAL_MS = 15 * 60_000;
export const UNDO_MS = 24 * 60 * 60_000;
/** An action with no background job that is still "running" after this was cut off by a restart. */
const INTERRUPTED_MS = 5 * 60_000;

type Items = AssistantActionItem[];
const itemsOf = (row: AssistantAction) => row.items as unknown as Items;
const payloadOf = (row: AssistantAction) => row.payload as unknown as ActionPayload;
const json = (v: unknown) => v as Prisma.InputJsonValue;
const planItems = (plan: ActionPlan): Items => plan.items.map((i) => ({ id: i.id, label: i.label.slice(0, 200), ...(i.detail ? { detail: i.detail } : {}), ...(i.cost ? { cost: i.cost } : {}), ...(i.facts?.length ? { facts: i.facts } : {}) }));

/** An action as the card shows it. Never includes the payload or the undo data. */
export function toView(row: AssistantAction, extra: Partial<Pick<AssistantActionView, "progress" | "stage" | "short" | "notice" | "result" | "files" | "consent" | "items">> = {}, now = Date.now()): AssistantActionView {
  const expired = row.status === "pending" && row.expiresAt !== null && row.expiresAt.getTime() <= now;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    name: row.name,
    danger: row.danger,
    status: (expired ? "expired" : row.status) as AssistantActionView["status"],
    items: itemsOf(row),
    href: row.href,
    undoable: row.status === "done" && row.undo !== null && row.finishedAt !== null && now - row.finishedAt.getTime() < UNDO_MS,
    progress: null,
    short: null,
    notice: null,
    ...extra,
  };
}

// ── Asking ───────────────────────────────────────────────────────────────────

/** Handles a tool call that would change something. Undo-level runs now; approve-level only makes a card. */
export async function proposeAction(ctx: ToolContext, name: string, tool: ActTool, args: Record<string, unknown>): Promise<ToolOutcome> {
  const refusal = await blocked(ctx, tool);
  if (refusal) return { result: { error: refusal } };
  const ready = await tool.prepare(ctx, args);
  if ("error" in ready) return { result: { error: ready.error } };
  const { payload } = ready;
  if (payload.ids.length > MAX_ITEMS) return { result: { error: `At most ${MAX_ITEMS} at a time. Ask them which, or offer to do it in parts.` } };
  const plan = await tool.describe(ctx, payload);
  if (!plan.items.length) return { result: { error: "None of those exist on this person's account. Look them up first." } };

  const base = {
    userId: ctx.userId,
    tool: name,
    kind: plan.kind,
    title: plan.title,
    name: plan.name ?? null,
    danger: plan.danger ?? false,
    href: plan.href ?? null,
    payload: json({ ...payload, ids: plan.items.map((i) => i.id) }),
    items: json(planItems(plan)),
    client: ctx.client,
  };

  if (tool.level === "approve") {
    const row = await prisma.assistantAction.create({ data: { ...base, status: "pending", expiresAt: new Date(ctx.now.getTime() + APPROVAL_MS) } });
    const short = await shortfall(ctx.userId, itemsOf(row), tool);
    return {
      card: { type: "action", action: toView(row, { short, ...(tool.consent ? { consent: true } : {}) }) },
      result: {
        ...(ready.note ? { check: ready.note } : {}),
        waiting: plan.title,
        items: plan.items.map((i) => i.label),
        note: `NOT done. They see a card with a button, and it happens only if they press it. Typing "yes" doesn't count. Say what the card is for in one short sentence; don't claim anything happened.${short ? " They don't have enough for it; the card says so and how to go on." : ""}${tool.consent ? " The card also asks them to tick that they have the right to use both faces." : ""}`,
      },
    };
  }

  const row = await prisma.assistantAction.create({ data: { ...base, status: "running", startedAt: new Date() } });
  const done = await finish(ctx, row, tool);
  const ok = done.items.filter((i) => i.state === "done").map((i) => i.label);
  return {
    card: { type: "action", action: done },
    result: ok.length
      ? { done: plan.title, items: ok, ...(ok.length < done.items.length ? { notDone: done.items.filter((i) => i.state !== "done").map((i) => i.label) } : {}), note: "Done. The card shows it, with an Undo button." }
      : { error: "That didn't work, and nothing was changed." },
  };
}

// ── Running ──────────────────────────────────────────────────────────────────

/** Performs a row already claimed as "running", and records how it went. */
async function finish(ctx: ToolContext, row: AssistantAction, tool: ActTool, approved: Approved = { minutes: 0, credits: 0 }): Promise<AssistantActionView> {
  let out: ActionOutcome;
  try {
    out = await tool.perform(ctx, payloadOf(row), approved);
  } catch (e) {
    logger.error("assistant", `action ${row.tool} ${row.id} failed`, e);
    out = { items: {} };
  }
  const items: Items = itemsOf(row).map((i) => ({ ...i, ...(out.items[i.id] ?? { state: "failed" as const, note: "error" as const }) }));
  const worked = items.some((i) => i.state === "done");
  const going = worked && !!out.jobId;
  const updated = await prisma.assistantAction.update({
    where: { id: row.id },
    data: {
      items: json(items),
      status: going ? "running" : worked ? "done" : "failed",
      jobId: out.jobId ?? null,
      undo: worked && tool.level === "undo" && out.undo != null ? json(out.undo) : Prisma.DbNull,
      ...(out.href ? { href: out.href } : {}),
      ...(going ? {} : { finishedAt: new Date() }),
    },
  });
  return going ? followed(updated, {}, tool) : toView(updated);
}

const costOf = (items: Items): Approved => items.reduce((s, i) => ({ minutes: s.minutes + (i.cost?.minutes ?? 0), credits: s.credits + (i.cost?.credits ?? 0) }), { minutes: 0, credits: 0 });

/** What an action costs against what they have, if it's more. */
async function shortfall(userId: string, items: Items, tool: ActTool): Promise<AssistantActionView["short"]> {
  const need = costOf(items);
  if (need.minutes > 0) {
    const have = (await getMinuteBalances(userId)).total;
    if (have < need.minutes) {
      const gapCredits = overflowCreditsFor(need.minutes - have);
      const payable = tool.creditsCoverMinutes && (await getBalances(userId)).total >= gapCredits + need.credits;
      return { unit: "minutes", need: need.minutes, have, ...(payable ? { gapCredits } : {}) };
    }
  }
  if (need.credits > 0) {
    const have = (await getBalances(userId)).total;
    if (have < need.credits) return { unit: "credits", need: need.credits, have };
  }
  return null;
}

const load = (userId: string, id: string) => prisma.assistantAction.findFirst({ where: { id, userId } });
const sameItem = (a: Items[number], b: Items[number] | undefined) =>
  !!b && a.label === b.label && (a.cost?.minutes ?? 0) === (b.cost?.minutes ?? 0) && (a.cost?.credits ?? 0) === (b.cost?.credits ?? 0) && JSON.stringify(a.facts ?? []) === JSON.stringify(b.facts ?? []);

export type ActionAnswer = { ok: true; action: AssistantActionView } | { ok: false; status: number; error: string; code: string };
const refuse = (status: number, error: string, code: string): ActionAnswer => ({ ok: false, status, error, code });
const missing = () => refuse(404, "That's no longer here.", "not_found");
const answer = async (userId: string, id: string, extra?: Parameters<typeof toView>[1]): Promise<ActionAnswer> => {
  const row = await load(userId, id);
  return row ? { ok: true, action: await followed(row, extra) } : missing();
};

/**
 * The click. `keep` is the rows left on the card; the rest were removed.
 * `gapCredits` is what they agreed to pay for missing Clip Minutes: the figure
 * on the button, so it can't have grown since.
 * Pressing twice runs it once: the second press gets the first one's result.
 */
export async function confirmAction(ctx: ToolContext, id: string, { keep, gapCredits, consent }: { keep?: string[]; gapCredits?: number; consent?: boolean } = {}, tools?: Record<string, Tool>): Promise<ActionAnswer> {
  const row = await load(ctx.userId, id);
  if (!row) return missing();
  if (row.status !== "pending" || (row.expiresAt && row.expiresAt.getTime() <= ctx.now.getTime())) return { ok: true, action: await followed(row) };
  const tool = findTool(ctx, row.tool, tools);
  if (!tool || !isActTool(tool) || tool.level !== "approve") return refuse(409, "Clipiro AI can't do that right now.", "unavailable");
  const refusal = await blocked(ctx, tool);
  if (refusal) return refuse(403, refusal, "blocked");
  if (tool.consent && consent !== true) return refuse(400, "Tick the box to confirm you have the right to use these faces.", "consent");

  const shown = itemsOf(row);
  const kept = keep ? shown.filter((i) => keep.includes(i.id)) : shown;
  if (!kept.length) return refuse(400, "Nothing is left to do.", "empty");
  const payload: ActionPayload = { ...payloadOf(row), ids: kept.map((i) => i.id) };

  // Look again: since the card was drawn something may have been renamed,
  // deleted or re-priced. Then they're shown the new card, and asked again.
  const plan = await tool.describe(ctx, payload);
  const now = planItems(plan);
  if (!now.length) {
    await prisma.assistantAction.updateMany({
      where: { id, userId: ctx.userId, status: "pending" },
      data: { status: "failed", items: json(kept.map((i) => ({ ...i, state: "failed", note: "gone" }))), finishedAt: new Date() },
    });
    return answer(ctx.userId, id);
  }
  if (kept.length !== now.length || !kept.every((i) => sameItem(i, now.find((n) => n.id === i.id)))) {
    await prisma.assistantAction.updateMany({
      where: { id, userId: ctx.userId, status: "pending" },
      data: { items: json(now), title: plan.title, name: plan.name ?? null, payload: json({ ...payload, ids: now.map((i) => i.id) }), expiresAt: new Date(ctx.now.getTime() + APPROVAL_MS) },
    });
    return answer(ctx.userId, id, { notice: "changed" });
  }
  const short = await shortfall(ctx.userId, kept, tool);
  const gap = short?.gapCredits !== undefined && gapCredits !== undefined && short.gapCredits <= gapCredits ? short.gapCredits : 0;
  if (short && !gap) return { ok: true, action: toView(row, { short }) };
  const approved = costOf(kept);
  approved.credits += gap;
  // The card keeps showing what it really took: every minute they had, and the credits.
  if (short && gap) kept[0] = { ...kept[0]!, cost: { minutes: short.have, credits: approved.credits } };

  // Only one press gets past this line, however many arrive together.
  const claimed = await prisma.assistantAction.updateMany({
    where: { id, userId: ctx.userId, status: "pending", expiresAt: { gt: new Date() } },
    data: { status: "running", startedAt: new Date(), payload: json(payload), items: json(kept) },
  });
  if (claimed.count !== 1) return answer(ctx.userId, id);
  const fresh = await load(ctx.userId, id);
  return fresh ? { ok: true, action: await finish(ctx, fresh, tool, approved) } : missing();
}

/** Drops an action nobody has pressed yet. Anything later is simply shown as it is. */
export async function cancelAction(userId: string, id: string): Promise<ActionAnswer> {
  await prisma.assistantAction.updateMany({ where: { id, userId, status: "pending" }, data: { status: "cancelled", finishedAt: new Date() } });
  return answer(userId, id);
}

/** Reverses an undo-level change, once, within a day. Works even after actions are switched off. */
export async function undoAction(ctx: ToolContext, id: string, tools?: Record<string, Tool>): Promise<ActionAnswer> {
  const row = await load(ctx.userId, id);
  if (!row) return missing();
  if (!toView(row).undoable) return { ok: true, action: await followed(row) };
  const tool = findTool({ ...ctx, canAct: true }, row.tool, tools);
  if (!tool || !isActTool(tool) || !tool.undo) return refuse(409, "That can't be undone any more.", "unavailable");

  const claimed = await prisma.assistantAction.updateMany({ where: { id, userId: ctx.userId, status: "done" }, data: { status: "undone", undoneAt: new Date() } });
  if (claimed.count !== 1) return answer(ctx.userId, id);
  let restored = 0;
  let broke = false;
  try {
    restored = await tool.undo(ctx, row.undo as Parameters<NonNullable<ActTool["undo"]>>[1]);
  } catch (e) {
    logger.error("assistant", `undo of ${row.tool} ${id} failed`, e);
    broke = true;
  }
  if (restored > 0) return answer(ctx.userId, id);
  // Nothing was put back, so it isn't "undone". After an error they can try
  // again; if everything has been changed since, there's nothing left to undo.
  await prisma.assistantAction.update({ where: { id }, data: { status: "done", undoneAt: null, ...(broke ? {} : { undo: Prisma.DbNull }) } });
  return answer(ctx.userId, id, { notice: broke ? "undo_failed" : "undo_changed" });
}

// ── Following ────────────────────────────────────────────────────────────────

/** The row as it stands now, with a background job's progress, and saved once that has ended. */
async function followed(row: AssistantAction, extra: Parameters<typeof toView>[1] = {}, known?: ActTool): Promise<AssistantActionView> {
  const registered = Object.hasOwn(TOOLS, row.tool) ? TOOLS[row.tool] : undefined;
  const tool = known ?? (registered && isActTool(registered) ? registered : undefined);
  const ended = async (r: AssistantAction) => {
    if (r.status !== "done" || !r.jobId) return extra;
    return {
      ...extra,
      ...(tool?.result ? { result: await tool.result(r.userId, r.jobId, itemsOf(r)) } : {}),
      ...(tool?.files ? { files: await tool.files(r.userId, r.jobId) } : {}),
    };
  };
  if (row.status === "pending" && tool?.consent) extra = { consent: true, ...extra };
  if (row.status === "pending" && tool && extra.short === undefined) {
    const view = toView(row, extra);
    return view.status === "pending" ? { ...view, short: await shortfall(row.userId, view.items, tool) } : view;
  }
  if (row.status !== "running") return toView(row, await ended(row));
  const close = async (status: "done" | "failed", note?: AssistantActionItem["note"], rows?: Items) => {
    const items = rows ?? itemsOf(row).map((i) => (status === "failed" && i.state !== "skipped" ? { ...i, state: "failed" as const, ...(note ? { note } : {}) } : i));
    await prisma.assistantAction.updateMany({ where: { id: row.id, status: "running" }, data: { status, items: json(items), finishedAt: new Date() } });
    const now = { ...row, status, items: items as unknown as Prisma.JsonValue, finishedAt: new Date() };
    return toView(now, await ended(now));
  };
  if (!row.jobId) {
    const since = (row.startedAt ?? row.createdAt).getTime();
    return Date.now() - since > INTERRUPTED_MS ? close("failed", "interrupted") : toView(row, extra);
  }
  if (tool?.follow) {
    const f: Followed = await tool.follow(row.userId, row.jobId, itemsOf(row));
    if (f.status !== "running") return close(f.status, undefined, f.items);
    return toView(row, { ...extra, progress: f.progress ?? 0, ...(f.stage ? { stage: f.stage } : {}), ...(f.items ? { items: f.items } : {}) });
  }
  // Loaded only when there is a job: it brings the upload queues with it, and
  // importing those starts their workers.
  const { readJob } = await import("@/lib/mobile/jobs");
  const job = await readJob(row.userId, row.jobId, { statusesV2: true });
  if (!job) return close("failed", "gone");
  if (job.status === "done") return close("done");
  if (job.status === "failed" || job.status === "cancelled" || job.status === "expired") return close("failed", "error");
  return toView(row, { ...extra, progress: job.progress });
}

export const readAction = (userId: string, id: string): Promise<ActionAnswer> => answer(userId, id);

/** The current state of every action card in a conversation, by action id. */
export async function readActions(userId: string, ids: string[]): Promise<Map<string, AssistantActionView>> {
  if (!ids.length) return new Map();
  const rows = await prisma.assistantAction.findMany({ where: { userId, id: { in: ids } } });
  return new Map(await Promise.all(rows.map(async (r) => [r.id, await followed(r)] as const)));
}
