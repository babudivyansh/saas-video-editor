import { buildAiCatalog, publicJson } from "@/lib/agent/server-info";

export const dynamic = "force-static";

export function GET() {
  return publicJson(buildAiCatalog(), "application/ai-catalog+json");
}
