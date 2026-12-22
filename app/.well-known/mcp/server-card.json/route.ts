import { buildWellKnownServerCard, publicJson } from "@/lib/agent/server-info";

export const dynamic = "force-static";

export function GET() {
  return publicJson(buildWellKnownServerCard());
}
