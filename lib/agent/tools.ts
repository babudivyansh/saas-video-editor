// The read-only tools Clipiro offers AI agents. One list, two front doors: the
// MCP server at /mcp (lib/agent/mcp.ts) and WebMCP in the page
// (app/components/WebMcpTools.tsx), whose tools call /mcp. This module goes to
// the browser, so it holds descriptions only; the work is in run-tool.ts.

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, object>; required?: string[]; additionalProperties: false };
}

export const TOOL_CATEGORIES = ["video", "ai", "free"] as const;
export const MAX_QUERY_LENGTH = 200;

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: "search_site",
    title: "Search Clipiro",
    description:
      "Search Clipiro's public pages (tools, help articles, blog posts, comparisons and FAQs). Returns the best matches with title, URL and a short answer. Use it for questions about what Clipiro does and how it works.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: MAX_QUERY_LENGTH, description: "What to look for, e.g. \"hindi captions\" or \"cancel subscription\"." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_tools",
    title: "List Clipiro's video and AI tools",
    description: "List the tools Clipiro offers, each with what it does and its public page. Optionally only one category.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: [...TOOL_CATEGORIES], description: "video: clipping and editing. ai: AI generators and enhancers. free: free utilities." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_pricing",
    title: "Get Clipiro's current prices",
    description: "Current subscription plans and one-time top-ups, with prices in INR and USD, Clip Minutes and credits. Read live, so prefer it over prices quoted elsewhere.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];
