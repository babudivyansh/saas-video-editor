import { NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/admin/api";
import { getAssistantUsage } from "@/lib/admin/assistant-usage";
import { parseQuery } from "@/lib/api-handler";

// GET /api/admin/assistant/usage?days=30 → how much Clipiro AI is used and what it costs.
const query = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) });

export const GET = withAdmin(async (req) => NextResponse.json(await getAssistantUsage(parseQuery(req, query).days)));
