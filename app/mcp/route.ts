import type { NextRequest } from "next/server";
import { handleMcpMessage, rpcError, type McpReply } from "@/lib/agent/mcp";
import { getClientIp, rateLimit } from "@/lib/rate-limit";

// POST /mcp: Clipiro's public MCP server (lib/agent/mcp.ts). Outside /api
// because robots.txt closes /api/ to the agents this is for.
//
// No cookie or token is read and every tool returns public data, so any origin
// is a valid caller; that is why Origin is not restricted here.

const MAX_BODY_BYTES = 64 * 1024;
const CALLS_PER_MINUTE = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

function send({ status, body }: McpReply, headers: Record<string, string> = {}): Response {
  const all = { ...CORS, "Cache-Control": "no-store", ...headers };
  return body ? Response.json(body, { status, headers: all }) : new Response(null, { status, headers: all });
}

export async function POST(req: NextRequest) {
  const { allowed } = await rateLimit(`mcp:ip:${getClientIp(req)}`, CALLS_PER_MINUTE, 60);
  if (!allowed) return send(rpcError(429, null, -32000, "Too many requests. Please try again in a minute."), { "Retry-After": "60" });

  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) return send(rpcError(413, null, -32600, "Request too large"));
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return send(rpcError(413, null, -32600, "Request too large"));

  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return send(rpcError(400, null, -32700, "Parse error"));
  }
  return send(await handleMcpMessage(message, req.headers));
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** No server-to-client stream and no sessions, so POST is the only method. */
export function GET() {
  return send(rpcError(405, null, -32000, "Method not allowed. Send MCP messages with POST."), { Allow: "POST, OPTIONS" });
}
