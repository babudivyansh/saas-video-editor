import type { FunctionDeclaration } from "@google/generative-ai";
import type { NextRequest } from "next/server";
import type { AssistantActionItem, AssistantCard } from "@clipiro/shared";
import type { TierId } from "@/lib/plans/tiers";
import type { RequestClient } from "@/lib/request-client";

/**
 * What has to happen before a tool may act (PRD section 5):
 *   read    looks things up or writes words; runs at once
 *   undo    a small change that can be reversed; runs at once, with Undo
 *   approve spends, posts, deletes or affects others; runs only on a click
 * Security, payments and the account have no level: they get no tool at all,
 * only a link to the screen where the person does it.
 */
export const TOOL_LEVELS = ["read", "undo", "approve"] as const;
export type ToolLevel = (typeof TOOL_LEVELS)[number];

export interface ToolContext {
  /** Always from the session, never from the model. */
  userId: string;
  /** The person's time zone, for "best time" and dates. */
  tz: string;
  now: Date;
  client: RequestClient;
  /** Admins keep using a feature that is in maintenance, to test it. */
  isAdmin: boolean;
  /** Actions are switched on for this person (lib/assistant/switches.ts). Without it only `read` tools exist. */
  canAct: boolean;
  /** The person's own request, for an action that runs one of the web's routes (../call-route.ts). */
  req?: NextRequest;
}

export interface ToolOutcome {
  /** Goes back to the model. */
  result: Record<string, unknown>;
  /** Goes to the person. */
  card?: AssistantCard;
}

interface ToolBase {
  declaration: FunctionDeclaration;
  /** Shown while it runs ("Looking at your projects…"). */
  status: string;
  /** Its id in lib/feature-maintenance-registry.ts, when it starts work for one. */
  feature?: string;
  /** Lowest plan that may use it. Omit for everyone. */
  minTier?: TierId;
  /** Clients that can show its card. Omit for all. */
  clients?: readonly RequestClient[];
}

export interface ReadTool extends ToolBase {
  level: "read";
  run: (ctx: ToolContext, args: Record<string, unknown>) => Promise<ToolOutcome>;
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
/** What an action will work on, worked out once from the model's arguments and then stored. */
export type ActionPayload = { ids: string[] } & { [key: string]: Json };

export interface ActionPlan {
  /** Names the card's text in every language (messages/*.json, Assistant.action.<kind>). */
  kind: string;
  /** The same in English, for the model and for a page too old to know `kind`. */
  title: string;
  /** The value in the title, if it has one: a new name, a folder, a tag. */
  name?: string;
  /** One per payload id that still exists and is theirs, in order. */
  items: Pick<AssistantActionItem, "id" | "label" | "detail" | "cost">[];
  /** It can't be undone by anyone: the card turns red. */
  danger?: boolean;
  /** Where the person can do it by hand instead: the card's Change button. */
  href?: string;
}

export interface ActionOutcome {
  /** What became of each payload id. One left out counts as failed. */
  items: Record<string, { state: "done" | "failed" | "skipped"; note?: AssistantActionItem["note"] }>;
  /** What `undo` needs. Null when there is nothing to put back. */
  undo?: Json;
  /** It goes on in the background: a lib/mobile/jobs.ts job id, followed until it ends. */
  jobId?: string;
  /** Where the result is. */
  href?: string;
}

/**
 * A tool that changes something. The model can only fill in `prepare`'s
 * arguments. Everything after that works from the stored payload, so what runs
 * is what the person was shown. ../actions.ts is the only caller.
 */
export interface ActTool extends ToolBase {
  level: "undo" | "approve";
  /** Reads the model's arguments into a payload, or says what's wrong with them. Changes nothing. */
  prepare: (ctx: ToolContext, args: Record<string, unknown>) => Promise<{ payload: ActionPayload } | { error: string }>;
  /** What it would do right now. Asked again at the click, to catch anything that changed. Changes nothing. */
  describe: (ctx: ToolContext, payload: ActionPayload) => Promise<ActionPlan>;
  perform: (ctx: ToolContext, payload: ActionPayload) => Promise<ActionOutcome>;
  /**
   * Puts things back, leaving alone whatever has been changed since. Returns
   * how many it restored. Required for `undo` tools, never set for others.
   */
  undo?: (ctx: ToolContext, data: Json) => Promise<number>;
}

export type Tool = ReadTool | ActTool;
export const isActTool = (tool: Tool): tool is ActTool => tool.level !== "read";
