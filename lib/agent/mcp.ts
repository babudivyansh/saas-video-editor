import { AGENT_TOOLS } from "./tools";
import { runAgentTool, ToolInputError } from "./run-tool";
import { MCP_SERVER_INFO, MODERN_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from "./server-info";

// A stateless MCP server over Streamable HTTP: one JSON-RPC message in, one
// JSON response out. Written by hand because it needs no sessions, streaming
// or auth, which is most of what the SDK is for.
//
// It answers both protocol generations. 2026-07-28 has no handshake: every
// request names its version in `_meta` and repeats routing fields in headers.
// 2025-11-25 and earlier open with `initialize`, which clients still use.

const PROTOCOL_META = "io.modelcontextprotocol/protocolVersion";
const SERVER_META = "io.modelcontextprotocol/serverInfo";
const LIST_TTL_MS = 60 * 60 * 1000;

const INSTRUCTIONS =
  "Public, read-only information about Clipiro, an AI tool that turns long videos into captioned short clips. No sign-in. It cannot create clips or reach a user's account; send people to https://clipiro.com for that.";

const CAPABILITIES = { tools: {} };

type Json = Record<string, unknown>;
type RpcId = string | number;
export interface McpReply {
  status: number;
  body: Json | null;
}

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export function rpcError(status: number, id: RpcId | null, code: number, message: string, data?: Json): McpReply {
  return { status, body: { jsonrpc: "2.0", id, error: { code, message, ...(data && { data }) } } };
}

/** Header values that aren't plain ASCII arrive as "=?base64?…?=". */
function decodeHeader(value: string | null): string | null {
  const encoded = value?.match(/^=\?base64\?(.*)\?=$/)?.[1];
  return encoded === undefined ? value : Buffer.from(encoded, "base64").toString("utf8");
}

/** What a 2026-07-28 request got wrong in its headers, or null. */
function headerProblem(headers: Headers, method: string, params: Json, version: unknown): string | null {
  const expected: [string, unknown][] = [
    ["MCP-Protocol-Version", version],
    ["Mcp-Method", method],
    ...(method === "tools/call" ? [["Mcp-Name", params.name] as [string, unknown]] : []),
  ];
  const wrong = expected.find(([name, value]) => decodeHeader(headers.get(name)) !== value);
  return wrong ? `${wrong[0]} header is missing or does not match the request body` : null;
}

export async function handleMcpMessage(message: unknown, headers: Headers): Promise<McpReply> {
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(400, null, -32600, "Invalid Request: expected a single JSON-RPC 2.0 message");
  }
  const { method } = message;
  if (!("id" in message)) return { status: 202, body: null }; // a notification: nothing to do
  const id = message.id;
  if (typeof id !== "string" && typeof id !== "number") return rpcError(400, null, -32600, "Invalid Request: id must be a string or number");

  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const headerVersion = headers.get("MCP-Protocol-Version");
  const version = meta[PROTOCOL_META] ?? headerVersion;

  if (method !== "initialize" && version !== null && !SUPPORTED_PROTOCOL_VERSIONS.includes(version as string)) {
    return rpcError(400, id, -32022, "Unsupported protocol version", { supported: [...SUPPORTED_PROTOCOL_VERSIONS], requested: String(version) });
  }
  const modern = version === MODERN_PROTOCOL_VERSION && method !== "initialize";
  if (modern) {
    const problem = headerProblem(headers, method, params, meta[PROTOCOL_META]);
    if (problem) return rpcError(400, id, -32020, problem);
  }

  const ok = (result: Json, cacheable = false): McpReply => ({
    status: 200,
    body: {
      jsonrpc: "2.0",
      id,
      result: modern
        ? { resultType: "complete", ...result, ...(cacheable && { ttlMs: LIST_TTL_MS, cacheScope: "public" }), _meta: { [SERVER_META]: MCP_SERVER_INFO } }
        : result,
    },
  });

  switch (method) {
    case "server/discover":
      if (modern) return ok({ supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS], capabilities: CAPABILITIES, instructions: INSTRUCTIONS }, true);
      break;
    case "initialize": {
      // The handshake belongs to the older versions only: offer the newest of those.
      const legacy = SUPPORTED_PROTOCOL_VERSIONS.filter((v) => v !== MODERN_PROTOCOL_VERSION);
      const requested = params.protocolVersion as string;
      return ok({
        protocolVersion: legacy.includes(requested) ? requested : legacy[0],
        capabilities: CAPABILITIES,
        serverInfo: MCP_SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      if (!modern) return ok({});
      break;
    case "tools/list":
      return ok({ tools: AGENT_TOOLS.map((t) => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false } })) }, true);
    case "tools/call": {
      const tool = AGENT_TOOLS.find((t) => t.name === params.name);
      if (!tool) return rpcError(modern ? 400 : 200, id, -32602, `Unknown tool: ${String(params.name)}`);
      try {
        const data = await runAgentTool(tool.name, isObject(params.arguments) ? params.arguments : {});
        return ok({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false });
      } catch (err) {
        const text = err instanceof ToolInputError ? err.message : "Something went wrong on our side. Please try again.";
        if (!(err instanceof ToolInputError)) console.error("[mcp] tool failed", tool.name, err);
        return ok({ content: [{ type: "text", text }], isError: true });
      }
    }
  }
  return rpcError(modern ? 404 : 200, id, -32601, `Method not found: ${method}`);
}
