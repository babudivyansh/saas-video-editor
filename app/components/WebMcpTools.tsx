"use client";

// Registers Clipiro's read-only tools with the browser's agent through WebMCP
// (https://webmachinelearning.github.io/webmcp/). Renders nothing, and does
// nothing in a browser without the API. Each tool calls our own /mcp, so an
// agent in the page and one over MCP get the same answer.
//
// The API is a draft that has moved: navigator.modelContext first, then
// document.modelContext, now window.toolManager, where the description and
// schemas sit under `naturalLanguageProperties`. Each tool carries both shapes
// and is offered to every entry point present; one that already has the name
// refuses it, which is harmless.

import { useEffect } from "react";
import { AGENT_TOOLS, type AgentTool } from "@/lib/agent/tools";

interface ToolRegistry {
  registerTool?: (tool: object, options?: { signal: AbortSignal }) => unknown;
}

async function callTool(name: string, args: unknown): Promise<unknown> {
  const res = await fetch("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args ?? {} } }),
  });
  const reply = (await res.json()) as { result?: unknown; error?: { message: string } };
  if (reply.error) throw new Error(reply.error.message);
  return reply.result;
}

function toWebMcpTool({ name, title, description, inputSchema }: AgentTool) {
  const shared = { title, description, inputSchema, annotations: { readOnlyHint: true } };
  return {
    name,
    ...shared,
    naturalLanguageProperties: { ...shared, outputSchema: { type: "object" } },
    execute: (args: unknown) => callTool(name, args),
  };
}

export default function WebMcpTools() {
  useEffect(() => {
    const controller = new AbortController();
    const registries = new Set(
      [
        (navigator as { modelContext?: ToolRegistry }).modelContext,
        (document as { modelContext?: ToolRegistry }).modelContext,
        (window as { toolManager?: ToolRegistry }).toolManager,
      ].filter((r) => typeof r?.registerTool === "function"),
    );
    for (const registry of registries) {
      for (const tool of AGENT_TOOLS) {
        // Older versions throw, newer ones reject. The async wrapper covers both.
        void (async () => registry!.registerTool!(toWebMcpTool(tool), { signal: controller.signal }))().catch(() => {});
      }
    }
    return () => controller.abort();
  }, []);
  return null;
}
