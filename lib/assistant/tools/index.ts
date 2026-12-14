import type { FunctionDeclaration } from "@google/generative-ai";
import { getUserTier } from "@/lib/auth";
import { isFeatureUnderMaintenance } from "@/lib/feature-maintenance";
import { FEATURE_MAINTENANCE_MESSAGE, isMaintenanceFeatureId } from "@/lib/feature-maintenance-registry";
import { PLAN_NAME, tierAtLeast } from "@/lib/plans/tiers";
import { ACCOUNT_TOOLS } from "./account";
import { AUTOCLIP_TOOLS } from "./autoclip";
import { CAPTION_TOOLS } from "./captions";
import { NAVIGATE_TOOLS } from "./navigate";
import { POSTING_TOOLS } from "./posting";
import { PROJECT_TOOLS } from "./projects";
import { TOOL_LEVELS, type Tool, type ToolContext, type ToolOutcome } from "./types";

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
      if (tool.feature && !isMaintenanceFeatureId(tool.feature)) throw new Error(`Assistant tool "${name}" has an unknown feature "${tool.feature}"`);
      all[name] = tool;
    }
  }
  return all;
}

export const TOOLS = buildRegistry(PROJECT_TOOLS, CAPTION_TOOLS, POSTING_TOOLS, AUTOCLIP_TOOLS, NAVIGATE_TOOLS, ACCOUNT_TOOLS);

const offeredTo = (tool: Tool, ctx: Pick<ToolContext, "client">) => !tool.clients || tool.clients.includes(ctx.client);

/** What the model is told about: only what this client can show. */
export function declarationsFor(ctx: Pick<ToolContext, "client">, tools: Record<string, Tool> = TOOLS): FunctionDeclaration[] {
  return Object.values(tools).filter((t) => offeredTo(t, ctx)).map((t) => t.declaration);
}

/** The tool by that name, if this client has it. */
export function findTool(ctx: Pick<ToolContext, "client">, name: string, tools: Record<string, Tool> = TOOLS): Tool | undefined {
  const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
  return tool && offeredTo(tool, ctx) ? tool : undefined;
}

/**
 * Runs a tool the model asked for, if it may run now. These calls don't pass
 * through proxy.ts, so its per-feature maintenance switch is checked here.
 */
export async function runTool(ctx: ToolContext, tool: Tool, args: Record<string, unknown>): Promise<ToolOutcome> {
  // Undo and approval arrive with the actions system (Sprint 3). Until then a
  // tool that changes anything can't run, whoever registered it.
  if (tool.level !== "read") return { result: { error: "That action isn't available in the chat yet." } };
  if (tool.feature && !ctx.isAdmin && (await isFeatureUnderMaintenance(tool.feature))) return { result: { error: FEATURE_MAINTENANCE_MESSAGE } };
  if (tool.minTier && !tierAtLeast(await getUserTier(ctx.userId), tool.minTier)) {
    return { result: { error: ctx.client === "android" ? "That isn't available on this person's plan." : `That needs the ${PLAN_NAME[tool.minTier]} plan or higher.` } };
  }
  return tool.run(ctx, args);
}
