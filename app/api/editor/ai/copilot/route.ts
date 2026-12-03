import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { getAuthUser, getUserTier } from "@/lib/auth";
import { takeFairUse } from "@/lib/fair-use";
import { withRateLimit } from "@/lib/with-rate-limit";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { withRetiredModelFallback } from "@/lib/gemini-overload";
import { geminiText, GeminiBlockedError, GEMINI_BLOCKED_MESSAGE } from "@/lib/gemini-text";
import { buildCopilotPrompt, parseCopilotPlan } from "@/lib/editor/copilot";

// POST /api/editor/ai/copilot { request, summary }
//
// Editor Phase 7: turns a plain-language request into a plan of editor
// actions (lib/editor/copilot.ts). The plan is only a suggestion: the editor
// shows it and applies it when the user confirms. Free under the editor's
// daily AI allowance, like the other AI text tools.

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { request?: unknown; summary?: unknown } | null;
  const request = typeof body?.request === "string" ? body.request.trim() : "";
  const summary = typeof body?.summary === "string" ? body.summary.slice(0, 2000) : "{}";
  if (!request) return NextResponse.json({ error: "Say what you want to change" }, { status: 400 });
  if (request.length > 500) return NextResponse.json({ error: "Keep it under 500 characters" }, { status: 400 });
  if (!env.GEMINI_API_KEY) return NextResponse.json({ error: "AI is not configured on this server" }, { status: 503 });

  const use = await takeFairUse(auth.userId, "editor-ai-text", await getUserTier(auth.userId));
  if (!use.allowed) return NextResponse.json({ error: use.message }, { status: 429 });

  try {
    const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);
    const prompt = buildCopilotPrompt(request, summary);
    const result = await withRetiredModelFallback({
      call: (name, signal) => genAI.getGenerativeModel({ model: name }).generateContent(prompt, { signal }),
      retry: { timeoutMs: 30_000 },
      onFallback: (err) => logger.warn("editor-copilot", "primary Gemini model retired, using fallback", { reason: String(err).slice(0, 200) }),
    });
    return NextResponse.json({ plan: parseCopilotPlan(geminiText(result)) });
  } catch (err) {
    if (err instanceof GeminiBlockedError) return NextResponse.json({ error: GEMINI_BLOCKED_MESSAGE }, { status: 422 });
    logger.error("editor-copilot", "failed", err);
    return NextResponse.json({ error: "AI request failed — try again" }, { status: 500 });
  }
}

export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 60, keyBy: "user", name: "editor:copilot" });
