// Clipiro AI's switches (admin Ops → Flags). Unlike lib/flags.ts's on/off
// flags these can also be open to admins only, or to a share of users, which
// is how each release rolls out (PRD section 12, "Release steps").

import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import type { RequestClient } from "@/lib/request-client";

export const ASSISTANT_SWITCHES = {
  assistant: { label: "Clipiro AI, everywhere", detail: "The whole assistant, Android app included.", initial: { mode: "on" } },
  web: { label: "Clipiro AI on the web", detail: "The web chat. Needs the first switch too.", initial: { mode: "admins" } },
  actions: { label: "Actions", detail: "Renaming, organising and deleting from the web chat. Off: it only looks things up.", initial: { mode: "admins" } },
} as const satisfies Record<string, { label: string; detail: string; initial: Rollout }>;
export type AssistantSwitch = keyof typeof ASSISTANT_SWITCHES;
export const ASSISTANT_SWITCH_IDS = Object.keys(ASSISTANT_SWITCHES) as [AssistantSwitch, ...AssistantSwitch[]];

export const rolloutSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.enum(["off", "admins", "on"]) }).strict(),
  z.object({ mode: z.literal("percent"), percent: z.number().int().min(1).max(99) }).strict(),
]);
export type Rollout = z.infer<typeof rolloutSchema>;
export type SwitchMap = Record<AssistantSwitch, Rollout>;

const CONFIG_KEY = "assistant_switches";
const REDIS_KEY = "assistant_switches";

/** Each saved switch if it's valid, else its initial setting. */
function parse(raw: string | null | undefined): SwitchMap {
  let saved: Record<string, unknown> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === "object") saved = v as Record<string, unknown>;
  } catch {
    /* unreadable: the initial settings */
  }
  return Object.fromEntries(
    ASSISTANT_SWITCH_IDS.map((id) => {
      const r = rolloutSchema.safeParse(saved[id]);
      return [id, r.success ? r.data : ASSISTANT_SWITCHES[id].initial];
    }),
  ) as SwitchMap;
}

export async function getAssistantSwitches(): Promise<SwitchMap> {
  const cached = await redis.get(REDIS_KEY);
  if (cached) return parse(cached);
  const row = await prisma.config.findUnique({ where: { key: CONFIG_KEY } });
  const map = parse(row?.value);
  await redis.set(REDIS_KEY, JSON.stringify(map), "EX", 60);
  return map;
}

export async function setAssistantSwitch(id: AssistantSwitch, to: Rollout): Promise<SwitchMap> {
  // From the durable row, not the cache, so two quick changes can't undo each other.
  const row = await prisma.config.findUnique({ where: { key: CONFIG_KEY } });
  const map = { ...parse(row?.value), [id]: to };
  const value = JSON.stringify(map);
  await prisma.config.upsert({ where: { key: CONFIG_KEY }, update: { value }, create: { key: CONFIG_KEY, value } });
  await redis.del(REDIS_KEY);
  return map;
}

/** 0–99, always the same for one person and switch: raising the share only ever adds people. */
export const bucketOf = (id: AssistantSwitch, userId: string) => createHash("sha256").update(`${id}:${userId}`).digest().readUInt32BE(0) % 100;

export function isOpen(rollout: Rollout, id: AssistantSwitch, user: { userId: string; isAdmin: boolean }): boolean {
  if (rollout.mode === "on") return true;
  if (rollout.mode === "off") return false;
  return user.isAdmin || (rollout.mode === "percent" && bucketOf(id, user.userId) < rollout.percent);
}

/** Whether Clipiro AI may change things for this person (and not just look them up). */
export async function actionsOpenTo(user: { userId: string; isAdmin: boolean }): Promise<boolean> {
  const s = await getAssistantSwitches();
  return isOpen(s.assistant, "assistant", user) && isOpen(s.actions, "actions", user);
}

/** Whether this person can use the chat on `client` now. The only check the routes and the web's entry points use. */
export async function assistantOpenTo(user: { userId: string; isAdmin: boolean }, client: RequestClient): Promise<boolean> {
  const s = await getAssistantSwitches();
  return isOpen(s.assistant, "assistant", user) && (client !== "web" || isOpen(s.web, "web", user));
}
