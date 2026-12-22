import { AGENT_TOOLS } from "./tools";

const SITE = "https://clipiro.com";
export const MCP_ENDPOINT = `${SITE}/mcp`;

export const MODERN_PROTOCOL_VERSION = "2026-07-28";
/** Newest first. */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [MODERN_PROTOCOL_VERSION, "2025-11-25", "2025-06-18", "2025-03-26"];

/** Bump the version when a tool is added, removed or changes shape. */
export const MCP_SERVER_INFO = { name: "com.clipiro/site", title: "Clipiro", version: "1.0.0" };

/** The Server Card as SEP-2127 defines it; served at /mcp/server-card. */
export function buildServerCard() {
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    ...MCP_SERVER_INFO,
    description: "Search Clipiro's public pages, list its tools and read live prices.",
    websiteUrl: SITE,
    icons: [{ src: `${SITE}/icon.png`, mimeType: "image/png" }],
    remotes: [{ type: "streamable-http", url: MCP_ENDPOINT, supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS] }],
  };
}

/**
 * /.well-known/mcp/server-card.json: the same card plus the fields of the
 * earlier SEP-1649 draft, which is the shape scanners at this address read.
 */
export function buildWellKnownServerCard() {
  return {
    ...buildServerCard(),
    protocolVersion: MODERN_PROTOCOL_VERSION,
    serverInfo: MCP_SERVER_INFO,
    documentationUrl: `${SITE}/llms.txt`,
    transport: { type: "streamable-http", endpoint: "/mcp" },
    capabilities: { tools: {} },
    authentication: { required: false, schemes: [] },
    tools: AGENT_TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })),
  };
}

/** /.well-known/ai-catalog.json: how current clients find the card. */
export function buildAiCatalog() {
  return {
    specVersion: "1.0",
    entries: [{ identifier: "urn:air:clipiro.com:mcp:site", type: "application/mcp-server-card+json", url: `${MCP_ENDPOINT}/server-card` }],
  };
}

/** Public metadata: any origin may read it, for an hour. */
export function publicJson(body: unknown, contentType = "application/json"): Response {
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET",
      "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
    },
  });
}
