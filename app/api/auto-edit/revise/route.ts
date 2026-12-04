import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { loadTweakable, startTweakRun } from "@/lib/auto-edit/start-tweak";
import { MAX_REVISION_CHARS, appendInstruction, applyRevision, interpretRevision } from "@/lib/auto-edit/revise";

// POST /api/auto-edit/revise { projectId, message }
//
// Chat revisions (PRD Phase 3): the result screen's "Tell the AI what to
// change". The AI turns the message into quick-tweak changes plus a note for
// the planner, then it re-runs exactly like a quick tweak (same price, same
// refund on failure, previous video kept). Answers 202 with the AI's one-line
// summary, or 422 when the message asks for nothing it can change.

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!AUTO_EDIT_LIVE && !(await requireAdmin(req))) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  const message = typeof body?.message === "string" ? body.message.replace(/\s+/g, " ").trim() : "";
  if (!projectId || !message) return NextResponse.json({ error: "projectId and message required" }, { status: 400 });
  if (message.length > MAX_REVISION_CHARS) return NextResponse.json({ error: `Keep it under ${MAX_REVISION_CHARS} characters.` }, { status: 400 });

  const loaded = await loadTweakable(auth.userId, projectId);
  if (!loaded.ok) return loaded.res;
  const currentTemplate = loaded.meta.live?.templateId ?? loaded.meta.templateId;

  const revision = await interpretRevision(message, currentTemplate, loaded.meta.options);
  const next = applyRevision(revision, loaded.meta.options, currentTemplate);
  if (!next) {
    return NextResponse.json(
      { error: "I couldn't find a change to make in that. Try something like “calmer pace”, “bigger captions” or “cut the part about pricing”.", code: "no_change" },
      { status: 422 },
    );
  }
  const summary = revision.summary.trim() || "Re-editing with your note";
  const res = await startTweakRun({
    userId: auth.userId,
    projectId,
    sourceAssetId: loaded.sourceAssetId,
    n: loaded.n,
    next,
    instructions: appendInstruction(loaded.instructions, next.instruction),
    metaPatch: { revisions: [...(loaded.meta.revisions ?? []), { message, summary, at: new Date().toISOString() }].slice(-10) },
  });
  if (res.status !== 202) return res;
  const json = (await res.json()) as Record<string, unknown>;
  return NextResponse.json({ ...json, summary }, { status: 202 });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 60, keyBy: "user", name: "auto-edit:revise" });
