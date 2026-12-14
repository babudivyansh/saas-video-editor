import type { FunctionDeclaration } from "@google/generative-ai";
import type { AssistantCard } from "@clipiro/shared";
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
}

export interface ToolOutcome {
  /** Goes back to the model. */
  result: Record<string, unknown>;
  /** Goes to the person. */
  card?: AssistantCard;
}

export interface Tool {
  declaration: FunctionDeclaration;
  level: ToolLevel;
  /** Shown while it runs ("Looking at your projects…"). */
  status: string;
  /** Its id in lib/feature-maintenance-registry.ts, when it starts work for one. */
  feature?: string;
  /** Lowest plan that may use it. Omit for everyone. */
  minTier?: TierId;
  /** Clients that can show its card. Omit for all. */
  clients?: readonly RequestClient[];
  run: (ctx: ToolContext, args: Record<string, unknown>) => Promise<ToolOutcome>;
}
