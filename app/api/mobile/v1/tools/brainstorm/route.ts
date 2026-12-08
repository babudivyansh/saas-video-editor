import type { NextRequest } from "next/server";
import { brainstormRequest } from "@clipiro/shared";
import { POST as webBrainstorm } from "@/app/api/tools/brainstormer/route";
import { callWeb, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

// POST /api/mobile/v1/tools/brainstorm { topic, tone?, targetAudience?, videoType? }
// → { ideas: [{ title, description }] } (TOOL-T3). Wraps the web's Brainstormer:
// free, within its daily fair-use cap (429 with the server's own words).
export const POST = withMobileAuth(async (req: NextRequest) => {
  const body = await parseBody(req, brainstormRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webBrainstorm, req, body.data);
  if (r.status === 429) return mobileError(429, String(r.json.error ?? "That's today's ideas. Come back tomorrow."), { code: "fair_use" });
  if (r.status >= 400) return webError(r);
  const ideas = Array.isArray(r.json.ideas) ? (r.json.ideas as { title?: unknown; description?: unknown }[]) : [];
  return mobileJson({ ideas: ideas.map((i) => ({ title: String(i.title ?? ""), description: String(i.description ?? "") })).filter((i) => i.title) });
});
