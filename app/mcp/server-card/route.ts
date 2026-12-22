import { buildServerCard, publicJson } from "@/lib/agent/server-info";

export const dynamic = "force-static";

export function GET() {
  return publicJson(buildServerCard(), "application/mcp-server-card+json");
}
