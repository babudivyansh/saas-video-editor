import { ASSISTANT_DAILY, ASSISTANT_KEEP_DAYS, ASSISTANT_MONTHLY_PAID, assistantCardSchema, type AssistantCard, type AssistantMessage } from "@clipiro/shared";
import type { Prisma } from "@prisma/client";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import type { RequestClient } from "@/lib/request-client";
import { readActions } from "./actions";
import type { RunUsage } from "./run";

// Clipiro AI's conversation (one per person, shared by the web and the app),
// its allowance (20 messages a day on Free; 100 a day and 1,500 a month on
// paid plans) and what each reply cost.

const DAY_MS = 86_400_000;
const HISTORY_LIMIT = 60;

type Row = { id: string; role: string; text: string; cards: Prisma.JsonValue; createdAt: Date };

export function toMessage(r: Row): AssistantMessage {
  // One at a time: a card from before a shape changed drops out alone.
  const cards = (Array.isArray(r.cards) ? r.cards : []).flatMap((c) => {
    const card = assistantCardSchema.safeParse(c);
    return card.success ? [card.data] : [];
  });
  return {
    id: r.id,
    role: r.role === "user" ? "user" : "assistant",
    text: r.text,
    createdAt: r.createdAt.toISOString(),
    ...(cards.length ? { cards } : {}),
  };
}

/** Action cards as they stand now, not as they were when the reply was written. One whose action is gone drops out. */
async function withActions(userId: string, messages: AssistantMessage[]): Promise<AssistantMessage[]> {
  const ids = messages.flatMap((m) => (m.cards ?? []).flatMap((c) => (c.type === "action" ? [c.action.id] : [])));
  if (!ids.length) return messages;
  const now = await readActions(userId, ids);
  return messages.map((m) => {
    if (!m.cards) return m;
    const { cards, ...rest } = m;
    const kept = cards.flatMap((c): AssistantCard[] => {
      if (c.type !== "action") return [c];
      const action = now.get(c.action.id);
      return action ? [{ type: "action", action }] : [];
    });
    return kept.length ? { ...rest, cards: kept } : rest;
  });
}

/** The conversation, oldest first: the last HISTORY_LIMIT messages within ASSISTANT_KEEP_DAYS. */
export async function history(userId: string): Promise<AssistantMessage[]> {
  const since = new Date(Date.now() - ASSISTANT_KEEP_DAYS * DAY_MS);
  const rows = await prisma.assistantMessage.findMany({
    where: { userId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });
  return withActions(userId, rows.reverse().map(toMessage));
}

export async function save(userId: string, role: "user" | "assistant", text: string, cards: AssistantCard[] = []): Promise<AssistantMessage> {
  const row = await prisma.assistantMessage.create({
    data: { userId, role, text, ...(cards.length ? { cards: cards as unknown as Prisma.InputJsonValue } : {}) },
  });
  return toMessage(row);
}

/** "New chat". */
export async function clear(userId: string): Promise<void> {
  await prisma.assistantMessage.deleteMany({ where: { userId } });
}

/** Drops this person's messages past the keep window (cheap; run on send). */
export async function prune(userId: string): Promise<void> {
  await prisma.assistantMessage.deleteMany({ where: { userId, createdAt: { lt: new Date(Date.now() - ASSISTANT_KEEP_DAYS * DAY_MS) } } });
}

// ── Allowance ────────────────────────────────────────────────────────────────

const DAY_SEC = DAY_MS / 1000;
const MONTH_SEC = 30 * DAY_SEC;
const dayKey = (userId: string) => `assistant:day:${userId}`;
const monthKey = (userId: string) => `assistant:month:${userId}`;

export interface Allowance {
  day: number;
  /** Null on the free plan, whose daily limit is low enough alone. */
  month: number | null;
}

export async function allowanceOf(userId: string): Promise<Allowance> {
  return (await getUserTier(userId)) === "free" ? { day: ASSISTANT_DAILY.free, month: null } : { day: ASSISTANT_DAILY.paid, month: ASSISTANT_MONTHLY_PAID };
}

/** Messages this person can still send now: what's left today, or this month if that's less. */
export async function remaining(userId: string, allowance?: Allowance): Promise<{ remaining: number; limit: number }> {
  const max = allowance ?? (await allowanceOf(userId));
  const [day, month] = await Promise.all([redis.get(dayKey(userId)), max.month === null ? null : redis.get(monthKey(userId))]);
  const left = Math.min(max.day - Number(day ?? 0), max.month === null ? Infinity : max.month - Number(month ?? 0));
  return { remaining: Math.max(0, left), limit: max.day };
}

/** Takes one message; says which limit refused it. Each window runs from its first message. */
export async function takeMessage(userId: string, max: Allowance): Promise<"ok" | "day" | "month"> {
  if ((await redis.incrWithExpire(dayKey(userId), DAY_SEC)) > max.day) {
    await redis.decrFloor(dayKey(userId));
    return "day";
  }
  // Counted on the free plan too, so upgrading mid-month starts from the truth.
  if ((await redis.incrWithExpire(monthKey(userId), MONTH_SEC)) > (max.month ?? Infinity)) {
    await giveBack(userId);
    return "month";
  }
  return "ok";
}

/** Gives a message back (the reply failed before anything was written). */
export async function giveBack(userId: string): Promise<void> {
  await Promise.all([redis.decrFloor(dayKey(userId)), redis.decrFloor(monthKey(userId))]);
}

// ── One reply at a time ──────────────────────────────────────────────────────

const busyKey = (userId: string) => `assistant:busy:${userId}`;

/** Claims this person's one running reply; false when another is still being written. */
export const claimReply = (userId: string, forSec: number) => redis.setNx(busyKey(userId), "1", forSec);
export const releaseReply = async (userId: string) => void (await redis.del(busyKey(userId)));

// ── Cost ─────────────────────────────────────────────────────────────────────

/** One row per reply, failed ones included. Numbers only: never what was said. */
export async function recordReply(userId: string, client: RequestClient, outcome: "done" | "stopped" | "failed", u: RunUsage): Promise<void> {
  await prisma.assistantReply.create({
    data: { userId, client, outcome, model: u.model, rounds: u.rounds, tools: u.tools, inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd },
  });
}
