import type { FunctionDeclaration } from "@google/generative-ai";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isFeatureUnderMaintenance } from "@/lib/feature-maintenance";
import { FEATURE_MAINTENANCE_MESSAGE, isMaintenanceFeatureId } from "@/lib/feature-maintenance-registry";
import { PLAN_NAME, tierAtLeast } from "@/lib/plans/tiers";
import { ACCOUNT_TOOLS } from "./account";
import { ANALYTICS_TOOLS } from "./analytics";
import { AUTOCLIP_TOOLS } from "./autoclip";
import { CAPTION_TOOLS } from "./captions";
import { CHANGE_CLIPS_TOOLS } from "./change-clips";
import { DELETE_TOOLS } from "./delete";
import { MAKE_CLIPS_TOOLS } from "./make-clips";
import { MEDIA_TOOLS } from "./media";
import { DUB_TOOLS } from "./dub";
import { BRAND_TOOLS } from "./brand";
import { PREFERENCE_TOOLS } from "./preferences";
import { STUDIO_TOOLS } from "./studio";
import { EDITOR_TOOLS } from "./editor";
import { NAVIGATE_TOOLS } from "./navigate";
import { ORGANISE_TOOLS } from "./organise";
import { POSTING_TOOLS } from "./posting";
import { POST_TOOLS } from "./posts";
import { PROJECT_TOOLS } from "./projects";
import { isActTool, TOOL_LEVELS, type ReadTool, type Tool, type ToolContext, type ToolOutcome } from "./types";

// Every tool Clipiro AI can call, one file per product area. The model only
// picks a tool and fills in its arguments. Whether it may run is decided here,
// on the server, for every call.

/** Joins the area files, refusing a tool that is named wrongly or doesn't say what it needs. */
export function buildRegistry(...areas: Record<string, Tool>[]): Record<string, Tool> {
  const all: Record<string, Tool> = {};
  for (const area of areas) {
    for (const [name, tool] of Object.entries(area)) {
      if (name in all) throw new Error(`Assistant tool "${name}" is registered twice`);
      if (tool.declaration.name !== name) throw new Error(`Assistant tool "${name}" is declared as "${tool.declaration.name}"`);
      if (!TOOL_LEVELS.includes(tool.level)) throw new Error(`Assistant tool "${name}" has no level`);
      if (isActTool(tool) && (tool.level === "undo") !== !!tool.undo) throw new Error(`Assistant tool "${name}" is level "${tool.level}" but ${tool.undo ? "has" : "has no"} undo`);
      if (tool.feature && !isMaintenanceFeatureId(tool.feature)) throw new Error(`Assistant tool "${name}" has an unknown feature "${tool.feature}"`);
      all[name] = tool;
    }
  }
  return all;
}

export const TOOLS = buildRegistry(PROJECT_TOOLS, CAPTION_TOOLS, POSTING_TOOLS, AUTOCLIP_TOOLS, NAVIGATE_TOOLS, ACCOUNT_TOOLS, ORGANISE_TOOLS, MAKE_CLIPS_TOOLS, CHANGE_CLIPS_TOOLS, POST_TOOLS, ANALYTICS_TOOLS, MEDIA_TOOLS, DUB_TOOLS, BRAND_TOOLS, PREFERENCE_TOOLS, STUDIO_TOOLS, EDITOR_TOOLS, DELETE_TOOLS);

type Who = Pick<ToolContext, "client" | "canAct"> & { isAdmin?: boolean };
/** A tool that changes something doesn't exist for someone actions are switched off for. */
const offeredTo = (tool: Tool, ctx: Who) =>
  (!tool.clients || tool.clients.includes(ctx.client)) &&
  (ctx.canAct ? !(tool.onlyWithoutActions && ctx.client === "web") : !isActTool(tool)) &&
  (!tool.hiddenUntil || tool.hiddenUntil() || !!ctx.isAdmin);

/** What the model is told about: only what this client can show. */
export function declarationsFor(ctx: Who, tools: Record<string, Tool> = TOOLS, only?: (name: string) => boolean): FunctionDeclaration[] {
  return Object.entries(tools).filter(([name, t]) => offeredTo(t, ctx) && (!only || only(name))).map(([, t]) => t.declaration);
}

/** The tool by that name, if this client has it. */
export function findTool(ctx: Who, name: string, tools: Record<string, Tool> = TOOLS): Tool | undefined {
  const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
  return tool && offeredTo(tool, ctx) ? tool : undefined;
}

/** The same test as the Social Tracker's routes (requireSubscriber in lib/auth.ts). */
async function subscribed(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { subscriptionEndsAt: true } });
  return !!user?.subscriptionEndsAt && user.subscriptionEndsAt > new Date();
}

/**
 * Why this tool may not be used now, or null. These calls don't pass through
 * proxy.ts, so its per-feature maintenance switch is checked here.
 */
export async function blocked(ctx: ToolContext, tool: Tool): Promise<string | null> {
  if (isActTool(tool) && !ctx.canAct) return "Clipiro AI can't change anything right now.";
  if (tool.feature && !ctx.isAdmin && (await isFeatureUnderMaintenance(tool.feature))) return FEATURE_MAINTENANCE_MESSAGE;
  if (tool.needsSubscription && !(await subscribed(ctx.userId))) return "Posting from Clipiro is on paid plans. Call open_page billing-plans.";
  if (tool.minTier && !tierAtLeast(await getUserTier(ctx.userId), tool.minTier)) {
    return ctx.client === "android" ? "That isn't available on this person's plan." : `That needs the ${PLAN_NAME[tool.minTier]} plan or higher.`;
  }
  return null;
}

/**
 * Runs a tool that only looks things up, if it may run now. A tool that changes
 * something has no `run` at all; it goes through ../actions.ts.
 */
export async function runTool(ctx: ToolContext, tool: ReadTool, args: Record<string, unknown>): Promise<ToolOutcome> {
  const refusal = await blocked(ctx, tool);
  return refusal ? { result: { error: refusal } } : tool.run(ctx, args);
}
